// Cria a preferência do Checkout Pro a partir do carrinho.
// Preços SEMPRE do catálogo no servidor, nunca do cliente.
import crypto from 'node:crypto';
import {
  lerCatalogo, SITE_URL, mpToken, mpFetch, montarExternalReference,
  registrarPedido, lerCorpo, json, precoVenda, precoComCupom, normalizarCodigoCupom,
} from './_lib.js';
import { sessaoDaRequisicao, emailValido, normalizarEmail } from './_auth.js';
import { emailDownloadAtivo } from './_email.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  if (!mpToken()) {
    return json(res, 503, { erro: 'pagamento automático ainda não configurado', codigo: 'sem_token' });
  }
  const corpo = await lerCorpo(req);
  const pedidos = Array.isArray(corpo?.items) ? corpo.items : [];

  const catalogo = await lerCatalogo();
  const vendaveis = new Map(
    catalogo.produtos
      .filter(p => p.ativo && p.tipo === 'pago' && p.arquivo && precoVenda(p) > 0)
      .map(p => [p.id, p]),
  );
  // arquivo digital: 1 cópia por produto
  const itens = [...new Set(pedidos.map(String))]
    .filter(id => vendaveis.has(id))
    .map(id => vendaveis.get(id));
  if (!itens.length) return json(res, 400, { erro: 'carrinho vazio ou produto inválido' });

  // Cupom: valida server-side, só desconta o produto dono do código.
  const codigoCupom = normalizarCodigoCupom(corpo?.cupom);
  const precos = {};
  let cupomAplicado = null;
  for (const p of itens) {
    precos[p.id] = precoComCupom(p, codigoCupom);
    if (codigoCupom && precos[p.id] < precoVenda(p)) {
      cupomAplicado = { codigo: codigoCupom, produto: p.id, produtoNome: p.nome,
        de: precoVenda(p), por: precos[p.id] };
    }
  }
  if (corpo?.acao === 'validar-cupom') {
    if (!codigoCupom) return json(res, 400, { erro: 'digita o código do cupom' });
    if (!cupomAplicado) return json(res, 400, { erro: 'cupom inválido pra esse carrinho' });
    const totalCupom = itens.reduce((s, p) => s + precos[p.id], 0);
    return json(res, 200, { ok: true, cupom: cupomAplicado, total: Math.round(totalCupom * 100) / 100 });
  }
  if (codigoCupom && !cupomAplicado) {
    return json(res, 400, { erro: 'cupom inválido pra esse carrinho', codigo: 'cupom_invalido' });
  }

  const hoje = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const pedido = `LM3D-${hoje}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const externalReference = montarExternalReference(pedido, itens, precos);
  const total = Math.round(itens.reduce((s, p) => s + precos[p.id], 0) * 100) / 100;
  // E-mail de entrega: o que o cliente digitou no carrinho (ou o da conta
  // logada). É pra ele que vai o link de download e é ele que amarra o
  // pedido em "Meus pedidos" — o payer.email do Pix de convidado pode vir
  // inválido. Com o envio automático ativo, e-mail válido é obrigatório;
  // desligado, é opcional (mas se digitar, tem que ser válido).
  const sessao = sessaoDaRequisicao(req);
  const emailDigitado = normalizarEmail(corpo?.email);
  if (emailDigitado && !emailValido(emailDigitado)) {
    return json(res, 400, {
      erro: 'Confere o e-mail digitado — parece faltar alguma coisa (ex.: nome@gmail.com).',
      codigo: 'email_invalido',
    });
  }
  const emailEntrega = emailDigitado || (emailValido(sessao?.email) ? normalizarEmail(sessao.email) : '');
  if (emailDownloadAtivo() && !emailEntrega) {
    return json(res, 400, {
      erro: 'Informe seu e-mail pra receber o arquivo depois do pagamento.',
      codigo: 'email_obrigatorio',
    });
  }

  const { status, corpo: pref } = await mpFetch('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': pedido },
    body: JSON.stringify({
      items: itens.map(p => ({
        id: p.id, title: p.nomeCheckout || p.nome, quantity: 1,
        currency_id: 'BRL', unit_price: precos[p.id],
      })),
      external_reference: externalReference,
      ...(emailEntrega ? { payer: { email: emailEntrega } } : {}),
      statement_descriptor: 'LM3D',
      // Retorno automático: aprovado volta sozinho pra obrigado.html
      // (o MP leva até ~40s pra redirecionar e mostra botão "voltar ao
      // site"). No Pix, isso só funciona se o cliente mantiver a página
      // do checkout aberta enquanto paga no app do banco — se fechar,
      // quem cobre é o e-mail automático de download.
      back_urls: {
        success: `${SITE_URL}/obrigado.html`,
        failure: `${SITE_URL}/falha.html`,
        pending: `${SITE_URL}/pendente.html`,
      },
      auto_return: 'approved',
      notification_url: `${SITE_URL}/api/webhook?source_news=webhooks`,
      metadata: { pedido, produtos: itens.map(p => p.id).join(',') },
    }),
  });

  if (status !== 201 || !pref?.init_point) {
    console.error('criar preferência falhou:', status, pref?.message || '');
    return json(res, 502, { erro: 'não consegui abrir o pagamento agora. Tenta de novo ou finaliza pelo WhatsApp.' });
  }

  await registrarPedido(pedido, {
    pedido, produtos: itens.map(p => p.id), total, status: 'aguardando_pagamento',
    ...(cupomAplicado ? { cupom: cupomAplicado } : {}),
    preferencia: pref.id, criadoEm: new Date().toISOString(),
    ...(emailEntrega ? { email: emailEntrega } : {}),
    ...(sessao?.nome ? { nome: sessao.nome } : {}),
  });
  return json(res, 200, { pedido, total, init_point: pref.init_point });
}
