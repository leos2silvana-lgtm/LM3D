// Consulta o pagamento na API do Mercado Pago e, só se aprovado,
// devolve os links de download (expiráveis) dos produtos do pedido.
import {
  lerCatalogo, acharProduto, mpToken, buscarPagamento, conferirPagamento,
  tokenDownload, registrarPedido, lerRegistroPedido, identificacaoComprador, json,
  registrarArquivosEntregues,
} from './_lib.js';
import { removerPendente } from './_recuperacao.js';
import { emailValido, normalizarEmail } from './_auth.js';
import { enviarEmailDownload } from './_email.js';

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
    // E-mail do carrinho/conta manda (ver webhook); payer.email é reserva.
    const registro = await lerRegistroPedido(pedido).catch(() => null);
    const emailPedido = emailValido(registro?.email)
      ? normalizarEmail(registro.email)
      : identificacaoComprador(pagamento).email.toLowerCase();
    await registrarPedido(pedido, {
      pedido, produtos: ids, total,
      status: pagamento.status,
      pagamento: String(pagamento.id),
      email: emailPedido,
      nome: identificacaoComprador(pagamento).nome,
      metodo: pagamento.payment_method_id || null,
      aprovadoEm: pagamento.date_approved || null,
      atualizadoEm: new Date().toISOString(),
    });
    await removerPendente(pedido);
    if (registro?.status !== 'approved') {
      await registrarArquivosEntregues(pedido, ids.length);
    }
    // Rede de segurança do e-mail automático: se o webhook não disparou
    // (ou falhou), a conferência aqui envia — uma vez só, atrás de flag.
    const envio = await enviarEmailDownload({
      pedido, ids, total, pagamento, catalogo, destino: emailPedido,
    });
    resposta.emailDownload = envio.enviado || envio.motivo === 'ja_enviado'
      ? 'enviado' : (envio.motivo === 'email_inativo' ? 'inativo' : 'pendente');
    resposta.downloads = ids.map(id => ({
      id, nome: nomeDe(id),
      arquivo: acharProduto(catalogo, id)?.arquivoNome || `${id}.3mf`,
      url: `/api/download?token=${encodeURIComponent(tokenDownload(paymentId, id))}`,
    }));
  }
  return json(res, 200, resposta);
}
