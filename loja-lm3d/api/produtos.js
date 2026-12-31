// Catálogo público da vitrine: só produtos ativos, sem caminho de arquivo.
// Cache de 60s (CDN + memória) para economizar operações do Vercel Blob;
// mudança no painel pode levar até 1 minuto para aparecer aqui. Checkout
// e download continuam lendo o catálogo fresco, sem cache.
import {
  lerCatalogo, produtosOrdenados, produtoPublico, json, lerArquivosEntregues,
} from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { erro: 'método não permitido' });
  const catalogo = await lerCatalogo({ usarCache: true });
  const produtos = produtosOrdenados(catalogo)
    .filter(p => p.ativo)
    .map(produtoPublico);
  // Prova social: total de arquivos já entregues (agregado, com cache).
  const entregues = await lerArquivosEntregues().catch(() => 0);
  return json(res, 200, { produtos, entregues },
    'public, s-maxage=60, stale-while-revalidate=300');
}
