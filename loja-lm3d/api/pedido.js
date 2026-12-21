// Consulta o pagamento na API do Mercado Pago e, só se aprovado,
// devolve os links de download (expiráveis) dos produtos do pedido.
import {
  lerCatalogo, acharProduto, mpToken, buscarPagamento, conferirPagamento,
  tokenDownload, registrarPedido, identificacaoComprador, json,
} from './_lib.js';

export default async function handler(req, res) {
  if (!mpToken()) return json(res, 503, { erro: 'pagamento automático ainda não configurado', codigo: 'sem_token' });
  const paymentId = req.query?.payment_id || req.query?.collection_id;
  if (!paymentId || !/^\d+$/.test(String(paymentId))) {
    return json(res, 400, { erro: 'payment_id inválido' });
  }
  const pagamento = await buscarPagamento(paymentId);
  if (!pagamento) return json(res, 404, { erro: 'pagamento não encontrado' });

  const catalogo = await lerCatalogo();
  const conferencia = conferirPagamento(pagamento, catalogo);
  if (!conferencia.ok) return json(res, 400, { erro: conferencia.motivo });

  const { pedido, ids, total } = conferencia.pedido;
  const nomeDe = id => acharProduto(catalogo, id)?.nomeCheckout
    || acharProduto(catalogo, id)?.nome || id;
  const resposta = {
    pedido, total,
    status: pagamento.status, // approved | pending | in_process | rejected | cancelled...
    produtos: ids.map(id => ({ id, nome: nomeDe(id) })),
    downloads: [],
  };
  if (conferencia.aprovado) {
    await registrarPedido(pedido, {
      pedido, produtos: ids, total,
      status: pagamento.status,
      pagamento: String(pagamento.id),
      email: identificacaoComprador(pagamento).email.toLowerCase(),
      nome: identificacaoComprador(pagamento).nome,
      metodo: pagamento.payment_method_id || null,
      aprovadoEm: pagamento.date_approved || null,
      atualizadoEm: new Date().toISOString(),
    });
    resposta.downloads = ids.map(id => ({
      id, nome: nomeDe(id),
      arquivo: acharProduto(catalogo, id)?.arquivoNome || `${id}.3mf`,
      url: `/api/download?token=${encodeURIComponent(tokenDownload(paymentId, id))}`,
    }));
  }
  return json(res, 200, resposta);
}
