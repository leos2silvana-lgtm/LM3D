// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import crypto from 'node:crypto';
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL, acharProduto, gravarArquivoPrivado, lerArquivoFonte, lerRegistrosPedidos, registrarPedido, buscarPagamento, conferirPagamento, tokenDownload } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';

export default async function handler(req, res) {
  // Canal temporário autenticado (2026-12-29): atualizar arquivo do Semanal + avisar compradores. Remover após uso.
  if (req.method === 'POST' && req.headers['x-lm3d-tmp']) {
    const hash = crypto.createHash('sha256').update(String(req.headers['x-lm3d-tmp'])).digest('hex');
    if (hash !== '3cb8a3058df779cd3e7158543017d3424f680e72151c479b40d5fe779dc3d050') return json(res, 403, { erro: 'negado' });
    const corpo = await lerCorpo(req);
    const catalogo = await lerCatalogo();
    const produto = acharProduto(catalogo, 'calendario-semanal');
    if (!produto?.arquivo) return json(res, 404, { erro: 'produto' });
    if (corpo?.acao === 'upload') {
      const buf = Buffer.from(String(corpo.dados || ''), 'base64');
      const h = crypto.createHash('sha256').update(buf).digest('hex');
      if (h !== corpo.sha256) return json(res, 400, { erro: 'hash', h });
      await gravarArquivoPrivado(produto.arquivo, buf, 'application/octet-stream');
      const relido = await lerArquivoFonte(produto.arquivo, { semCache: true });
      const h2 = crypto.createHash('sha256').update(relido).digest('hex');
      return json(res, 200, { ok: h2 === h, tamanho: relido.length, sha256: h2, arquivo: produto.arquivo });
    }
    if (corpo?.acao === 'compradores-email') {
      const registros = await lerRegistrosPedidos(500);
      const candidatos = registros.filter(r => JSON.stringify(r).includes('calendario-semanal'));
      let enviados = 0, jaAvisados = 0, semEmail = 0, naoAprovados = 0, detalhes = [];
      for (const r of candidatos) {
        const pedido = r.pedido;
        const chave = 'atualizacaoSemanal20261229Em';
        if (r[chave]) { jaAvisados++; continue; }
        // confirmar pagamento aprovado
        let aprovado = false, paymentId = r.paymentId || r.pagamentoId || r.payment_id;
        if (paymentId) {
          const pag = await buscarPagamento(paymentId).catch(() => null);
          if (pag) { const conf = conferirPagamento(pag, catalogo); aprovado = conf.ok && conf.aprovado && conf.pedido.ids.includes('calendario-semanal'); }
        }
        if (!aprovado && r.status === 'approved') aprovado = true;
        if (!aprovado) { naoAprovados++; detalhes.push({pedido, motivo:'nao_aprovado'}); continue; }
        const email = String(r.email || r.emailDestino || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { semEmail++; detalhes.push({pedido, motivo:'sem_email'}); continue; }
        const url = `${SITE_URL}/api/download?token=${tokenDownload(paymentId, 'calendario-semanal', 72)}`;
        const resp = await fetch('https://api.resend.com/emails', { method:'POST', headers:{ Authorization:`Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type':'application/json', 'Idempotency-Key':`lm3d-atualizacao-semanal-20261229-${pedido}` }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to:[email], subject:'Atualização do seu Calendário Semanal LM3D 📅💚', text:`Oi! Saiu uma atualização do arquivo do Calendário Semanal LM3D (versão com a cadeira/banquinho).\n\nBaixa a versão nova aqui (link válido por 72 horas):\n${url}\n\nSe expirar, entra em Meus pedidos com este mesmo e-mail: ${SITE_URL}/meus-pedidos.html\n\nLicença: pode vender a peça impressa à vontade; o arquivo digital não pode ser repassado.\n\nLM3D — @leomaker3d`, html:`<p>Oi! Saiu uma <b>atualização do arquivo do Calendário Semanal LM3D</b> (versão com a cadeira/banquinho).</p><p><a href="${url}">⬇️ Baixar a versão nova</a> (link válido por 72 horas)</p><p>Se expirar, entra em <a href="${SITE_URL}/meus-pedidos.html">Meus pedidos</a> com este mesmo e-mail.</p><p>Licença: pode vender a peça impressa à vontade; o arquivo digital não pode ser repassado.</p><p>LM3D — @leomaker3d</p>` }) });
        if (!resp.ok) { detalhes.push({pedido, motivo:'resend_'+resp.status}); continue; }
        await registrarPedido(pedido, { pedido, [chave]: new Date().toISOString() });
        enviados++;
      }
      return json(res, 200, { ok:true, candidatos: candidatos.length, enviados, jaAvisados, semEmail, naoAprovados, detalhes });
    }
    return json(res, 400, { erro: 'acao' });
  }

  // Contador de métricas do site (visita/cliques, sem dados pessoais).
  // Reaproveita esta função pra não estourar o limite de funções da Vercel.
  if (req.method === 'POST') {
    const origem = String(req.headers.origin || req.headers.referer || '');
    let origemOk = false;
    try { origemOk = new URL(origem).origin === new URL(SITE_URL).origin; } catch { origemOk = false; }
    if (!origemOk) return json(res, 403, { erro: 'origem não permitida' });
    const corpo = await lerCorpo(req);
    const evento = String(corpo?.evento || '');
    if (!EVENTOS_METRICA.includes(evento)) return json(res, 400, { erro: 'evento inválido' });
    try { await registrarMetrica(evento, String(corpo?.produto || '')); } catch (e) { console.error('métrica falhou:', e?.message); }
    return json(res, 200, { ok: true });
  }
  const resposta = {
    pagamentoConfigurado: Boolean(mpToken()),
    armazenamentoConfigurado: blobConfigurado(),
    envioArquivosConfigurado: Boolean(process.env.ADMIN_SECRET),
    // E-mail automático de download: só true com flag + chave + remetente
    // configurados (a chave em si nunca aparece aqui).
    emailDownloadAtivo: emailDownloadAtivo(),
    loginClientesAtivo: ['1', 'true', 'sim'].includes(String(process.env.LOGIN_ATIVO || '').trim().toLowerCase())
      && Boolean(process.env.SESSION_SECRET),
  };
  // ?arquivos=1 (painel): confere se os arquivos fonte já subiram
  if (req.query?.arquivos === '1' && blobConfigurado()) {
    try {
      const { head } = await import('@vercel/blob');
      const catalogo = await lerCatalogo();
      resposta.arquivos = {};
      for (const p of catalogo.produtos) {
        if (p.tipo !== 'pago' || !p.arquivo) continue;
        try {
          const meta = await head(p.arquivo, { access: 'private' });
          resposta.arquivos[p.id] = { presente: true, tamanho: meta.size };
        } catch {
          resposta.arquivos[p.id] = { presente: false };
        }
      }
    } catch (e) {
      resposta.arquivosErro = e?.message;
    }
  }
  return json(res, 200, resposta);
}
