// Clique no link mágico: confere assinatura/expiração/uso único e cria a sessão.
import {
  exigirLoginAtivo, lerTokenMagico, consumirNonceMagico,
  assinarSessao, cookieSessao, redirecionar,
} from '../_auth.js';

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  const dados = lerTokenMagico(req.query?.token);
  if (!dados || dados.expirado) return redirecionar(res, '/meus-pedidos.html?erro=link-expirado');
  if (!(await consumirNonceMagico(dados.nonce))) {
    return redirecionar(res, '/meus-pedidos.html?erro=link-usado');
  }
  const sessao = assinarSessao({ email: dados.email, nome: '', via: 'email' });
  return redirecionar(res, '/meus-pedidos.html', [cookieSessao(sessao)]);
}
