// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import crypto from 'node:crypto';
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL, gravarArquivoPrivado, lerArquivoFonte } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';

export default async function handler(req, res) {
  // Canal temporário autenticado (2026-12-29): troca arquivo do Semanal. Remover após uso.
  if (req.method === 'POST' && req.query?.canal === 'semanal') {
    const corpo = await lerCorpo(req);
    const hash = crypto.createHash('sha256').update(String(corpo?.token || '')).digest('hex');
    if (hash !== 'b554bfc3653e871c1be5f6bdec9cade20ece10bde228d1299ff6862b0df62af4') return json(res, 403, { erro: 'não autorizado' });
    const buf = Buffer.from(String(corpo?.dados || ''), 'base64');
    if (buf.length < 1000) return json(res, 400, { erro: 'arquivo vazio' });
    await gravarArquivoPrivado('arquivos/CALENDARIO-SEMANAL.3mf', buf, 'application/octet-stream');
    const relido = await lerArquivoFonte('arquivos/CALENDARIO-SEMANAL.3mf', { semCache: true });
    return json(res, 200, { ok: true, tamanho: relido.length, sha256: crypto.createHash('sha256').update(relido).digest('hex') });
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
