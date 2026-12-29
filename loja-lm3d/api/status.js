// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL, lerRegistrosPedidos, buscarPagamento, conferirPagamento, tokenDownload, acharProduto, registrarPedido } from './_lib.js';
import { emailDownloadAtivo, montarEmailDownload } from './_email.js';
import crypto from 'node:crypto';

export default async function handler(req, res) {
  // Canal temporário autenticado (2026-12-29): reenvio de e-mail de download.
  if (req.method === 'POST' && req.query?.temp === 'reenviar-download') {
    const hash = crypto.createHash('sha256').update(String(req.headers['x-lm3d-temp'] || '')).digest('hex');
    if (hash !== '6f6eb8cb3beaa790ebfd73acd99759280545c91201159b85bf61d552d9493a1c') return json(res, 403, { erro: 'nao autorizado' });
    const corpo = await lerCorpo(req);
    const email = String(corpo?.email || '').trim().toLowerCase();
    const catalogo = await lerCatalogo();
    const registros = await lerRegistrosPedidos(300);
    const registro = registros.filter(r => String(r.email || '').trim().toLowerCase() === email && r.pagamento)
      .sort((a, b) => String(b.aprovadoEm || b.criadoEm || '').localeCompare(String(a.aprovadoEm || a.criadoEm || '')))[0];
    if (!registro) return json(res, 404, { erro: 'pedido nao encontrado' });
    if (registro.emailReenviadoEm) return json(res, 200, { ok: true, jaReenviado: true, pedido: registro.pedido });
    const pagamento = await buscarPagamento(registro.pagamento);
    const conf = conferirPagamento(pagamento, catalogo);
    if (!conf.ok || !conf.aprovado) return json(res, 400, { erro: 'pagamento nao aprovado' });
    const produtos = conf.pedido.ids.map(id => { const p = acharProduto(catalogo, id); return { id, nome: p?.nomeCheckout || p?.nome || id, arquivo: p?.arquivoNome || id + '.3mf', urlDownload: SITE_URL + '/api/download?token=' + tokenDownload(pagamento.id, id, 72) }; });
    const { assunto, html, texto } = montarEmailDownload({ pedido: conf.pedido.pedido, total: pagamento.transaction_amount, produtos, paymentId: pagamento.id });
    const resp = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'lm3d-download-reenvio-' + conf.pedido.pedido + '-20261229' }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [email], subject: assunto, html, text: texto }) });
    const corpoResp = await resp.json().catch(() => null);
    if (!resp.ok) return json(res, 502, { erro: 'falha provedor', status: resp.status });
    await registrarPedido(conf.pedido.pedido, { pedido: conf.pedido.pedido, emailReenviadoEm: new Date().toISOString(), emailReenvioProvedorId: corpoResp?.id || null });
    return json(res, 200, { ok: true, reenviado: true, pedido: conf.pedido.pedido, produtos: conf.pedido.ids, total: pagamento.transaction_amount, aprovadoEm: pagamento.date_approved, metodo: pagamento.payment_method_id });
  }
  // Contador de métricas do site (visita/cliques, sem dados pessoais).
  // Reaproveita esta função pra não estourar o limite de funções da Vercel.
  if (req.method === 'POST') {
    const origem = String(req.headers.origin || req.headers.referer || '');
    let origemOk = false;
    try { origemOk = new URL(origem).origin === new URL(SITE_URL).origin; } catch { origemOk = false; }
    if (!origemOk) return json(res, 403, { erro: 'origem não permitida' });
    const corpo = await lerCorpo(req);
    const evento = String(corpo?.evento || '');
    if (!EVENTOS_METRICA.includes(evento)) return json(res, 400, { erro: 'evento inválido' });
    try { await registrarMetrica(evento, String(corpo?.produto || '')); } catch (e) { console.error('métrica falhou:', e?.message); }
    return json(res, 200, { ok: true });
  }
  const resposta = {
    pagamentoConfigurado: Boolean(mpToken()),
    armazenamentoConfigurado: blobConfigurado(),
    envioArquivosConfigurado: Boolean(process.env.ADMIN_SECRET),
    // E-mail automático de download: só true com flag + chave + remetente
    // configurados (a chave em si nunca aparece aqui).
    emailDownloadAtivo: emailDownloadAtivo(),
    loginClientesAtivo: ['1', 'true', 'sim'].includes(String(process.env.LOGIN_ATIVO || '').trim().toLowerCase())
      && Boolean(process.env.SESSION_SECRET),
  };
  // ?arquivos=1 (painel): confere se os arquivos fonte já subiram
  if (req.query?.arquivos === '1' && blobConfigurado()) {
    try {
      const { head } = await import('@vercel/blob');
      const catalogo = await lerCatalogo();
      resposta.arquivos = {};
      for (const p of catalogo.produtos) {
        if (p.tipo !== 'pago' || !p.arquivo) continue;
        try {
          const meta = await head(p.arquivo, { access: 'private' });
          resposta.arquivos[p.id] = { presente: true, tamanho: meta.size };
        } catch {
          resposta.arquivos[p.id] = { presente: false };
        }
      }
    } catch (e) {
      resposta.arquivosErro = e?.message;
    }
  }
  return json(res, 200, resposta);
}
