// Login de clientes — todas as rotas de auth numa função só
// (plano Hobby da Vercel tem teto de 12 funções; a loja já usa 11).
// URLs públicas continuam as mesmas via rewrite no vercel.json:
//   /api/auth/google           início do login com Google (state anti-CSRF)
//   /api/auth/google-callback  volta do Google → sessão (redirect URI)
//   /api/auth/magic            pede link mágico por e-mail (resposta genérica)
//   /api/auth/magic-callback   clique no link → sessão (uso único via Blob)
//   /api/auth/me               quem está logado / login ativo? / métodos
//   /api/auth/logout           sair
// Tudo atrás da flag LOGIN_ATIVO (+ SESSION_SECRET): desligado, 404.
// (Deploy final após consolidação das rotas — 2026-12-21.)
import { SITE_URL, json } from './_lib.js';
import {
  exigirLoginAtivo, loginPronto, googleConfigurado, emailConfigurado,
  urlGoogle, novoState, cookieState, parseCookies, COOKIE_STATE, COOKIE_SESSAO,
  assinarSessao, cookieSessao, cookieApagar, redirecionar, sessaoDaRequisicao,
  emailValido, normalizarEmail, tokenMagico, enviarLinkMagico,
  podePedirLinkMagico, lerTokenMagico, consumirNonceMagico,
} from './_auth.js';

async function google(req, res) {
  if (!exigirLoginAtivo(res)) return;
  if (!googleConfigurado()) return json(res, 503, { erro: 'login com Google ainda não configurado' });
  const state = novoState();
  return redirecionar(res, urlGoogle(state), [cookieState(state)]);
}

async function googleCallback(req, res) {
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

async function magic(req, res) {
  if (!exigirLoginAtivo(res)) return;
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  if (!emailConfigurado()) return json(res, 503, { erro: 'login por e-mail ainda não configurado' });
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  const email = normalizarEmail(corpo?.email);
  const respostaGenerica = { ok: true, mensagem: 'Se o e-mail estiver certo, o link de acesso chega em instantes. Confere a caixa de entrada e o spam.' };
  if (!emailValido(email)) return json(res, 200, respostaGenerica);
  if (!podePedirLinkMagico(email)) return json(res, 200, respostaGenerica);
  const link = `${SITE_URL}/api/auth/magic-callback?token=${tokenMagico(email)}`;
  const envio = await enviarLinkMagico(email, link);
  if (!envio.ok) console.error('link mágico não enviado:', envio.motivo);
  // Só em teste local (LOGIN_DEBUG=1 + provedor console) devolve o link.
  if (process.env.LOGIN_DEBUG === '1' && process.env.EMAIL_PROVIDER === 'console') {
    return json(res, 200, { ...respostaGenerica, linkDebug: link });
  }
  return json(res, 200, respostaGenerica);
}

async function magicCallback(req, res) {
  if (!exigirLoginAtivo(res)) return;
  const dados = lerTokenMagico(req.query?.token);
  if (!dados || dados.expirado) return redirecionar(res, '/meus-pedidos.html?erro=link-expirado');
  if (!(await consumirNonceMagico(dados.nonce))) {
    return redirecionar(res, '/meus-pedidos.html?erro=link-usado');
  }
  const sessao = assinarSessao({ email: dados.email, nome: '', via: 'email' });
  return redirecionar(res, '/meus-pedidos.html', [cookieSessao(sessao)]);
}

async function me(req, res) {
  if (!loginPronto()) return json(res, 200, { ativo: false, logado: false });
  const sessao = sessaoDaRequisicao(req);
  return json(res, 200, {
    ativo: true,
    metodos: { google: googleConfigurado(), email: emailConfigurado() },
    logado: Boolean(sessao),
    email: sessao?.email || null,
    nome: sessao?.nome || null,
  });
}

async function logout(req, res) {
  if (!exigirLoginAtivo(res)) return;
  res.setHeader('Set-Cookie', cookieApagar(COOKIE_SESSAO));
  return json(res, 200, { ok: true });
}

const ROTAS = {
  google, 'google-callback': googleCallback,
  magic, 'magic-callback': magicCallback,
  me, logout,
};

export default async function handler(req, res) {
  const rota = ROTAS[req.query?.acao];
  if (!rota) return json(res, 404, { erro: 'rota não encontrada' });
  return rota(req, res);
}
