// Sair: apaga o cookie de sessão.
import { json } from '../_lib.js';
import { exigirLoginAtivo, COOKIE_SESSAO, cookieApagar } from '../_auth.js';

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  res.setHeader('Set-Cookie', cookieApagar(COOKIE_SESSAO));
  return json(res, 200, { ok: true });
}
