// Emissão de token de upload direto pro Blob privado (arquivos fonte).
// Só o Leonardo, com a senha ADMIN_SECRET que ele mesmo cria na Vercel.
// Só aceita os dois caminhos oficiais dos produtos.
import crypto from 'node:crypto';
import { handleUpload } from '@vercel/blob/client';
import { PRODUTOS, json } from './_lib.js';

const CAMINHOS = new Set(Object.values(PRODUTOS).map(p => p.arquivo));

function senhaOk(req) {
  const esperada = process.env.ADMIN_SECRET || '';
  const enviada = req.headers['x-admin-secret'] || '';
  if (!esperada || !enviada) return false;
  const a = Buffer.from(esperada), b = Buffer.from(String(enviada));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  try {
    const resultado = await handleUpload({
      body: corpo,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!senhaOk(req)) throw new Error('senha incorreta');
        if (!CAMINHOS.has(pathname)) throw new Error('caminho não permitido');
        return {
          allowedContentTypes: ['application/octet-stream', 'model/3mf', 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml'],
          maximumSizeInBytes: 300 * 1024 * 1024,
          allowOverwrite: true,
          addRandomSuffix: false,
        };
      },
      onUploadCompleted: async ({ blob }) => {
        console.log('arquivo fonte atualizado:', blob.pathname, blob.size);
      },
    });
    return json(res, 200, resultado);
  } catch (e) {
    return json(res, 400, { erro: e?.message || 'upload recusado' });
  }
}
