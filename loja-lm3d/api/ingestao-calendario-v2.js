// Canal TEMPORARIO de ingestao da v2 do Calendario Perpetuo (2026-12-28).
// Remover logo apos o upload. So aceita o hash exato esperado.
import crypto from 'node:crypto';
import { gravarArquivoPrivado, lerArquivoFonte, lerCorpo, json } from './_lib.js';
const HASH_TOKEN = '3b5ef10cab0e6f5fc6184a45839bf53e6a12f28a87bd0f3cd9eabd3bf26f7792';
const SHA_ESPERADO = '1e37d244d1ab11a97df288b014327249ccbe1a6982588556c55e5259ee26044a';
const CAMINHO = 'arquivos/CALENDARIO-PERPETUO.3mf';
function ok(req) {
  const t = String(req.headers['x-ingestao-token'] || '');
  return crypto.createHash('sha256').update(t).digest('hex') === HASH_TOKEN;
}
export default async function handler(req, res) {
  if (!ok(req)) return json(res, 403, { erro: 'nao autorizado' });
  if (req.method === 'GET') {
    const atual = await lerArquivoFonte(CAMINHO, { semCache: true });
    return json(res, 200, { tamanho: atual?.length || 0, sha256: atual ? crypto.createHash('sha256').update(atual).digest('hex') : null });
  }
  if (req.method !== 'POST') return json(res, 405, { erro: 'metodo' });
  const corpo = await lerCorpo(req);
  const buf = Buffer.from(String(corpo?.base64 || ''), 'base64');
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (sha !== SHA_ESPERADO) return json(res, 400, { erro: 'hash divergente', sha });
  await gravarArquivoPrivado(CAMINHO, buf, 'application/octet-stream');
  const relido = await lerArquivoFonte(CAMINHO, { semCache: true });
  const shaRelido = relido ? crypto.createHash('sha256').update(relido).digest('hex') : null;
  return json(res, 200, { ok: shaRelido === SHA_ESPERADO, tamanho: buf.length, sha256: shaRelido });
}
