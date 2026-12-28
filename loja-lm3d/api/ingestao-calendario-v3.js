// Canal TEMPORARIO de ingestao da nova versao do Calendario Perpetuo (2026-12-28).
// Remover logo apos o upload. So aceita o hash exato esperado.
import crypto from 'node:crypto';
import { gravarArquivoPrivado, lerArquivoFonte, lerCorpo, json } from './_lib.js';
export const config = { maxDuration: 60 };
const HASH_TOKEN = 'b24c860a57846493d47ace591d8c98570123f6f9b28fb8f57fc9f3146f273efe';
const SHA_ESPERADO = '431f393bbb6dfca3d88df85d6f87b413f342c642468e85c1861d945103ee793f';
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

// republicacao forcada 2026-12-28
