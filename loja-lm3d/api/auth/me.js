// Quem está logado? Também diz pra página/botão se o login está ativo e
// quais métodos estão configurados (sem expor nenhum segredo).
import { json } from '../_lib.js';
import { loginPronto, googleConfigurado, emailConfigurado, sessaoDaRequisicao } from '../_auth.js';

export default async function handler(req, res) {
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
