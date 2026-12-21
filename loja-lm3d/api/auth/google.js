// Início do login com Google: gera state anti-CSRF e manda pro Google.
import { json } from '../_lib.js';
import { exigirLoginAtivo, googleConfigurado, urlGoogle, novoState, cookieState, redirecionar } from '../_auth.js';

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  if (!googleConfigurado()) return json(res, 503, { erro: 'login com Google ainda não configurado' });
  const state = novoState();
  return redirecionar(res, urlGoogle(state), [cookieState(state)]);
}
