// Canal temporário autenticado (2026-12-28): avisa o comprador do
// Calendário Perpétuo sobre a atualização v2 gratuita. Removido após o envio.
import crypto from 'node:crypto';
import { SITE_URL, lerRegistrosPedidos, registrarPedido, tokenDownload, json } from './_lib.js';
import { emailValido, normalizarEmail } from './_auth.js';
import { emailDownloadAtivo } from './_email.js';

const HASH_ESPERADO = '15b11fd96d05efaf0d5841883a1b1068b186c11bcb3cd52c4b065e41ae73695e';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  const segredo = String(req.headers['x-aviso-v2'] || '');
  const hash = crypto.createHash('sha256').update(segredo).digest('hex');
  const a = Buffer.from(hash), b = Buffer.from(HASH_ESPERADO);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return json(res, 401, { erro: 'não autorizado' });
  }
  if (!emailDownloadAtivo()) return json(res, 200, { enviado: false, motivo: 'email_inativo' });

  const registros = await lerRegistrosPedidos(200);
  const candidatos = registros
    .filter(r => Array.isArray(r.produtos) && r.produtos.includes('calendario-perpetuo'))
    .filter(r => r.status === 'approved' && Math.abs(Number(r.total) - 19.90) < 0.01)
    .filter(r => emailValido(normalizarEmail(r.email)) && r.pagamento)
    .sort((x, y) => String(y.aprovadoEm || y.atualizadoEm || '').localeCompare(String(x.aprovadoEm || x.atualizadoEm || '')));
  const registro = candidatos[0];
  if (!registro) return json(res, 200, { enviado: false, motivo: 'pedido_nao_encontrado' });
  if (registro.emailAtualizacaoV2Em) {
    return json(res, 200, { enviado: false, motivo: 'ja_enviado' });
  }

  const para = normalizarEmail(registro.email);
  const urlDownload = `${SITE_URL}/api/download?token=${tokenDownload(registro.pagamento, 'calendario-perpetuo')}`;
  const paginaPedido = `${SITE_URL}/obrigado.html?payment_id=${encodeURIComponent(registro.pagamento)}`;
  const assunto = 'Atualização gratuita v2 💚 Calendário Perpétuo — Loja LM3D';
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#050807;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#ffffff">
<div style="max-width:560px;margin:0 auto;background:#0b120d;border:1px solid #1e3a26;border-radius:18px;padding:28px 24px">
<p style="margin:0 0 6px;font-size:22px;font-weight:900">Loja <span style="color:#2bff62">LM3D</span> 💚</p>
<h1 style="margin:0 0 12px;font-size:24px">Saiu a atualização v2! 🎉</h1>
<p style="margin:0 0 12px;line-height:1.55">O <b>Calendário Perpétuo</b> que você comprou ganhou uma atualização <b>gratuita</b>: agora com <b>porta-objetos + porta-celular</b> (com passagem pro cabo), tudo multipart.</p>
<p style="margin:0 0 12px;line-height:1.55">É só baixar de novo — o arquivo já é a versão nova, marcada com a sua identificação:</p>
<a href="${urlDownload}" style="display:block;text-align:center;background:linear-gradient(135deg,#8dffab,#2bff62 55%,#12b356);color:#04140a;font-weight:900;font-size:16px;text-decoration:none;border-radius:12px;padding:14px;margin:10px 0">⬇️ Baixar a v2 do Calendário Perpétuo</a>
<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">O botão acima vale por <b style="color:#ffffff">72 horas</b>. Se expirar, volta na
<a href="${paginaPedido}" style="color:#2bff62">página do seu pedido</a> pra gerar um link novo,
ou entra em <a href="${SITE_URL}/meus-pedidos.html" style="color:#2bff62">Meus pedidos</a> com este mesmo e-mail — lá o download também já entrega a v2.</p>
<p style="margin:14px 0 0;line-height:1.55;color:#b7c9bb">Qualquer problema, chama no
<a href="https://wa.me/5535998257941" style="color:#2bff62">WhatsApp</a> que a gente resolve na hora.
Quando imprimir, manda foto da peça pra gente repostar! 🖨️</p>
<p style="margin:18px 0 0;color:#8fa694;font-size:14px">LM3D — @leomaker3d • ${SITE_URL.replace('https://', '')}</p>
</div></body></html>`;
  const texto = [
    'Loja LM3D 💚 — Saiu a atualização v2! 🎉',
    '',
    'O Calendário Perpétuo que você comprou ganhou uma atualização gratuita:',
    'agora com porta-objetos + porta-celular (com passagem pro cabo), tudo multipart.',
    '',
    'É só baixar de novo — o arquivo já é a versão nova, marcada com a sua identificação:',
    urlDownload,
    '',
    'O link acima vale por 72 horas. Se expirar, volta na página do seu pedido',
    `pra gerar um link novo: ${paginaPedido}`,
    `Ou entra em Meus pedidos com este mesmo e-mail: ${SITE_URL}/meus-pedidos.html`,
    'Lá o download também já entrega a v2.',
    '',
    'Qualquer problema, chama no WhatsApp: https://wa.me/5535998257941',
    'Quando imprimir, manda foto da peça pra gente repostar! 🖨️',
    '',
    'LM3D — @leomaker3d',
  ].join('\n');

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `lm3d-atualizacao-v2-${registro.pedido}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [para],
      ...(process.env.EMAIL_REPLY_TO && emailValido(process.env.EMAIL_REPLY_TO)
        ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      subject: assunto, html, text: texto,
    }),
  });
  const corpo = await resp.json().catch(() => null);
  if (!resp.ok) {
    console.error('e-mail atualização v2 falhou:', resp.status);
    return json(res, 200, { enviado: false, motivo: 'falha_provedor', status: resp.status });
  }
  await registrarPedido(registro.pedido, {
    pedido: registro.pedido,
    emailAtualizacaoV2Em: new Date().toISOString(),
    emailAtualizacaoV2ProvedorId: corpo?.id || null,
  });
  return json(res, 200, { enviado: true, provedor: 'resend' });
}
