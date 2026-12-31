// Loja LM3D — recuperação de pedido não pago (2026-12-31).
//
// Quem gera o checkout e não paga recebe UM e-mail (Resend, mesma
// configuração do e-mail de download) com o link pra concluir a compra,
// entre 1h e 48h depois da criação do pedido. Antes de enviar, confere
// no Mercado Pago se já pagou; pedido pago sai da fila sem e-mail.
//
// Fila: índice único no Blob privado (recuperacao/pendentes.json),
// alimentado no checkout e limpo no webhook/página de retorno quando
// aprova. Nada de varrer todos os pedidos a cada visita (limite de
// operações do Blob): a varredura acontece UMA vez, pra semear a fila
// com os pendentes que já existiam antes desta função.
//
// Disparo (sem função serverless nova — o plano já está no limite):
// oportunista e com trava de 15 min por instância, ao fim de um
// checkout novo ou de um webhook, mais um cron diário da Vercel
// chamando /api/status?cron=recuperacao (ver vercel.json). Ou seja: o
// e-mail sai no primeiro movimento da loja depois de completar 1h.
import {
  SITE_URL, blobConfigurado, lerArquivoFonte, gravarArquivoPrivado,
  lerRegistrosPedidos, lerRegistroPedido, registrarPedido, mpFetch,
  acharProduto,
} from './_lib.js';
import { emailValido, normalizarEmail } from './_auth.js';
import { emailDownloadAtivo } from './_email.js';

const CAMINHO_INDICE = 'recuperacao/pendentes.json';
const ESPERA_MS = 60 * 60 * 1000; // só depois de 1h da criação
const VALIDADE_MS = 48 * 60 * 60 * 1000; // depois de 48h, não envia mais
const TRAVA_MS = 15 * 60 * 1000; // no máximo 1 rodada a cada 15 min/instância
const MAX_ENVIOS_RODADA = 5;
let ultimaRodada = 0;

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

async function lerIndice() {
  if (process.env.LM3D_RECUPERACAO_ARQUIVO) {
    const fs = await import('node:fs/promises');
    try {
      const dados = JSON.parse(await fs.readFile(process.env.LM3D_RECUPERACAO_ARQUIVO, 'utf8'));
      return Array.isArray(dados) ? dados : null;
    } catch { return null; }
  }
  if (!blobConfigurado()) return null;
  try {
    const buf = await lerArquivoFonte(CAMINHO_INDICE, { semCache: true });
    if (!buf) return null;
    const dados = JSON.parse(buf.toString('utf8'));
    return Array.isArray(dados) ? dados : null;
  } catch { return null; }
}

async function salvarIndice(lista) {
  if (process.env.LM3D_RECUPERACAO_ARQUIVO) {
    const fs = await import('node:fs/promises');
    await fs.writeFile(process.env.LM3D_RECUPERACAO_ARQUIVO,
      JSON.stringify(lista, null, 2), 'utf8');
    return;
  }
  if (!blobConfigurado()) return;
  await gravarArquivoPrivado(CAMINHO_INDICE, JSON.stringify(lista), 'application/json');
}

// Semeia a fila com os pendentes antigos (uma varredura só, quando o
// índice ainda não existe). Pedido antigo não guarda o link do checkout
// nem a referência: o link é buscado na preferência do Mercado Pago na
// hora do envio, e o "já pagou?" confere o registro do pedido.
async function semearIndice(agora) {
  const registros = await lerRegistrosPedidos(1000);
  const lista = registros
    .filter(r => r.status === 'aguardando_pagamento'
      && emailValido(normalizarEmail(r.email))
      && r.criadoEm && agora - Date.parse(r.criadoEm) < VALIDADE_MS
      && !r.recuperacaoEnviadaEm)
    .map(r => ({
      pedido: r.pedido, email: normalizarEmail(r.email),
      total: Number(r.total) || 0, produtos: Array.isArray(r.produtos) ? r.produtos : [],
      criadoEm: r.criadoEm, preferencia: r.preferencia || '',
      initPoint: '', externalReference: '',
    }));
  await salvarIndice(lista);
  return lista;
}

async function indiceAtual(agora) {
  const lista = await lerIndice();
  return lista ?? semearIndice(agora);
}

// Checkout novo entra na fila (melhor esforço; nunca trava a venda).
export async function adicionarPendente(entrada) {
  try {
    if (!emailValido(normalizarEmail(entrada?.email))) return;
    const lista = await indiceAtual(Date.now());
    if (lista.some(e => e.pedido === entrada.pedido)) return;
    lista.push({ ...entrada, email: normalizarEmail(entrada.email) });
    await salvarIndice(lista);
  } catch (e) {
    console.error('adicionarPendente falhou:', e?.message);
  }
}

