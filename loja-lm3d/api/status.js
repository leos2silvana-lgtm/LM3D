// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';
import { processarRecuperacoes } from './_recuperacao.js';

export default async function handler(req, res) {
  // Cron diário da Vercel (vercel.json): rodada de recuperação de
  // pedidos não pagos. Com CRON_SECRET configurado, exige o Bearer que
  // a Vercel manda; sem ele, aceita só o user-agent do cron da Vercel
  // (o disparo é idempotente e só envia pra pendente legítimo).
  if (req.method === 'GET' && req.query?.cron === 'recuperacao') {
    const segredo = process.env.CRON_SECRET || '';
    const autorizado = segredo
      ? req.headers.authorization === `Bearer ${segredo}`
      : String(req.headers['user-agent'] || '').includes('vercel-cron');
    if (!autorizado) return json(res, 401, { erro: 'não autorizado' });
    const catalogo = await lerCatalogo();
    const resumo = await processarRecuperacoes(catalogo, { forcar: true })
      .catch(e => ({ erro: String(e?.message || e).slice(0, 160) }));
    return json(res, 200, { ok: true, recuperacao: resumo });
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
    try { await registrarMetrica(evento, String(corpo?.produto || ''), corpo?.origem || null); } catch (e) { console.error('métrica falhou:', e?.message); }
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
