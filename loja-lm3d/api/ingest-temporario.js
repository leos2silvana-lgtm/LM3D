// Canal TEMPORÁRIO e autenticado de ingestão do arquivo-fonte do
// Calendário Perpétuo (2026-12-28, pedido do Leonardo "pode subir ele
// lá pra mim"). Aceita UM arquivo, num caminho fixo do Blob privado,
// com token de uso único cujo hash está abaixo e validade de 2h.
// Este arquivo é removido logo após o upload confirmado.
import crypto from 'node:crypto';
import { gravarArquivoPrivado, lerArquivoFonte, iguais, json } from './_lib.js';

export const config = { api: { bodyParser: false } };

const HASH_TOKEN = '590d808f5cfa764e4433cdfe6a68b0664bbaad13add73ca395ff9c42f1b30291';
const EXPIRA_EM = 1798482318; // unix, 2026-12-28 +2h
const CAMINHO = 'arquivos/CALENDARIO-PERPETUO.3mf';
const MAX_BYTES = 5 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'metodo nao permitido' });
  if (Math.floor(Date.now() / 1000) > EXPIRA_EM) {
    return json(res, 410, { erro: 'canal temporario expirado' });
  }
  const token = String(req.headers['x-lm3d-ingest'] || '');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  if (!token || !iguais(hash, HASH_TOKEN)) {
    await new Promise(r => setTimeout(r, 600));
    return json(res, 401, { erro: 'nao autorizado' });
  }
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > MAX_BYTES) return json(res, 413, { erro: 'arquivo grande demais' });
    partes.push(parte);
  }
  const buf = Buffer.concat(partes);
  // 3MF é um zip: precisa começar com PK\x03\x04
  if (buf.length < 1024 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return json(res, 400, { erro: 'arquivo nao parece um 3MF' });
  }
  await gravarArquivoPrivado(CAMINHO, buf, 'model/3mf');
  const gravado = await lerArquivoFonte(CAMINHO, { semCache: true });
  const sha = crypto.createHash('sha256').update(gravado || Buffer.alloc(0)).digest('hex');
  return json(res, 200, {
    ok: true, caminho: CAMINHO, bytes: gravado?.length || 0, sha256: sha,
  });
}
