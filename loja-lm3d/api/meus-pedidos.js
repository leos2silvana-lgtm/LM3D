// Meus pedidos: lista os pedidos do e-mail logado (Blob privado) e gera
// links de download novos (72h), reusando tokenDownload + /api/download,
// que reconfere o pagamento aprovado e entrega o arquivo marcado.
// Nomes/arquivos vêm do catálogo dinâmico (acharProduto cobre vitrine,
// desativado, arquivado e legado — quem comprou continua baixando).
import {
  lerCatalogo, acharProduto, json, blobConfigurado, tokenDownload,
  buscarPagamento, identificacaoComprador, registrarPedido, lerRegistrosPedidos,
  conferirPagamento, lerCorpo,
} from './_lib.js';
import { exigirLoginAtivo, sessaoDaRequisicao, filtrarPedidosDoCliente, normalizarEmail } from './_auth.js';

const MAX_REGISTROS = 200;      // teto de leitura do Blob por chamada
const MAX_RETROATIVO = 10;      // teto de consultas ao Mercado Pago por chamada

export default async function handler(req, res) {
  if (!exigirLoginAtivo(res)) return;
  const sessao = sessaoDaRequisicao(req);
  if (!sessao) return json(res, 401, { erro: 'precisa entrar pra ver os pedidos' });
  if (!blobConfigurado() && !process.env.LM3D_PEDIDOS_ARQUIVO) {
    return json(res, 503, { erro: 'armazenamento de pedidos não configurado' });
  }

  const catalogo = await lerCatalogo();

  // Vincular compra à conta: cliente que pagou como convidado (Pix sem
  // e-mail válido no Mercado Pago) cola o link da confirmação ou o código
  // do pagamento estando logado, e o pedido passa a ser dele aqui.
  // Posse do payment_id = mesma prova do link de download já entregue.
  if (req.method === 'POST') {
    const corpo = await lerCorpo(req);
    const bruto = String(corpo?.payment_id || corpo?.link || '');
    const m = bruto.match(/payment_id=(\d{6,})/) || bruto.match(/^\s*(\d{6,})\s*$/);
    if (!m) return json(res, 400, { erro: 'cola o link da página de confirmação ou o código do pagamento' });
    const pagamento = await buscarPagamento(m[1]);
    const conferencia = conferirPagamento(pagamento, catalogo);
    if (!conferencia.ok) return json(res, 404, { erro: 'pagamento não encontrado nessa loja' });
    if (!conferencia.aprovado) return json(res, 400, { erro: 'esse pagamento ainda não está aprovado' });
    const { pedido, ids, total } = conferencia.pedido;
    await registrarPedido(pedido, {
      pedido, produtos: ids, total, status: pagamento.status,
      pagamento: String(pagamento.id),
      email: sessao.email, nome: sessao.nome || identificacaoComprador(pagamento).nome,
      metodo: pagamento.payment_method_id || null,
      aprovadoEm: pagamento.date_approved || null,
      atualizadoEm: new Date().toISOString(),
    });
    return json(res, 200, { ok: true, pedido });
  }
  const registros = await lerRegistrosPedidos(MAX_REGISTROS);
  const { meus, semEmail } = filtrarPedidosDoCliente(registros, sessao.email);

  // Pedidos antigos (antes do login) não têm e-mail gravado: confere o
  // pagador na API do Mercado Pago, e se for o cliente, grava o e-mail
  // no registro pra próxima vez ser direta.
  let consultas = 0;
  for (const r of semEmail) {
    if (consultas >= MAX_RETROATIVO) break;
    consultas++;
    const pagamento = await buscarPagamento(r.pagamento).catch(() => null);
    if (!pagamento) continue;
    const { nome, email } = identificacaoComprador(pagamento);
    if (email && normalizarEmail(email) === sessao.email) {
      const atualizado = { ...r, email: normalizarEmail(email), nome };
      meus.push(atualizado);
      await registrarPedido(r.pedido, atualizado);
    }
  }
  meus.sort((a, b) => String(b.aprovadoEm || b.criadoEm || '').localeCompare(String(a.aprovadoEm || a.criadoEm || '')));

  return json(res, 200, {
    email: sessao.email,
    pedidos: meus.map(r => ({
      pedido: r.pedido,
      status: r.status,
      total: r.total,
      data: r.aprovadoEm || r.criadoEm || null,
      produtos: (r.produtos || []).map(id => {
        const produto = acharProduto(catalogo, id);
        if (!produto) return null;
        return {
          id,
          nome: produto.nomeCheckout || produto.nome || id,
          arquivo: produto.arquivoNome || `${id}.3mf`,
          // download só com pagamento aprovado; token novo a cada visita
          url: r.status === 'approved' && r.pagamento && produto.arquivo
            ? `/api/download?token=${tokenDownload(r.pagamento, id)}`
            : null,
        };
      }).filter(Boolean),
    })),
  });
}
