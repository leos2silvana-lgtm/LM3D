// Entrega o arquivo marcado com a identificação do comprador.
// Exige token válido E pagamento aprovado reconferido na API na hora.
import crypto from 'node:crypto';
import {
  lerCatalogo, acharProduto, mpToken, lerTokenDownload, buscarPagamento,
  conferirPagamento, identificacaoComprador, lerArquivoFonte, marcar3mf,
  zipComLicenca, json,
} from './_lib.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (!mpToken()) return json(res, 503, { erro: 'pagamento automático ainda não configurado' });
  const dados = lerTokenDownload(req.query?.token);
  if (!dados) return json(res, 403, { erro: 'link de download inválido' });
  if (dados.expirado) {
    return json(res, 410, { erro: 'link expirado — volta na página do pedido pra gerar outro, ou chama no WhatsApp' });
  }

  const catalogo = await lerCatalogo();
  const produto = acharProduto(catalogo, dados.prod);
  if (!produto || !produto.arquivo) {
    return json(res, 404, { erro: 'produto não encontrado — chama no WhatsApp' });
  }

  const pagamento = await buscarPagamento(dados.p);
  const conferencia = conferirPagamento(pagamento, catalogo);
  if (!conferencia.ok || !conferencia.aprovado || !conferencia.pedido.ids.includes(dados.prod)) {
    return json(res, 403, { erro: 'pagamento não confirmado para este arquivo' });
  }

  let fonte;
  try {
    fonte = await lerArquivoFonte(produto.arquivo);
  } catch (e) {
    console.error('ler arquivo fonte falhou:', e?.message);
  }
  if (!fonte) {
    return json(res, 503, { erro: 'arquivo ainda não está no servidor — chama a gente no WhatsApp que enviamos na hora' });
  }

  const { nome, email } = identificacaoComprador(pagamento);
  const data = (pagamento.date_approved || new Date().toISOString()).slice(0, 10);
  const sufixo = crypto.createHash('sha256')
    .update(`${dados.p}:${dados.prod}`).digest('hex').slice(0, 8).toUpperCase();
  const codigoProduto = produto.id.replace(/[^a-z0-9]/gi, '').toUpperCase() || 'STL';
  const codigo = `LM3D-${codigoProduto}-${data.replace(/-/g, '')}-${sufixo}`;
  const nomeProduto = produto.nomeCheckout || produto.nome;
  const nomeArquivo = produto.arquivoNome || produto.arquivo.split('/').pop();

  let entrega, nomeEntrega;
  try {
    const ehZip = fonte.length > 4 && fonte.readUInt32LE(0) === 0x04034b50;
    if (ehZip) {
      // 3MF (zip): marca dentro do arquivo, como sempre
      entrega = marcar3mf(fonte, { comprador: nome, email, produtoNome: nomeProduto, codigo, data });
      nomeEntrega = nomeArquivo;
    } else {
      // STL solto: vai num ZIP com a licença identificada junto
      entrega = zipComLicenca(nomeArquivo, fonte, { comprador: nome, email, produtoNome: nomeProduto, codigo, data });
      nomeEntrega = nomeArquivo.replace(/\.[^.]+$/, '') + '.zip';
    }
  } catch (e) {
    console.error('preparar entrega falhou:', e?.message);
    return json(res, 500, { erro: 'falha ao preparar o arquivo — chama no WhatsApp' });
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${nomeEntrega}"`);
  res.setHeader('Content-Length', entrega.length);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(entrega);
}
