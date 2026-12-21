// Webhook do Mercado Pago: nunca confia só no payload —
// busca o pagamento na API, confere assinatura/valor e registra o pedido.
import crypto from 'node:crypto';
import { lerCatalogo, mpToken, buscarPagamento, conferirPagamento, registrarPedido, identificacaoComprador, json } from './_lib.js';

function assinaturaValida(req, dataId) {
  const segredo = process.env.MP_WEBHOOK_SECRET;
  if (!segredo) return true; // opcional; a conferência na API é a proteção principal
  const cabecalho = req.headers['x-signature'] || '';
  const partes = Object.fromEntries(cabecalho.split(',').map(p => p.trim().split('=')));
  if (!partes.ts || !partes.v1) return false;
  const manifesto = `id:${dataId};request-id:${req.headers['x-request-id'] || ''};ts:${partes.ts};`;
  const esperado = crypto.createHmac('sha256', segredo).update(manifesto).digest('hex');
  const a = Buffer.from(esperado), b = Buffer.from(partes.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  const tipo = corpo?.type || req.query?.type || req.query?.topic;
  const dataId = corpo?.data?.id || req.query?.['data.id'] || req.query?.id;

  // Responde 200 pra notificações que não são de pagamento (evita reenvio infinito)
  if (tipo !== 'payment' || !dataId) return json(res, 200, { ok: true, ignorado: true });
  if (!assinaturaValida(req, dataId)) return json(res, 401, { erro: 'assinatura inválida' });
  if (!mpToken()) return json(res, 200, { ok: true, pendente: 'sem token configurado' });

  const pagamento = await buscarPagamento(dataId);
  const conferencia = conferirPagamento(pagamento, await lerCatalogo());
  if (!conferencia.ok) {
    console.error('webhook: pagamento não conferiu:', dataId, conferencia.motivo);
    return json(res, 200, { ok: true, ignorado: conferencia.motivo });
  }
  const { pedido, ids, total } = conferencia.pedido;
  await registrarPedido(pedido, {
    pedido, produtos: ids, total,
    status: pagamento.status,
    pagamento: String(pagamento.id),
    email: identificacaoComprador(pagamento).email.toLowerCase(),
    nome: identificacaoComprador(pagamento).nome,
    metodo: pagamento.payment_method_id || null,
    aprovadoEm: pagamento.date_approved || null,
    atualizadoEm: new Date().toISOString(),
  });
  return json(res, 200, { ok: true, pedido, status: pagamento.status });
}
