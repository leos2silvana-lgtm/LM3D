// Loja LM3D — login de clientes (integrado em 2026-12-21, atrás de flag).
//
// Nada aqui muda a loja enquanto LOGIN_ATIVO não for '1'/'true' na Vercel:
// todas as rotas de auth respondem 404 e o botão "Entrar" fica escondido.
//
// Segredos SÓ por variável de ambiente (nunca neste arquivo):
//   LOGIN_ATIVO=1                 liga o login (padrão: desligado)
//   SESSION_SECRET=...            segredo da sessão/link mágico (recomendado;
//                                 sem ele, deriva do MP_ACCESS_TOKEN — trocar o
//                                 token do Mercado Pago desloga todo mundo)
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   login com Google
//   RESEND_API_KEY                envio do link mágico (provedor plugável)
//   EMAIL_FROM=LM3D <loja@leomaker3d.com.br>  remetente (domínio verificado)
//   SITE_URL=https://www.leomaker3d.com.br    base dos links/redirects
//
// Assinatura no mesmo padrão do _lib.js: payload base64url + '.' + HMAC-SHA256.
import crypto from 'node:crypto';
import { SITE_URL, mpToken, blobConfigurado, json } from './_lib.js';

export const COOKIE_SESSAO = 'lm3d_sessao';
export const COOKIE_STATE = 'lm3d_oauth_state';
const SESSAO_DIAS = 30;
const MAGICO_MINUTOS = 30;

export function loginAtivo(env = process.env) {
  return ['1', 'true', 'sim'].includes(String(env.LOGIN_ATIVO || '').trim().toLowerCase());
}
// Pronto de verdade = flag ligada E SESSION_SECRET próprio definido.
// Sem o segredo próprio, a sessão derivaria do token do Mercado Pago e
// a renovação do token deslogaria todo mundo — então nem aparece.
export function loginPronto(env = process.env) {
  return loginAtivo(env) && Boolean(env.SESSION_SECRET);
}
export function googleConfigurado(env = process.env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}
export function emailConfigurado(env = process.env) {
  return Boolean(env.RESEND_API_KEY || env.EMAIL_PROVIDER === 'console');
}
// Responde 404 e devolve false quando o login está desligado.
export function exigirLoginAtivo(res) {
  if (loginPronto()) return true;
  json(res, 404, { erro: 'login ainda não ativado', codigo: 'login_desligado' });
  return false;
}

function segredo(env = process.env) {
  if (env.SESSION_SECRET) return crypto.createHash('sha256').update('lm3d-sessao:' + env.SESSION_SECRET).digest();
  const t = mpToken();
  if (!t) throw new Error('SESSION_SECRET (ou MP_ACCESS_TOKEN) não configurado');
  return crypto.createHash('sha256').update('lm3d-sessao:' + t).digest();
}
function hmac(texto, env) {
  return crypto.createHmac('sha256', segredo(env)).update(texto).digest('hex');
}
function iguais(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function selar(tipo, dados, env) {
  const payload = Buffer.from(JSON.stringify(dados)).toString('base64url');
  return `${payload}.${hmac(tipo + ':' + payload, env)}`;
}
function abrir(tipo, token, env) {
  const [payload, assinatura] = String(token || '').split('.');
  if (!payload || !assinatura) return null;
  let esperado;
  try { esperado = hmac(tipo + ':' + payload, env); } catch { return null; }
  if (!iguais(assinatura, esperado)) return null;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
  catch { return null; }
}

export function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}
export function emailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizarEmail(email));
}

// ---------- sessão (cookie assinado, sem banco) ----------
export function assinarSessao({ email, nome, via }, opts = {}) {
  const agora = opts.agora ?? Math.floor(Date.now() / 1000);
  return selar('sessao', {
    email: normalizarEmail(email), nome: nome || '', via: via || '',
    iat: agora, exp: agora + SESSAO_DIAS * 86400,
  }, opts.env);
}
export function lerSessao(token, opts = {}) {
  const dados = abrir('sessao', token, opts.env);
  if (!dados || !emailValido(dados.email)) return null;
  const agora = opts.agora ?? Math.floor(Date.now() / 1000);
  if (!dados.exp || dados.exp < agora) return null;
  return dados;
}

