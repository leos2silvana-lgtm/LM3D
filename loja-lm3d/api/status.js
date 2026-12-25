// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import { lerCatalogo, mpToken, blobConfigurado, json } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';

export default async function handler(req, res) {
  const resposta = {
    pagamentoConfigurado: Boolean(mpToken()),
    armazenamentoConfigurado: blobConfigurado(),
    envioArquivosConfigurado: Boolean(process.env.ADMIN_SECRET),
    // E-mail automático de download: só true com flag + chave + remetente
    // configurados (a chave em si nunca aparece aqui).
    emailDownloadAtivo: emailDownloadAtivo(),
    loginClientesAtivo: ['1', 'true', 'sim'].includes(String(process.env.LOGIN_ATIVO || '').trim().toLowerCase())
      && Boolean(process.env.SESSION_SECRET),
  };
  // ?arquivos=1 (painel): confere se os arquivos fonte já subiram
  if (req.query?.arquivos === '1' && blobConfigurado()) {
    try {
      const { head } = await import('@vercel/blob');
      const catalogo = await lerCatalogo();
      resposta.arquivos = {};
      for (const p of catalogo.produtos) {
        if (p.tipo !== 'pago' || !p.arquivo) continue;
        try {
          const meta = await head(p.arquivo, { access: 'private' });
          resposta.arquivos[p.id] = { presente: true, tamanho: meta.size };
        } catch {
          resposta.arquivos[p.id] = { presente: false };
        }
      }
    } catch (e) {
      resposta.arquivosErro = e?.message;
    }
  }
  return json(res, 200, resposta);
}