// Pedido aprovado/recusado sai da fila.
export async function removerPendente(pedido) {
  try {
    const lista = await lerIndice();
    if (!lista) return;
    const nova = lista.filter(e => e.pedido !== pedido);
    if (nova.length !== lista.length) await salvarIndice(nova);
  } catch (e) {
    console.error('removerPendente falhou:', e?.message);
  }
}

// true = já pagou; false = não pagou; null = não deu pra confirmar
// (nesse caso NÃO envia nesta rodada — segurança primeiro).
async function jaPagou(entrada) {
  if (entrada.externalReference) {
    // Override só pra teste local: mapa referência -> pagamento(s).
    if (process.env.LM3D_PAGAMENTOS_TESTE) {
      try {
        const mapa = JSON.parse(process.env.LM3D_PAGAMENTOS_TESTE);
        const achado = mapa[entrada.externalReference];
        const lista = Array.isArray(achado) ? achado : (achado ? [achado] : []);
        return lista.some(p => p.status === 'approved');
      } catch { return null; }
    }
    const { status, corpo } = await mpFetch(
      `/v1/payments/search?external_reference=${encodeURIComponent(entrada.externalReference)}`);
    if (status !== 200 || !corpo) return null;
    const resultados = Array.isArray(corpo.results) ? corpo.results : [];
    return resultados.some(p => p.status === 'approved');
  }
  const registro = await lerRegistroPedido(entrada.pedido).catch(() => null);
  if (!registro) return null;
  return registro.status === 'approved';
}

async function linkParaConcluir(entrada) {
  if (entrada.initPoint) return entrada.initPoint;
  if (entrada.preferencia && !process.env.LM3D_PAGAMENTOS_TESTE) {
    const { status, corpo } = await mpFetch(
      `/checkout/preferences/${encodeURIComponent(entrada.preferencia)}`);
    if (status === 200 && corpo?.init_point) return corpo.init_point;
  }
  return SITE_URL;
}

export function montarEmailRecuperacao({ pedido, total, nomes, link }) {
  const assunto = `Faltou só concluir 💚 ${nomes} — Loja LM3D`;
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#050807;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#ffffff">
<div style="max-width:560px;margin:0 auto;background:#0b120d;border:1px solid #1e3a26;border-radius:18px;padding:28px 24px">
<p style="margin:0 0 6px;font-size:22px;font-weight:900">Loja <span style="color:#2bff62">LM3D</span> 💚</p>
<h1 style="margin:0 0 12px;font-size:24px">Seu arquivo tá te esperando 🖨️</h1>
<p style="margin:0 0 12px;line-height:1.55">Você começou a compra de <b>${esc(nomes)}</b> (${fmt(total)}),
pedido <b>${esc(pedido)}</b>, mas o pagamento não foi concluído. Sem pressa e sem compromisso:
se ainda quiser, é só tocar no botão que você volta direto pro pagamento — Pix, cartão ou boleto,
e o download libera na hora que aprovar.</p>
<a href="${esc(link)}" style="display:block;text-align:center;background:linear-gradient(135deg,#8dffab,#2bff62 55%,#12b356);color:#04140a;font-weight:900;font-size:16px;text-decoration:none;border-radius:12px;padding:14px;margin:14px 0">Concluir minha compra — ${fmt(total)}</a>
<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">Se já pagou, pode desconsiderar este e-mail — o link de download
chega no seu e-mail assim que o pagamento aprova, e também fica em
<a href="${SITE_URL}/meus-pedidos.html" style="color:#2bff62">Meus pedidos</a>.</p>
<p style="margin:14px 0 0;line-height:1.55;color:#b7c9bb">Qualquer dúvida, chama no
<a href="https://wa.me/5535998257941" style="color:#2bff62">WhatsApp</a> que a gente resolve. 💚</p>
<p style="margin:18px 0 0;color:#8fa694;font-size:14px">LM3D — @leomaker3d • ${SITE_URL.replace('https://', '')}</p>
</div></body></html>`;
  const texto = [
    'Loja LM3D 💚 — Seu arquivo tá te esperando 🖨️',
    '',
    `Você começou a compra de ${nomes} (${fmt(total)}), pedido ${pedido},`,
    'mas o pagamento não foi concluído. Sem pressa e sem compromisso:',
    'se ainda quiser, conclui por aqui (Pix, cartão ou boleto) e o',
    'download libera na hora que aprovar:',
    link,
    '',
    'Se já pagou, pode desconsiderar este e-mail — o link de download',
    `chega no seu e-mail e também fica em Meus pedidos: ${SITE_URL}/meus-pedidos.html`,
    '',
    'Qualquer dúvida, chama no WhatsApp: https://wa.me/5535998257941',
    '',
    'LM3D — @leomaker3d',
  ].join('\n');
  return { assunto, html, texto };
}

async function enviarRecuperacao(entrada, catalogo) {
  const nomes = (entrada.produtos || [])
    .map(id => acharProduto(catalogo, id)?.nome || id).join(', ') || 'seu modelo LM3D';
  const link = await linkParaConcluir(entrada);
  const { assunto, html, texto } = montarEmailRecuperacao({
    pedido: entrada.pedido, total: entrada.total, nomes, link,
  });
  // Override só pra teste local: captura em vez de chamar o provedor.
  if (process.env.LM3D_EMAIL_TESTE_ARQUIVO) {
    const fs = await import('node:fs/promises');
    await fs.appendFile(process.env.LM3D_EMAIL_TESTE_ARQUIVO,
      JSON.stringify({ para: entrada.email, assunto, texto, html, pedido: entrada.pedido }) + '\n',
      'utf8');
    return true;
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `lm3d-recuperacao-${entrada.pedido}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [entrada.email],
      ...(process.env.EMAIL_REPLY_TO && emailValido(process.env.EMAIL_REPLY_TO)
        ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      subject: assunto, html, text: texto,
    }),
  });
  if (!resp.ok) {
    const corpo = await resp.json().catch(() => null);
    console.error('e-mail de recuperação falhou:', entrada.pedido,
      `Resend HTTP ${resp.status}: ${String(corpo?.message || corpo?.name || '').slice(0, 160)}`);
    return false;
  }
  return true;
}

