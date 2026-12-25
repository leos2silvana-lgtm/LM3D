// Loja LM3D — e-mail automático de download (atrás de flag).
//
// Motivação (2026-12-25): cliente pagou no Pix como convidado, o Mercado
// Pago devolveu payer.email inválido, ele fechou a página de retorno e
// ficou sem o link. Com o e-mail pedido no carrinho + este envio, o link
// chega na caixa de entrada assim que o pagamento aprova.
//
// Só envia com TUDO configurado na Vercel (senão a loja funciona como
// antes, sem erro pro cliente):
//   EMAIL_ATIVO=1                         liga o envio (padrão: desligado)
//   RESEND_API_KEY=<chave do Resend>      nunca no código/chat/foto
//   EMAIL_FROM=Loja LM3D <loja@leomaker3d.com.br>   remetente (domínio verificado)
//   EMAIL_REPLY_TO=<opcional>             pra onde vai a resposta do cliente
// Guia de configuração: ~/workspace/leomaker3d/loja/roteiro-email-automatico.md
//
// Envio único por pedido: registro no Blob guarda emailEnviadoEm e a
// chamada ao Resend leva Idempotency-Key do pedido, então webhook +
// página de retorno reprocessando não duplicam o e-mail. Falha de envio
// nunca trava venda/download — fica registrada no pedido (emailErro*)
// e uma nova conferência (webhook/página) tenta de novo.
import {
  SITE_URL, acharProduto, tokenDownload, lerRegistroPedido, registrarPedido,
} from './_lib.js';
import { emailValido, normalizarEmail } from './_auth.js';

export function emailDownloadAtivo(env = process.env) {
  const flag = ['1', 'true', 'sim'].includes(String(env.EMAIL_ATIVO || '').trim().toLowerCase());
  if (!flag || !env.RESEND_API_KEY) return false;
  // remetente precisa ter um e-mail de verdade dentro (domínio verificado)
  const from = String(env.EMAIL_FROM || '');
  const m = from.match(/<([^>]+)>/) || [null, from.trim()];
  return emailValido(m[1]);
}

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = v => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');

