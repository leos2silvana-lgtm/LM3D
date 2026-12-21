// Consulta o pagamento na API do Mercado Pago e, só se aprovado,
// devolve os links de download (expiráveis) dos produtos do pedido.
import { PRODUTOS, mpToken, buscarPagamento, conferirPagamento, tokenDownload, json } from './_lib.js';

export default async function handler(req, res) {
  if (!mpToken()) return json(res, 503, { erro: 'pagamento automático ainda não configurado', codigo: 'sem_token' });
  const paymentId = req.query?.payment_id || req.query?.collection_id;
  if (!paymentId || !/^\d+$/.test(String(paymentId))) {
    return json(res, 400, { erro: 'payment_id inválido' });
  }
  const pagamento = await buscarPagamento(paymentId);
  if (!pagamento) return json(res, 404, { erro: 'pagamento não encontrado' });
  const conferencia = conferirPagamento(pagamento);
  if (!conferencia.ok) return json(res, 400, { erro: conferencia.motivo });

  const { pedido, ids, total } = conferencia.pedido;
  const resposta = {
    pedido, total,
    status: pagamento.status, // approved | pending | in_process | rejected | cancelled...
    produtos: ids.map(id => ({ id, nome: PRODUTOS[id].nome })),
    downloads: [],
  };
  if (conferencia.aprovado) {
    resposta.downloads = ids.map(id => ({
      id, nome: PRODUTOS[id].nome, arquivo: PRODUTOS[id].download,
      url: `/api/download?token=${encodeURIComponent(tokenDownload(paymentId, id))}`,
    }));
  }
  return json(res, 200, resposta);
}