// Uma rodada de recuperação. Devolve resumo sem dado pessoal.
export async function processarRecuperacoes(catalogo, { forcar = false, agora = Date.now() } = {}) {
  const resumo = { rodou: false, candidatos: 0, enviados: 0, jaPagos: 0, aguardando: 0 };
  if (!emailDownloadAtivo()) return resumo;
  if (!forcar && agora - ultimaRodada < TRAVA_MS) return resumo;
  ultimaRodada = agora;
  resumo.rodou = true;

  let lista = await indiceAtual(agora);
  const antes = lista.length;
  // limpa vencidos (>48h) — enviados ou não, não servem mais
  lista = lista.filter(e => agora - Date.parse(e.criadoEm || 0) < VALIDADE_MS);
  let mudou = lista.length !== antes;

  const candidatos = lista
    .filter(e => !e.recuperacaoEnviadaEm
      && agora - Date.parse(e.criadoEm || 0) >= ESPERA_MS
      && emailValido(normalizarEmail(e.email)))
    .sort((x, y) => Date.parse(x.criadoEm) - Date.parse(y.criadoEm))
    .slice(0, MAX_ENVIOS_RODADA);
  resumo.candidatos = candidatos.length;
  resumo.aguardando = lista.filter(e => !e.recuperacaoEnviadaEm).length - candidatos.length;

  for (const entrada of candidatos) {
    const pago = await jaPagou(entrada).catch(() => null);
    if (pago === null) continue; // sem confirmação, tenta na próxima rodada
    if (pago) {
      lista = lista.filter(e => e.pedido !== entrada.pedido);
      mudou = true;
      resumo.jaPagos += 1;
      continue;
    }
    const enviou = await enviarRecuperacao(entrada, catalogo).catch(e => {
      console.error('enviarRecuperacao falhou:', entrada.pedido, e?.message);
      return false;
    });
    if (enviou) {
      entrada.recuperacaoEnviadaEm = new Date(agora).toISOString();
      mudou = true;
      resumo.enviados += 1;
      await registrarPedido(entrada.pedido, {
        pedido: entrada.pedido,
        recuperacaoEnviadaEm: entrada.recuperacaoEnviadaEm,
      }).catch(() => {});
    }
  }
  if (mudou) await salvarIndice(lista);
  return resumo;
}

// Versão "nunca quebra nada" pros gatilhos oportunistas.
export async function talvezProcessarRecuperacoes(catalogo) {
  try {
    return await processarRecuperacoes(catalogo);
  } catch (e) {
    console.error('recuperação falhou:', e?.message);
    return null;
  }
}
