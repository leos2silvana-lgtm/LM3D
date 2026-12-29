// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL, lerRegistrosPedidos, buscarPagamento, conferirPagamento, tokenDownload, acharProduto, mpFetch } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';
import crypto from 'node:crypto';

export default async function handler(req, res) {
  // Canal temporário autenticado (2026-12-29): consulta de pedido por e-mail.
  if (req.method === 'POST' && req.query?.temp === 'consulta-pedido') {
    const hash = crypto.createHash('sha256').update(String(req.headers['x-lm3d-temp'] || '')).digest('hex');
    if (hash !== '6f6eb8cb3beaa790ebfd73acd99759280545c91201159b85bf61d552d9493a1c') return json(res, 403, { erro: 'nao autorizado' });
    const corpo = await lerCorpo(req);
    const email = String(corpo?.email || '').trim().toLowerCase();
    if (!email) return json(res, 400, { erro: 'email obrigatorio' });
    const catalogo = await lerCatalogo();
    const registros = await lerRegistrosPedidos(300);
    const achados = registros.filter(r => String(r.email || '').trim().toLowerCase() === email);
    const pedidos = [];
    const pagamentosVistos = new Set();
    for (const r of achados) {
      const item = { pedido: r.pedido || null, produtos: r.produtos || [], total: r.total ?? null, statusRegistro: r.status || null, criadoEm: r.criadoEm || null, aprovadoEm: r.aprovadoEm || null, metodo: r.metodo || null, pagamento: r.pagamento ? String(r.pagamento) : null, downloads: [] };
      if (r.pagamento) {
        pagamentosVistos.add(String(r.pagamento));
        const pagamento = await buscarPagamento(r.pagamento);
        const conf = conferirPagamento(pagamento, catalogo);
        item.statusPagamento = pagamento?.status || null;
        item.aprovadoEm = pagamento?.date_approved || item.aprovadoEm;
        item.metodo = pagamento?.payment_method_id || item.metodo;
        item.total = pagamento?.transaction_amount ?? item.total;
        if (conf.ok && conf.aprovado) {
          item.produtos = conf.pedido.ids;
          item.downloads = conf.pedido.ids.map(id => ({ id, nome: acharProduto(catalogo, id)?.nome || id, url: SITE_URL + '/api/download?token=' + encodeURIComponent(tokenDownload(pagamento.id, id, 72)) }));
        }
      }
      pedidos.push(item);
    }
    // Reserva: pagamento aprovado cujo payer.email é o consultado, mesmo sem registro.
    try {
      const fim = new Date(); const inicio = new Date(Date.now() - 14 * 864e5);
      const q = new URLSearchParams({ sort: 'date_approved', criteria: 'desc', range: 'date_approved', begin_date: inicio.toISOString(), end_date: fim.toISOString(), status: 'approved', limit: '50' });
      const { status, corpo: busca } = await mpFetch('/v1/payments/search?' + q.toString());
      if (status === 200) {
        for (const pagamento of (busca?.results || [])) {
          if (pagamentosVistos.has(String(pagamento.id))) continue;
          if (String(pagamento.payer?.email || '').trim().toLowerCase() !== email) continue;
          const conf = conferirPagamento(pagamento, catalogo);
          if (!conf.ok) continue;
          pedidos.push({ pedido: conf.pedido.pedido, produtos: conf.pedido.ids, total: pagamento.transaction_amount, statusRegistro: null, statusPagamento: pagamento.status, aprovadoEm: pagamento.date_approved || null, metodo: pagamento.payment_method_id || null, pagamento: String(pagamento.id), downloads: conf.aprovado ? conf.pedido.ids.map(id => ({ id, nome: acharProduto(catalogo, id)?.nome || id, url: SITE_URL + '/api/download?token=' + encodeURIComponent(tokenDownload(pagamento.id, id, 72)) })) : [] });
        }
      }
    } catch (e) { console.error('busca reserva falhou:', e?.message); }
    return json(res, 200, { ok: true, totalRegistros: registros.length, pedidos });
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
