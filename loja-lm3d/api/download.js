// Entrega o arquivo marcado com a identificação do comprador.
// Exige token válido E pagamento aprovado reconferido na API na hora.
import crypto from 'node:crypto';
import {
  PRODUTOS, mpToken, lerTokenDownload, buscarPagamento, conferirPagamento,
  identificacaoComprador, lerArquivoFonte, marcar3mf, json,
} from './_lib.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (!mpToken()) return json(res, 503, { erro: 'pagamento automático ainda não configurado' });
  const dados = lerTokenDownload(req.query?.token);
  if (!dados) return json(res, 403, { erro: 'link de download inválido' });
  if (dados.expirado) {
    return json(res, 410, { erro: 'link expirado — volta na página do pedido pra gerar outro, ou chama no WhatsApp' });
  }
  const produto = PRODUTOS[dados.prod];

  const pagamento = await buscarPagamento(dados.p);
  const conferencia = conferirPagamento(pagamento);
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
  const codigo = `LM3D-${produto.codigo}-${data.replace(/-/g, '')}-${sufixo}`;

  let marcado;
  try {
    marcado = marcar3mf(fonte, {
      comprador: nome, email, produtoNome: produto.nome, codigo, data,
    });
  } catch (e) {
    console.error('marcar 3mf falhou:', e?.message);
    return json(res, 500, { erro: 'falha ao preparar o arquivo — chama no WhatsApp' });
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${produto.download}"`);
  res.setHeader('Content-Length', marcado.length);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(marcado);
}
