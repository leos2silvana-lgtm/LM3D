// Serve a foto do produto.
//  ?padrao=<id>        -> foto migrada dos 4 produtos originais (_fotos.js)
//  ?caminho=fotos/...  -> foto enviada pelo painel, guardada no Blob privado
// Só a pasta fotos/ é servida; arquivo-fonte (arquivos/) nunca sai daqui.
import { FOTOS_PADRAO } from './_fotos.js';
import { lerArquivoFonte, json } from './_lib.js';

const TIPOS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { erro: 'método não permitido' });

  const padrao = String(req.query?.padrao || '');
  if (padrao) {
    const b64 = FOTOS_PADRAO[padrao];
    if (!b64) return json(res, 404, { erro: 'foto não encontrada' });
    const buf = Buffer.from(b64, 'base64');
    res.status(200);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    return res.end(buf);
  }

  const caminho = String(req.query?.caminho || '');
  if (!/^fotos\/[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp)$/.test(caminho)) {
    return json(res, 400, { erro: 'caminho inválido' });
  }
  let buf = null;
  try { buf = await lerArquivoFonte(caminho); } catch (e) {
    console.error('ler foto falhou:', e?.message);
  }
  if (!buf) return json(res, 404, { erro: 'foto não encontrada' });
  const ext = caminho.split('.').pop();
  res.status(200);
  res.setHeader('Content-Type', TIPOS[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  return res.end(buf);
}
