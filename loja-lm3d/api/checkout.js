// Cria a preferência do Checkout Pro a partir do carrinho.
// Preços SEMPRE do catálogo no servidor, nunca do cliente.
import crypto from 'node:crypto';
import {
  lerCatalogo, SITE_URL, mpToken, mpFetch, montarExternalReference,
  registrarPedido, lerCorpo, json, precoVenda, normalizarCodigoCupom,
  precosDoCarrinho, normalizarOrigem,
} from './_lib.js';
import { adicionarPendente, talvezProcessarRecuperacoes } from './_recuperacao.js';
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

  // Cupom e combo dos calendários: validados server-side. Não acumulam —
  // vale o desconto mais favorável ao cliente (ver precosDoCarrinho).
  const codigoCupom = normalizarCodigoCupom(corpo?.cupom);
  const { precos, total, cupomAplicado, cupomValido, comboAplicado } =
    precosDoCarrinho(itens, codigoCupom);
  if (corpo?.acao === 'validar-cupom') {
    if (!codigoCupom) return json(res, 400, { erro: 'digita o código do cupom' });
    if (!cupomValido) return json(res, 400, { erro: 'cupom inválido pra esse carrinho' });
    return json(res, 200, {
      ok: true, total,
      cupom: cupomAplicado || { codigo: codigoCupom },
      ...(comboAplicado ? { combo: comboAplicado } : {}),
    });
  }
  if (codigoCupom && !cupomValido) {
    return json(res, 400, { erro: 'cupom inválido pra esse carrinho', codigo: 'cupom_invalido' });
  }

  const hoje = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const pedido = `LM3D-${hoje}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const externalReference = montarExternalReference(pedido, itens, precos);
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

  // Canal de onde o cliente veio (UTM/referrer guardado no navegador).
  // Vai no registro do pedido e nos metadados do MP — a referência
  // assinada LM3D.* não muda.
  const origem = normalizarOrigem(corpo?.origem);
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
      metadata: {
        pedido, produtos: itens.map(p => p.id).join(','),
        ...(origem ? { origem: origem.canal } : {}),
      },
    }),
  });

  if (status !== 201 || !pref?.init_point) {
    console.error('criar preferência falhou:', status, pref?.message || '');
    return json(res, 502, { erro: 'não consegui abrir o pagamento agora. Tenta de novo ou finaliza pelo WhatsApp.' });
  }

  const criadoEm = new Date().toISOString();
  await registrarPedido(pedido, {
    pedido, produtos: itens.map(p => p.id), total, status: 'aguardando_pagamento',
    ...(cupomAplicado ? { cupom: cupomAplicado } : {}),
    ...(comboAplicado ? { combo: comboAplicado } : {}),
    ...(origem ? { origem } : {}),
    preferencia: pref.id, criadoEm,
    ...(emailEntrega ? { email: emailEntrega } : {}),
    ...(sessao?.nome ? { nome: sessao.nome } : {}),
  });
  // Fila de recuperação (e-mail se não pagar em 1h) + rodada oportunista
  // pros pendentes antigos. Melhor esforço: nunca trava o checkout.
  await adicionarPendente({
    pedido, email: emailEntrega, total, produtos: itens.map(p => p.id),
    criadoEm, preferencia: pref.id, initPoint: pref.init_point,
    externalReference,
  });
  await talvezProcessarRecuperacoes(catalogo);
  return json(res, 200, {
    pedido, total, init_point: pref.init_point,
    ...(origem ? { origem } : {}),
    ...(comboAplicado ? { combo: comboAplicado } : {}),
    ...(cupomAplicado ? { cupom: cupomAplicado } : {}),
  });
}
