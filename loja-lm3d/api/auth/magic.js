// Pede o link mágico por e-mail. Resposta sempre genérica (não revela se o
// e-mail tem pedidos ou não). POST { email }.
import { SITE_URL, json } from '../_lib.js';
import {
  exigirLoginAtivo, emailConfigurado, emailValido, normalizarEmail,
  tokenMagico, enviarLinkMagico, podePedirLinkMagico,
} from '../_auth.js';

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  if (!emailConfigurado()) return json(res, 503, { erro: 'login por e-mail ainda não configurado' });
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  const email = normalizarEmail(corpo?.email);
  const respostaGenerica = { ok: true, mensagem: 'Se o e-mail estiver certo, o link de acesso chega em instantes. Confere a caixa de entrada e o spam.' };
  if (!emailValido(email)) return json(res, 200, respostaGenerica);
  if (!podePedirLinkMagico(email)) return json(res, 200, respostaGenerica);
  const link = `${SITE_URL}/api/auth/magic-callback?token=${encodeURIComponent(tokenMagico(email))}`;
  const envio = await enviarLinkMagico(email, link);
  if (!envio.ok) console.error('link mágico não enviado:', envio.motivo);
  // Só em teste local (LOGIN_DEBUG=1 + provedor console) devolve o link.
  if (process.env.LOGIN_DEBUG === '1' && process.env.EMAIL_PROVIDER === 'console') {
    return json(res, 200, { ...respostaGenerica, linkDebug: link });
  }
  return json(res, 200, respostaGenerica);
}
