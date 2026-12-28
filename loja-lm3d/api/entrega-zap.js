// Entrega temporária venda WhatsApp — Calendário Perpétuo v2 (2026-12-28).
// Link assinado por token aleatório (só o hash fica no código), expira em 72h.
import crypto from 'node:crypto';
import { lerCatalogo, acharProduto, lerArquivoFonte, marcar3mf, json, lerRegistrosPedidos, registrarPedido, tokenDownload, SITE_URL } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';
const AVISO_HASH = '6c35b12e185166fb0cf126d2e34a6884b0141f3a0b5dd20a582a317218bbe8ff';
async function avisoAjuste(req, res) {
  const t = String(req.query?.aviso || '');
  const h = crypto.createHash('sha256').update(t).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(h), Buffer.from(AVISO_HASH))) return json(res, 403, { erro: 'inválido' });
  if (!emailDownloadAtivo()) return json(res, 503, { erro: 'email inativo' });
  const registros = await lerRegistrosPedidos();
  const alvos = registros.filter(r => r.status === 'approved' && Array.isArray(r.produtos) && r.produtos.includes('calendario-perpetuo') && r.email && r.pagamento);
  let enviados = 0, jaAvisados = 0, falhas = 0;
  for (const r of alvos) {
    if (r.avisoAjusteV2Em) { jaAvisados++; continue; }
    const url = `${SITE_URL}/api/download?token=${tokenDownload(r.pagamento, 'calendario-perpetuo')}`;
    const texto = ['Loja LM3D 💚 — Atualização do Calendário Perpétuo! 📅', '', 'Saiu um ajuste fino no arquivo v2 (porta-objetos + porta-celular). Baixa a versão nova, grátis, por este link (válido por 72 horas):', url, '', `Ou entra em Meus pedidos com este mesmo e-mail: ${SITE_URL}/meus-pedidos.html`, '', 'Qualquer problema, chama no WhatsApp: https://wa.me/5535998257941', '', 'LM3D — @leomaker3d'].join('\n');
    const html = `<div style="font-family:system-ui,sans-serif;background:#050807;color:#fff;padding:24px"><h1>Atualização do Calendário Perpétuo! 📅💚</h1><p>Saiu um ajuste fino no arquivo v2 (porta-objetos + porta-celular). Baixa a versão nova, grátis:</p><p><a href="${url}" style="display:inline-block;background:#2bff62;color:#04140a;font-weight:900;padding:14px 20px;border-radius:12px;text-decoration:none">⬇️ Baixar versão nova</a></p><p>Link válido por 72 horas. Depois, entra em <a href="${SITE_URL}/meus-pedidos.html" style="color:#2bff62">Meus pedidos</a> com este mesmo e-mail.</p><p>LM3D — @leomaker3d</p></div>`;
    const resp = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `lm3d-aviso-ajuste-v2-${r.pedido}` }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [r.email], subject: 'Atualização gratuita 📅 Calendário Perpétuo LM3D', html, text: texto }) });
    if (!resp.ok) { falhas++; continue; }
    await registrarPedido(r.pedido, { pedido: r.pedido, avisoAjusteV2Em: new Date().toISOString() });
    enviados++;
  }
  return json(res, 200, { ok: true, alvos: alvos.length, enviados, jaAvisados, falhas });
}
export const config = { maxDuration: 60 };
const TOKENS = [
  { hash: '77a6766e1e80fb7bc0917952eb1ad87ad8761ce140b14d0a7d66147eaa0a1988', exp: 1798751978 },
  { hash: '5ae7857eb1db5e67e12cc2a145e50d969ba861d7c85decf16b30dcc5bb41bc90', exp: 1798752248 },
  { hash: '789671a45015761330a0d8cb10c048a8fafa70ea1f76805d9c365a756f9f7b39', exp: 1798752507 },
];
export default async function handler(req, res) {
  if (req.query?.aviso) return avisoAjuste(req, res);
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
