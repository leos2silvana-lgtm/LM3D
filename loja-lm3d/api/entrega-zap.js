// Entrega temporária venda WhatsApp — Calendário Perpétuo v2 (2026-12-28).
// Link assinado por token aleatório (só o hash fica no código), expira em 72h.
import crypto from 'node:crypto';
import { lerCatalogo, acharProduto, lerArquivoFonte, marcar3mf, json, gravarArquivoPrivado, lerCorpo } from './_lib.js';
export const config = { maxDuration: 60 };
const TOKENS = [
  { hash: '77a6766e1e80fb7bc0917952eb1ad87ad8761ce140b14d0a7d66147eaa0a1988', exp: 1798751978 },
  { hash: '5ae7857eb1db5e67e12cc2a145e50d969ba861d7c85decf16b30dcc5bb41bc90', exp: 1798752248 },
  { hash: '789671a45015761330a0d8cb10c048a8fafa70ea1f76805d9c365a756f9f7b39', exp: 1798752507 },
];

// TEMPORARIO 2026-12-28: ingestao nova versao calendario (remover apos upload)
const HASH_INGESTAO = 'b24c860a57846493d47ace591d8c98570123f6f9b28fb8f57fc9f3146f273efe';
const SHA_NOVO = '431f393bbb6dfca3d88df85d6f87b413f342c642468e85c1861d945103ee793f';
async function ingestaoTemporaria(req, res) {
  const t = String(req.headers['x-ingestao-token'] || '');
  if (crypto.createHash('sha256').update(t).digest('hex') !== HASH_INGESTAO) return json(res, 403, { erro: 'nao autorizado' });
  const caminho = 'arquivos/CALENDARIO-PERPETUO.3mf';
  if (req.method === 'GET') {
    const atual = await lerArquivoFonte(caminho, { semCache: true });
    return json(res, 200, { tamanho: atual?.length || 0, sha256: atual ? crypto.createHash('sha256').update(atual).digest('hex') : null });
  }
  const corpo = await lerCorpo(req);
  const buf = Buffer.from(String(corpo?.base64 || ''), 'base64');
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (sha !== SHA_NOVO) return json(res, 400, { erro: 'hash divergente', sha });
  await gravarArquivoPrivado(caminho, buf, 'application/octet-stream');
  const relido = await lerArquivoFonte(caminho, { semCache: true });
  const shaRelido = relido ? crypto.createHash('sha256').update(relido).digest('hex') : null;
  return json(res, 200, { ok: shaRelido === SHA_NOVO, tamanho: buf.length, sha256: shaRelido });
}
export default async function handler(req, res) {
  if (req.query?.ingestao === 'v3') return ingestaoTemporaria(req, res);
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
