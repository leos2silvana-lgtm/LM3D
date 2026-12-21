// Cria a preferência do Checkout Pro a partir do carrinho.
// Preços SEMPRE do servidor (PRODUTOS), nunca do cliente.
import crypto from 'node:crypto';
import { PRODUTOS, SITE_URL, mpToken, mpFetch, montarExternalReference, registrarPedido, json } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  if (!mpToken()) {
    return json(res, 503, { erro: 'pagamento automático ainda não configurado', codigo: 'sem_token' });
  }
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  const pedidos = Array.isArray(corpo?.items) ? corpo.items : [];
  // arquivo digital: 1 cópia por produto
  const ids = [...new Set(pedidos.filter(id => PRODUTOS[id]))];
  if (!ids.length) return json(res, 400, { erro: 'carrinho vazio ou produto inválido' });

  const hoje = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const pedido = `LM3D-${hoje}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const externalReference = montarExternalReference(pedido, ids);
  const total = ids.reduce((s, id) => s + PRODUTOS[id].preco, 0);

  const { status, corpo: pref } = await mpFetch('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': pedido },
    body: JSON.stringify({
      items: ids.map(id => ({
        id, title: PRODUTOS[id].nome, quantity: 1,
        currency_id: 'BRL', unit_price: PRODUTOS[id].preco,
      })),
      external_reference: externalReference,
      statement_descriptor: 'LM3D',
      back_urls: {
        success: `${SITE_URL}/obrigado.html`,
        failure: `${SITE_URL}/falha.html`,
        pending: `${SITE_URL}/pendente.html`,
      },
      auto_return: 'approved',
      notification_url: `${SITE_URL}/api/webhook?source_news=webhooks`,
      metadata: { pedido, produtos: ids.join(',') },
    }),
  });

  if (status !== 201 || !pref?.init_point) {
    console.error('criar preferência falhou:', status, pref?.message || '');
    return json(res, 502, { erro: 'não consegui abrir o pagamento agora. Tenta de novo ou finaliza pelo WhatsApp.' });
  }

  await registrarPedido(pedido, {
    pedido, produtos: ids, total, status: 'aguardando_pagamento',
    preferencia: pref.id, criadoEm: new Date().toISOString(),
  });
  return json(res, 200, { pedido, total, init_point: pref.init_point });
}
