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

// Canal temporário de upload (2026-12-29, manter Perpétuo + Semanal): removido após uso.
const UPLOAD_HASH = '6404fcd5ab491ee40b4a81fc4512df6f00d2e09c03f7298779660b527596d724';
const UPLOAD_DESTINOS = { perpetuo: 'arquivos/CALENDARIO-PERPETUO.3mf', semanal: 'arquivos/CALENDARIO-SEMANAL.3mf' };
async function canalUpload(req, res) {
  const token = String(req.query?.upload || '');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(UPLOAD_HASH))) return json(res, 403, { erro: 'negado' });
  const destino = UPLOAD_DESTINOS[String(req.query?.destino || '')];
  if (!destino) return json(res, 400, { erro: 'destino inválido' });
  if (req.method === 'GET') {
    const buf = await lerArquivoFonte(destino, { semCache: true });
    return json(res, 200, { destino, bytes: buf?.length || 0, sha256: buf ? crypto.createHash('sha256').update(buf).digest('hex') : null });
  }
  const corpo = await lerCorpo(req);
  const buf = Buffer.from(String(corpo?.base64 || ''), 'base64');
  if (buf.length < 100000 || buf.subarray(0,2).toString() !== 'PK') return json(res, 400, { erro: 'arquivo inválido', bytes: buf.length });
  await gravarArquivoPrivado(destino, buf, 'application/octet-stream');
  const relido = await lerArquivoFonte(destino, { semCache: true });
  return json(res, 200, { ok: true, destino, bytes: relido?.length || 0, sha256: relido ? crypto.createHash('sha256').update(relido).digest('hex') : null });
}

export default async function handler(req, res) {
  if (req.query?.upload) return canalUpload(req, res);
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
