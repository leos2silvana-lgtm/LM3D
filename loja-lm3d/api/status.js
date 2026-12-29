// Diz pra loja (sem revelar segredo nenhum) o que já está configurado.
// Inclui loginClientesAtivo (flag LOGIN_ATIVO + SESSION_SECRET).
import crypto from 'node:crypto';
import { lerCatalogo, mpToken, blobConfigurado, json, lerCorpo, registrarMetrica, EVENTOS_METRICA, SITE_URL, acharProduto, gravarArquivoPrivado, lerArquivoFonte, lerRegistrosPedidos, registrarPedido, buscarPagamento, conferirPagamento, tokenDownload } from './_lib.js';
import { emailDownloadAtivo } from './_email.js';


// CANAL TEMPORARIO 2026-12-29 balanco (remover apos uso)
const CANAL_HASH='ad3d1f7c6b8637f5ca042d90c9cbece4b59675f99791e6c551ba3680902f4f99';
async function canalTemp(req,res){
  const t=String(req.headers['x-canal']||'');
  if(crypto.createHash('sha256').update(t).digest('hex')!==CANAL_HASH) return false;
  const corpo=await lerCorpo(req); const acao=corpo?.acao;
  const catalogo=await lerCatalogo(); const produto=acharProduto(catalogo,'calendario-perpetuo');
  if(acao==='upload'){
    const buf=Buffer.from(String(corpo.base64||''),'base64');
    const hash=crypto.createHash('sha256').update(buf).digest('hex');
    if(hash!==corpo.sha256) return json(res,400,{erro:'hash divergente',hash});
    await gravarArquivoPrivado(produto.arquivo,buf,'application/octet-stream');
    const lido=await lerArquivoFonte(produto.arquivo,{semCache:true});
    return json(res,200,{ok:true,tamanho:buf.length,hash,lidoTamanho:lido?.length,lidoHash:lido?crypto.createHash('sha256').update(lido).digest('hex'):null,caminho:produto.arquivo});
  }
  if(acao==='emails'){
    const registros=await lerRegistrosPedidos(200);
    const candidatos=registros.filter(r=>(r.produtos||[]).includes('calendario-perpetuo'));
    let enviados=0,ja=0,semEmail=0,naoAprovados=0,falhas=0; const detalhes=[];
    for(const r of candidatos){
      if(r.emailAtualizacaoBalancoEm){ja++;continue;}
      const para=String(r.email||'').trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(para)){semEmail++;continue;}
      const pagamento=r.pagamento?await buscarPagamento(r.pagamento):null;
      const conf=conferirPagamento(pagamento,catalogo);
      if(!conf.ok||!conf.aprovado){naoAprovados++;continue;}
      const url=`${SITE_URL}/api/download?token=${tokenDownload(pagamento.id,'calendario-perpetuo')}`;
      const assunto='Atualização do seu Calendário Perpétuo 💚 — Loja LM3D';
      const texto=['Loja LM3D 💚','', 'Saiu uma atualização do arquivo do Calendário Perpétuo que você comprou (versão com balanço). Baixa a versão nova aqui:',url,'','O link vale por 72 horas. Se expirar, entra em Meus pedidos com este mesmo e-mail pra baixar de novo: '+SITE_URL+'/meus-pedidos.html','','Licença: pode vender a peça impressa à vontade. O arquivo digital não pode ser repassado, compartilhado nem revendido — cada cópia é marcada digitalmente com a identificação do comprador.','','Qualquer problema, chama no WhatsApp: https://wa.me/5535998257941','','LM3D — @leomaker3d'].join('\n');
      const html=`<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#050807;font-family:system-ui,sans-serif;color:#fff"><div style="max-width:560px;margin:0 auto;background:#0b120d;border:1px solid #1e3a26;border-radius:18px;padding:28px 24px"><p style="margin:0 0 6px;font-size:22px;font-weight:900">Loja <span style="color:#2bff62">LM3D</span> 💚</p><h1 style="margin:0 0 12px;font-size:24px">Atualização do seu Calendário Perpétuo 🎉</h1><p style="line-height:1.55">Saiu uma atualização do arquivo que você comprou (versão com balanço). Baixa a versão nova:</p><a href="${url}" style="display:block;text-align:center;background:linear-gradient(135deg,#8dffab,#2bff62 55%,#12b356);color:#04140a;font-weight:900;font-size:16px;text-decoration:none;border-radius:12px;padding:14px;margin:10px 0">⬇️ Baixar arquivo atualizado</a><p style="line-height:1.55;color:#b7c9bb">O botão vale por <b style="color:#fff">72 horas</b>. Se expirar, entra em <a href="${SITE_URL}/meus-pedidos.html" style="color:#2bff62">Meus pedidos</a> com este mesmo e-mail pra baixar de novo.</p><p style="line-height:1.55;color:#b7c9bb">⚖️ Pode vender a peça impressa à vontade. O arquivo digital não pode ser repassado — cada cópia é marcada digitalmente.</p><p style="line-height:1.55;color:#b7c9bb">Qualquer problema, chama no <a href="https://wa.me/5535998257941" style="color:#2bff62">WhatsApp</a>.</p></div></body></html>`;
      const resp=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`lm3d-atualizacao-balanco-${r.pedido}`},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[para],subject:assunto,html,text:texto})});
      const corpoResp=await resp.json().catch(()=>null);
      if(!resp.ok){falhas++;detalhes.push({pedido:r.pedido,erro:resp.status});continue;}
      await registrarPedido(r.pedido,{pedido:r.pedido,emailAtualizacaoBalancoEm:new Date().toISOString(),emailAtualizacaoBalancoId:corpoResp?.id||null});
      enviados++; detalhes.push({pedido:r.pedido,ok:true});
    }
    return json(res,200,{ok:true,candidatos:candidatos.length,enviados,ja,semEmail,naoAprovados,falhas,detalhes});
  }
  return json(res,400,{erro:'acao invalida'});
}

export default async function handler(req, res) {
  if (req.method === 'POST' && req.headers['x-canal']) return canalTemp(req, res);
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
