// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
import { PRODUTOS, mpToken, blobConfigurado, json } from './_lib.js';

export default async function handler(req, res) {
  const resposta = {
    pagamentoConfigurado: Boolean(mpToken()),
    armazenamentoConfigurado: blobConfigurado(),
    envioArquivosConfigurado: Boolean(process.env.ADMIN_SECRET),
  };
  // ?arquivos=1 (página admin): confere se os arquivos fonte já subiram
  if (req.query?.arquivos === '1' && blobConfigurado()) {
    try {
      const { head } = await import('@vercel/blob');
      resposta.arquivos = {};
      for (const [id, p] of Object.entries(PRODUTOS)) {
        try {
          const meta = await head(p.arquivo, { access: 'private' });
          resposta.arquivos[id] = { presente: true, tamanho: meta.size };
        } catch {
          resposta.arquivos[id] = { presente: false };
        }
      }
    } catch (e) {
      resposta.arquivosErro = e?.message;
    }
  }
  return json(res, 200, resposta);
}