// ---------- link mágico (token assinado, 30 min) ----------
export function tokenMagico(email, opts = {}) {
  const agora = opts.agora ?? Math.floor(Date.now() / 1000);
  return selar('magico', {
    email: normalizarEmail(email),
    nonce: opts.nonce || crypto.randomBytes(12).toString('hex'),
    exp: agora + MAGICO_MINUTOS * 60,
  }, opts.env);
}
export function lerTokenMagico(token, opts = {}) {
  const dados = abrir('magico', token, opts.env);
  if (!dados || !emailValido(dados.email) || !dados.nonce) return null;
  const agora = opts.agora ?? Math.floor(Date.now() / 1000);
  if (!dados.exp || dados.exp < agora) return { expirado: true };
  return dados;
}
// Uso único do link mágico: registra o nonce no Blob privado.
// Sem Blob, o link vale até expirar (30 min) — documentado no plano.
export async function consumirNonceMagico(nonce) {
  if (!blobConfigurado()) return true;
  try {
    const { get, put } = await import('@vercel/blob');
    const caminho = `auth-usados/${crypto.createHash('sha256').update(nonce).digest('hex')}.json`;
    const ja = await get(caminho, { access: 'private' }).catch(() => null);
    if (ja && ja.statusCode === 200) return false; // já usado
    await put(caminho, JSON.stringify({ usadoEm: new Date().toISOString() }), {
      access: 'private', allowOverwrite: false, contentType: 'application/json',
    });
    return true;
  } catch (e) {
    console.error('consumirNonceMagico falhou:', e?.message);
    return true; // não trava o cliente por falha de infra; token expira em 30 min
  }
}

// ---------- cookies ----------
export function parseCookies(req) {
  const bruto = req?.headers?.cookie || '';
  const out = {};
  for (const parte of String(bruto).split(';')) {
    const i = parte.indexOf('=');
    if (i > 0) out[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim());
  }
  return out;
}
function cookie(nome, valor, maxAgeSeg) {
  return `${nome}=${encodeURIComponent(valor)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeg}`;
}
export function cookieSessao(token) { return cookie(COOKIE_SESSAO, token, SESSAO_DIAS * 86400); }
export function cookieState(valor) { return cookie(COOKIE_STATE, valor, 600); }
export function cookieApagar(nome) { return cookie(nome, '', 0); }
export function sessaoDaRequisicao(req) {
  return lerSessao(parseCookies(req)[COOKIE_SESSAO]);
}
export function redirecionar(res, destino, cookies = []) {
  res.status(302);
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('Location', destino);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

// ---------- Google OAuth ----------
export function urlGoogle(state, env = process.env) {
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID || '',
    redirect_uri: `${SITE_URL}/api/auth/google-callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}
export function novoState() { return crypto.randomBytes(16).toString('hex'); }

// ---------- envio de e-mail (plugável) ----------
// Hoje: Resend (RESEND_API_KEY) ou 'console' (só pra teste local).
// Trocar de provedor = trocar só esta função.
export async function enviarLinkMagico(email, link, env = process.env) {
  const assunto = 'Seu link de acesso — Loja LM3D 💚';
  const texto = [
    'Oi! 💚', '',
    'Clica no link abaixo pra entrar na Loja LM3D e ver seus pedidos:',
    link, '',
    `O link vale por ${MAGICO_MINUTOS} minutos e só pode ser usado uma vez.`,
    'Se não foi você que pediu, é só ignorar este e-mail.', '',
    'LM3D — @leomaker3d',
  ].join('\n');
  if (env.EMAIL_PROVIDER === 'console') {
    console.log('[login-preparado] link mágico para', email, link);
    return { ok: true, provedor: 'console' };
  }
  if (!env.RESEND_API_KEY) return { ok: false, motivo: 'provedor de e-mail não configurado' };
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'LM3D <loja@leomaker3d.com.br>',
      to: [email], subject: assunto, text: texto,
    }),
  });
  if (!resp.ok) {
    console.error('enviar e-mail falhou:', resp.status, (await resp.text()).slice(0, 200));
    return { ok: false, motivo: 'falha no provedor de e-mail' };
  }
  return { ok: true, provedor: 'resend' };
}

// Limite simples anti-spam do link mágico (memória da função; melhor esforço
// em serverless — o token assinado e o uso único são a proteção principal).
const pedidosRecentes = new Map();
export function podePedirLinkMagico(email, agoraMs = Date.now()) {
  const chave = normalizarEmail(email);
  const lista = (pedidosRecentes.get(chave) || []).filter(t => agoraMs - t < 15 * 60 * 1000);
  if (lista.length >= 3) { pedidosRecentes.set(chave, lista); return false; }
  lista.push(agoraMs);
  pedidosRecentes.set(chave, lista);
  return true;
}

// ---------- pedidos do cliente ----------
// Filtra os registros do Blob (pedidos/*.json) pelo e-mail do comprador.
// Registros antigos sem e-mail entram na lista "semEmail" pro preenchimento
// retroativo via API do Mercado Pago (feito em api/meus-pedidos.js).
export function filtrarPedidosDoCliente(registros, email) {
  const alvo = normalizarEmail(email);
  const meus = [], semEmail = [];
  for (const r of registros || []) {
    if (!r || !r.pedido) continue;
    if (r.email && emailValido(r.email)) {
      if (normalizarEmail(r.email) === alvo) meus.push(r);
    } else if (r.pagamento) {
      // sem e-mail OU e-mail inválido gravado (Pix convidado): tenta retroativo
      semEmail.push(r);
    }
  }
  const data = r => r.aprovadoEm || r.criadoEm || r.atualizadoEm || '';
  meus.sort((a, b) => String(data(b)).localeCompare(String(data(a))));
  return { meus, semEmail };
}