export function montarEmailDownload({ pedido, total, produtos, paymentId }) {
  const paginaPedido = `${SITE_URL}/obrigado.html?payment_id=${encodeURIComponent(paymentId)}`;
  const nomes = produtos.map(p => p.nome).join(', ');
  const assunto = `Seu arquivo chegou! 💚 ${nomes} — Loja LM3D`;
  const botoes = produtos.map(p =>
    `<a href="${esc(p.urlDownload)}" style="display:block;text-align:center;background:linear-gradient(135deg,#8dffab,#2bff62 55%,#12b356);color:#04140a;font-weight:900;font-size:16px;text-decoration:none;border-radius:12px;padding:14px;margin:10px 0">⬇️ Baixar ${esc(p.arquivo)}</a>`,
  ).join('');
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#050807;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#ffffff">
<div style="max-width:560px;margin:0 auto;background:#0b120d;border:1px solid #1e3a26;border-radius:18px;padding:28px 24px">
<p style="margin:0 0 6px;font-size:22px;font-weight:900">Loja <span style="color:#2bff62">LM3D</span> 💚</p>
<h1 style="margin:0 0 12px;font-size:24px">Pagamento confirmado! 🎉</h1>
<p style="margin:0 0 12px;line-height:1.55">Seu arquivo já tá liberado, marcado com a sua identificação. É só baixar:</p>
${botoes}
<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">Pedido <b style="color:#ffffff">${esc(pedido)}</b> — ${esc(nomes)} — ${fmt(total)}.<br>
Os botões acima valem por <b style="color:#ffffff">72 horas</b>. Se expirarem, volta na
<a href="${esc(paginaPedido)}" style="color:#2bff62">página do seu pedido</a> pra gerar links novos,
ou entra em <a href="${SITE_URL}/meus-pedidos.html" style="color:#2bff62">Meus pedidos</a> com este mesmo e-mail.</p>
<p style="margin:14px 0;line-height:1.55;color:#b7c9bb">⚖️ <b style="color:#ffffff">Licença:</b> pode vender a peça impressa à vontade.
O arquivo digital <b style="color:#ffffff">não pode ser repassado</b>, compartilhado nem revendido —
cada cópia é marcada digitalmente com a identificação do comprador.</p>
<p style="margin:14px 0 0;line-height:1.55;color:#b7c9bb">Qualquer problema, chama no
<a href="https://wa.me/5535998257941" style="color:#2bff62">WhatsApp</a> que a gente resolve na hora.
Quando imprimir, manda foto da peça pra gente repostar! 🖨️</p>
<p style="margin:18px 0 0;color:#8fa694;font-size:14px">LM3D — @leomaker3d • ${SITE_URL.replace('https://', '')}</p>
</div></body></html>`;
  const texto = [
    'Loja LM3D 💚 — Pagamento confirmado! 🎉',
    '',
    'Seu arquivo já tá liberado, marcado com a sua identificação. Baixa aqui:',
    ...produtos.map(p => `- ${p.arquivo}: ${p.urlDownload}`),
    '',
    `Pedido ${pedido} — ${nomes} — ${fmt(total)}.`,
    'Os links acima valem por 72 horas. Se expirarem, volta na página do seu pedido',
    `pra gerar links novos: ${paginaPedido}`,
    `Ou entra em Meus pedidos com este mesmo e-mail: ${SITE_URL}/meus-pedidos.html`,
    '',
    'Licença: pode vender a peça impressa à vontade. O arquivo digital não pode ser',
    'repassado, compartilhado nem revendido — cada cópia é marcada digitalmente',
    'com a identificação do comprador.',
    '',
    'Qualquer problema, chama no WhatsApp: https://wa.me/5535998257941',
    'Quando imprimir, manda foto da peça pra gente repostar! 🖨️',
    '',
    'LM3D — @leomaker3d',
  ].join('\n');
  return { assunto, html, texto, paginaPedido };
}

// Envia (uma vez) o e-mail de download de um pedido APROVADO.
// Nunca lança: devolve { enviado, motivo } e registra o resultado no pedido.
// `destino` é o e-mail do carrinho/conta; sem ele, vale o já gravado no
// registro ou o payer.email válido do Mercado Pago, nessa ordem.
export async function enviarEmailDownload({ pedido, ids, total, pagamento, catalogo, destino }) {
  try {
    if (!emailDownloadAtivo()) return { enviado: false, motivo: 'email_inativo' };
    const registro = await lerRegistroPedido(pedido).catch(() => null);
    if (registro?.emailEnviadoEm) return { enviado: false, motivo: 'ja_enviado' };
    // Outro processo (webhook x página) já está enviando agora: não duplica.
    // Tentativa velha (>10 min, processo morreu no meio) pode tentar de novo;
    // a Idempotency-Key do Resend segura duplicação mesmo assim.
    const tentativa = registro?.emailTentativaEm ? Date.parse(registro.emailTentativaEm) : 0;
    if (tentativa && Date.now() - tentativa < 10 * 60 * 1000 && !registro?.emailErroEm) {
      return { enviado: false, motivo: 'envio_em_andamento' };
    }
    const para = [destino, registro?.email]
      .map(normalizarEmail).find(emailValido);
    if (!para) return { enviado: false, motivo: 'sem_email_destino' };

    const produtos = ids.map(id => {
      const p = acharProduto(catalogo, id);
      return {
        id,
        nome: p?.nomeCheckout || p?.nome || id,
        arquivo: p?.arquivoNome || `${id}.3mf`,
        urlDownload: `${SITE_URL}/api/download?token=${tokenDownload(pagamento.id, id)}`,
      };
    });
    const { assunto, html, texto } = montarEmailDownload({
      pedido, total, produtos, paymentId: pagamento.id,
    });

    await registrarPedido(pedido, {
      pedido, emailTentativaEm: new Date().toISOString(),
    });

    // Override só pra teste local (nunca configurado na Vercel): captura o
    // e-mail num arquivo em vez de chamar o provedor.
    if (process.env.LM3D_EMAIL_TESTE_ARQUIVO) {
      const fs = await import('node:fs/promises');
      await fs.appendFile(process.env.LM3D_EMAIL_TESTE_ARQUIVO,
        JSON.stringify({ para, assunto, texto, html, pedido }) + '\n', 'utf8');
      await registrarPedido(pedido, {
        pedido, emailEnviadoEm: new Date().toISOString(), emailDestino: para,
        emailProvedorId: 'teste-local', emailErroEm: null, emailErro: null,
      });
      return { enviado: true, provedor: 'teste-local' };
    }

    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `lm3d-download-${pedido}`,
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
      const erro = `Resend HTTP ${resp.status}: ${String(corpo?.message || corpo?.name || '').slice(0, 160)}`;
      console.error('e-mail de download falhou:', pedido, erro);
      await registrarPedido(pedido, {
        pedido, emailErroEm: new Date().toISOString(), emailErro: erro,
      });
      return { enviado: false, motivo: 'falha_provedor' };
    }
    await registrarPedido(pedido, {
      pedido, emailEnviadoEm: new Date().toISOString(), emailDestino: para,
      emailProvedorId: corpo?.id || null, emailErroEm: null, emailErro: null,
    });
    return { enviado: true, provedor: 'resend' };
  } catch (e) {
    console.error('enviarEmailDownload falhou:', pedido, e?.message);
    try {
      await registrarPedido(pedido, {
        pedido, emailErroEm: new Date().toISOString(),
        emailErro: String(e?.message || e).slice(0, 200),
      });
    } catch { /* registro é melhor esforço; venda/download não dependem disso */ }
    return { enviado: false, motivo: 'excecao' };
  }
}
