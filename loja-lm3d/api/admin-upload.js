// Emissão de token de upload direto pro Blob privado (arquivo-fonte do
// produto, enviado pelo painel). Exige sessão do painel (cookie) ou a
// senha no header, como no admin antigo. Só aceita caminhos arquivos/*.3mf|stl|zip.
import { handleUpload } from '@vercel/blob/client';
import { sessaoAdminOk, lerCorpo, json } from './_lib.js';

const CAMINHO_OK = /^arquivos\/[A-Za-z0-9][A-Za-z0-9._-]*\.(3mf|stl|zip)$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  const corpo = await lerCorpo(req);
  try {
    const resultado = await handleUpload({
      body: corpo,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!sessaoAdminOk(req)) throw new Error('faça login no painel');
        if (!CAMINHO_OK.test(pathname)) throw new Error('caminho não permitido');
        return {
          allowedContentTypes: [
            'application/octet-stream', 'model/3mf', 'model/stl',
            'application/vnd.ms-package.3dmanufacturing-3dmodel+xml',
            'application/zip', 'application/x-zip-compressed',
          ],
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
