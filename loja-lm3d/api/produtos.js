// Catálogo público da vitrine: só produtos ativos, sem caminho de arquivo.
import { lerCatalogo, produtosOrdenados, produtoPublico, json } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { erro: 'método não permitido' });
  const catalogo = await lerCatalogo();
  const produtos = produtosOrdenados(catalogo)
    .filter(p => p.ativo)
    .map(produtoPublico);
  return json(res, 200, { produtos });
}
