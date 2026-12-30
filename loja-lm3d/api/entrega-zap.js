// Entrega temporária venda WhatsApp — Calendário Perpétuo v2 (2026-12-28).
// Link assinado por token aleatório (só o hash fica no código), expira em 72h.
import crypto from 'node:crypto';
import { lerCatalogo, acharProduto, lerArquivoFonte, marcar3mf, json, lerCorpo, SITE_URL } from './_lib.js';
export const config = { maxDuration: 60 };
const TOKENS = [
  { hash: '77a6766e1e80fb7bc0917952eb1ad87ad8761ce140b14d0a7d66147eaa0a1988', exp: 1798751978 },
  { hash: '5ae7857eb1db5e67e12cc2a145e50d969ba861d7c85decf16b30dcc5bb41bc90', exp: 1798752248 },
  { hash: '789671a45015761330a0d8cb10c048a8fafa70ea1f76805d9c365a756f9f7b39', exp: 1798752507 },
  { hash: '1a6ee3573a76b372a9f7bf30f1f932fc96f257263e709273971d959cc091d78f', exp: 1798856563 },
];


// CANAL TEMPORÁRIO (remover após o disparo): envio de e-mail de entrega.
const TEMP_HASH = 'd075a21157b51e43202c6619edc850a70fefcbea4c03d1b664bdc7e76c6a6b95';
async function enviarEmailTemp(req, res) {
  const chave = String(req.headers?.['x-lm3d-temp'] || '');
  const kh = crypto.createHash('sha256').update(chave).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(kh), Buffer.from(TEMP_HASH))) return json(res, 403, { erro: 'não autorizado' });
  const corpo = await lerCorpo(req) || {};
  const para = String(corpo.para || '');
  const tokenDl = String(corpo.token || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para) || !tokenDl) return json(res, 400, { erro: 'dados inválidos' });
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return json(res, 503, { erro: 'e-mail não configurado' });
  const url = SITE_URL + '/api/entrega-zap?t=' + encodeURIComponent(tokenDl);
  const assunto = 'Seu arquivo chegou! 💚 Calendário Perpétuo LM3D — Loja LM3D';
  const html = '<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#050807;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#ffffff">'
    + '<div style="max-width:560px;margin:0 auto;background:#0b120d;border:1px solid #1e3a26;border-radius:18px;padding:28px 24px">'
    + '<p style="margin:0 0 6px;font-size:22px;font-weight:900">Loja <span style="color:#2bff62">LM3D</span> 💚</p>'
    + '<h1 style="margin:0 0 12px;font-size:24px">Seu arquivo chegou! 🎉</h1>'
    + '<p style="margin:0 0 12px;line-height:1.55">O arquivo do <b>Calendário Perpétuo LM3D</b> (o do balanço) já tá liberado, marcado com a sua identificação. É só baixar:</p>'
    + '<a href="' + url + '" style="display:block;text-align:center;background:linear-gradient(135deg,#8dffab,#2bff62 55%,#12b356);color:#04140a;font-weight:900;font-size:16px;text-decoration:none;border-radius:12px;padding:14px;margin:10px 0">⬇️ Baixar o Calendário Perpétuo</a>'
    + '<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">O botão acima vale por <b style="color:#ffffff">72 horas</b>. Se expirar ou der algum problema, chama no WhatsApp que a gente gera um link novo.</p>'
    + '<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">⚖️ <b style="color:#ffffff">Licença:</b> pode vender a peça impressa à vontade. O arquivo digital <b style="color:#ffffff">não pode ser repassado</b>, compartilhado nem revendido — cada cópia é marcada digitalmente com a identificação do comprador.</p>'
    + '<p style="margin:14px 0 0;line-height:1.55;color:#b7c9bb">Qualquer problema, chama no <a href="https://wa.me/5535998257941" style="color:#2bff62">WhatsApp</a> que a gente resolve na hora. Quando imprimir, manda foto da peça pra gente repostar! 🖨️</p>'
    + '<p style="margin:18px 0 0;color:#8fa694;font-size:14px">LM3D — @leomaker3d • www.leomaker3d.com.br</p>'
    + '</div></body></html>';
  const texto = ['Loja LM3D 💚 — Seu arquivo chegou! 🎉','','O arquivo do Calendário Perpétuo LM3D (o do balanço) já tá liberado, marcado com a sua identificação. Baixa aqui:',url,'','O link vale por 72 horas. Se expirar ou der algum problema, chama no WhatsApp que a gente gera um link novo.','','Licença: pode vender a peça impressa à vontade. O arquivo digital não pode ser repassado, compartilhado nem revendido — cada cópia é marcada digitalmente com a identificação do comprador.','','Qualquer problema, chama no WhatsApp: https://wa.me/5535998257941','Quando imprimir, manda foto da peça pra gente repostar! 🖨️','','LM3D — @leomaker3d'].join('\n');
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'lm3d-entrega-email-' + TEMP_HASH.slice(0,16) },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [para], subject: assunto, html, text: texto }),
  });
  const dados = await resp.json().catch(() => null);
  if (!resp.ok) return json(res, 502, { erro: 'provedor recusou', status: resp.status, detalhe: String(dados?.message || dados?.name || '').slice(0,160) });
  return json(res, 200, { ok: true, provedorId: dados?.id || null });
}

export default async function handler(req, res) {
  if (req.method === 'POST') return enviarEmailTemp(req, res);
  const token = String(req.query?.t || '');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const entrada = TOKENS.find(e => hash.length === e.hash.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(e.hash)));
  if (!entrada) return json(res, 403, { erro: 'link inválido' });
  const HASH = entrada.hash;
  if (Math.floor(Date.now()/1000) > entrada.exp) return json(res, 410, { erro: 'link expirado — chama no WhatsApp' });
  const catalogo = await lerCatalogo();
  const produto = acharProduto(catalogo, 'calendario-perpetuo');
  if (!produto?.arquivo) return json(res, 404, { erro: 'produto não encontrado' });
  const fonte = await lerArquivoFonte(produto.arquivo);
  if (!fonte) return json(res, 503, { erro: 'arquivo indisponível — chama no WhatsApp' });
  const data = new Date().toISOString().slice(0,10);
  const codigo = 'LM3D-CALENDARIOPERPETUO-' + data.replace(/-/g,'') + '-ZAP' + HASH.slice(0,5).toUpperCase();
  const entrega = marcar3mf(fonte, { comprador: 'Cliente WhatsApp LM3D', email: '', produtoNome: produto.nomeCheckout || produto.nome, codigo, data });
  res.status(200);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${produto.arquivoNome || 'CALENDARIO-PERPETUO.3mf'}"`);
  res.setHeader('Content-Length', entrega.length);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(entrega);
}
