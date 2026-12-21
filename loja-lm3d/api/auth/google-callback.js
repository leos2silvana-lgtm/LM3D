// Volta do Google: confere state, troca o código, lê o e-mail verificado
// e cria a sessão da loja (cookie assinado). Nenhuma senha passa por aqui.
import { SITE_URL, json } from '../_lib.js';
import {
  exigirLoginAtivo, googleConfigurado, parseCookies, COOKIE_STATE,
  assinarSessao, cookieSessao, cookieApagar, redirecionar,
} from '../_auth.js';

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  if (!googleConfigurado()) return json(res, 503, { erro: 'login com Google ainda não configurado' });
  const { code, state } = req.query || {};
  const stateCookie = parseCookies(req)[COOKIE_STATE];
  if (!code || !state || !stateCookie || state !== stateCookie) {
    return redirecionar(res, '/meus-pedidos.html?erro=google', [cookieApagar(COOKIE_STATE)]);
  }
  try {
    const troca = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${SITE_URL}/api/auth/google-callback`,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await troca.json().catch(() => null);
    if (!troca.ok || !tokens?.access_token) throw new Error('troca de código falhou');
    const infoResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const info = await infoResp.json().catch(() => null);
    if (!infoResp.ok || !info?.email || info.email_verified !== true) {
      throw new Error('e-mail do Google não verificado');
    }
    const sessao = assinarSessao({ email: info.email, nome: info.name || '', via: 'google' });
    return redirecionar(res, '/meus-pedidos.html', [cookieSessao(sessao), cookieApagar(COOKIE_STATE)]);
  } catch (e) {
    console.error('google-callback falhou:', e?.message);
    return redirecionar(res, '/meus-pedidos.html?erro=google', [cookieApagar(COOKIE_STATE)]);
  }
}
