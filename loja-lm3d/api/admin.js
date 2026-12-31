// Painel administrativo da Loja LM3D (usado pelo /admin.html).
// Login com a senha ADMIN_SECRET -> cookie de sessão assinado (HttpOnly).
// Todas as ações de escrita exigem sessão válida. A senha nunca é
// devolvida nem fica salva no navegador.
import {
  lerCatalogo, salvarCatalogo, produtosOrdenados, blobConfigurado,
  senhaAdminOk, criarSessaoAdmin, sessaoAdminOk, cookieSessaoAdmin,
  gravarArquivoPrivado, lerCorpo, json,
  lerRegistrosPedidos, lerMetricas, diaSaoPaulo, mpToken, mpFetch,
  lerExternalReference, acharProduto, precoVenda, rotuloOrigem,
} from './_lib.js';

const SLUG_OK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ARQUIVO_OK = /^arquivos\/[A-Za-z0-9][A-Za-z0-9._-]*\.(3mf|stl|zip)$/;

function texto(v, max) {
  return String(v ?? '').trim().slice(0, max);
}

// Valida e monta o produto a partir do que veio do painel.
// `existente` = produto atual (edição) ou null (novo).
function montarProduto(entrada, existente) {
  const nome = texto(entrada.nome, 90);
  if (!nome) return { erro: 'dá um nome pro produto' };
  const tipo = entrada.tipo === 'gratis' ? 'gratis' : 'pago';

  let preco = 0;
  if (tipo === 'pago') {
    preco = Math.round(Number(String(entrada.preco).replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(preco) || preco < 1 || preco > 100000) {
      return { erro: 'preço inválido (mínimo R$ 1,00)' };
    }
  }

  // Desconto opcional (só pago): ele informa o preço promocional direto
  // OU a % sobre o preço normal. Campo vazio nos dois = sem promoção.
  // Campo ausente (cliente antigo) preserva o desconto já cadastrado;
  // os botões rápidos do painel mandam o produto inteiro, com os campos.
  let precoPromo = 0;
  let descontoPct = 0;
  if (tipo === 'pago') {
    const temPromo = entrada.precoPromo !== undefined;
    const temPct = entrada.descontoPct !== undefined;
    const brutoPromo = temPromo ? entrada.precoPromo : existente?.precoPromo;
    const brutoPct = temPct ? entrada.descontoPct : existente?.descontoPct;
    const txtPct = String(brutoPct ?? '').trim().replace(',', '.').replace('%', '');
    const txtPromo = String(brutoPromo ?? '').trim().replace(',', '.');
    if (txtPct) {
      descontoPct = Math.round(Number(txtPct) * 100) / 100;
      if (!Number.isFinite(descontoPct) || descontoPct < 1 || descontoPct > 90) {
        return { erro: 'desconto em % precisa ficar entre 1 e 90' };
      }
      precoPromo = Math.round(preco * 100 * (1 - descontoPct / 100)) / 100;
      if (!(precoPromo > 0 && precoPromo < preco)) {
        return { erro: 'com esse desconto o preço promocional não fica válido' };
      }
    } else if (txtPromo) {
      precoPromo = Math.round(Number(txtPromo) * 100) / 100;
      if (!Number.isFinite(precoPromo) || precoPromo <= 0 || precoPromo >= preco) {
        return { erro: 'preço promocional precisa ser maior que zero e menor que o preço normal' };
      }
    }
  }

  // Cupom próprio do produto (opcional, só pago): código + % ou preço
  // final, com liga/desliga. Campo ausente preserva o cadastrado.
  let cupom = null;
  if (tipo === 'pago') {
    const bruto = entrada.cupom !== undefined ? entrada.cupom : existente?.cupom;
    if (bruto && String(bruto.codigo ?? '').trim()) {
      const codigo = String(bruto.codigo).trim().toUpperCase().replace(/\s+/g, '').slice(0, 30);
      if (!/^[A-Z0-9_-]{3,30}$/.test(codigo)) {
        return { erro: 'código do cupom: 3 a 30 letras/números, sem espaço' };
      }
      const tipoCupom = bruto.tipo === 'preco' ? 'preco' : 'pct';
      const valor = Math.round(Number(String(bruto.valor ?? '').replace(',', '.').replace('%', '')) * 100) / 100;
      if (tipoCupom === 'pct' && !(valor >= 1 && valor <= 90)) {
        return { erro: 'cupom em % precisa ficar entre 1 e 90' };
      }
      if (tipoCupom === 'preco' && !(valor > 0 && valor < preco)) {
        return { erro: 'preço do cupom precisa ser maior que zero e menor que o preço normal' };
      }
      cupom = { codigo, tipo: tipoCupom, valor, ativo: bruto.ativo !== false };
    }
  }

  let linkExterno = '';
  if (tipo === 'gratis') {
    linkExterno = texto(entrada.linkExterno, 500);
    if (!/^https:\/\//.test(linkExterno)) {
      return { erro: 'produto grátis precisa do link https (ex.: MakerWorld)' };
    }
  }

  let arquivo = existente?.arquivo || '';
  let arquivoNome = existente?.arquivoNome || '';
  if (entrada.arquivo !== undefined) {
    arquivo = texto(entrada.arquivo, 200);
    if (arquivo && !ARQUIVO_OK.test(arquivo)) return { erro: 'caminho de arquivo inválido' };
    arquivoNome = texto(entrada.arquivoNome, 120)
      || (arquivo ? arquivo.split('/').pop() : '');
  }
  if (tipo === 'gratis') { arquivo = ''; arquivoNome = ''; }

  const foto = texto(entrada.foto ?? existente?.foto, 300);
  if (foto && !(/^\/api\/foto\?/.test(foto) || /^https:\/\//.test(foto))) {
    return { erro: 'foto inválida' };
  }

  return {
    produto: {
      id: existente?.id || texto(entrada.id, 60),
      nome, tipo, preco,
      // desconto: só grava os campos quando há promoção ativa
      ...(precoPromo > 0 ? { precoPromo } : {}),
      ...(descontoPct > 0 ? { descontoPct } : {}),
      ...(cupom ? { cupom } : {}),
      descricao: texto(entrada.descricao, 300),
      foto, fotoAlt: texto(entrada.fotoAlt, 120) || `${nome} impresso em 3D`,
      licenca: texto(entrada.licenca, 600),
      linkExterno, arquivo, arquivoNome,
      nomeCheckout: existente?.nomeCheckout || (tipo === 'pago' ? `${nome} (STL/3MF)` : ''),
      nomeCarrinho: existente?.nomeCarrinho || nome,
      ativo: entrada.ativo !== false,
      carrossel: entrada.carrossel === undefined ? existente?.carrossel !== false : entrada.carrossel === true,
      ordem: existente?.ordem || 0,
    },
  };
}

async function listaParaPainel(catalogo) {
  const produtos = produtosOrdenados(catalogo);
  // confere no Blob se o arquivo de cada produto pago está lá mesmo
  if (blobConfigurado()) {
    try {
      const { head } = await import('@vercel/blob');
      for (const p of produtos) {
        if (p.tipo === 'pago' && p.arquivo) {
          try {
            const meta = await head(p.arquivo, { access: 'private' });
            p.arquivoPresente = true;
            p.arquivoTamanho = meta.size;
          } catch { p.arquivoPresente = false; }
        }
      }
    } catch { /* sem conferência, painel mostra só o cadastro */ }
  }
  return produtos;
}


// ---------- 📊 Balanço: vendas + métricas (só admin) ----------
// Fonte: registros de pedidos no Blob cruzados com os pagamentos
// aprovados do Mercado Pago (external_reference LM3D.*), pra não perder
// venda antiga/sem registro. Receita conta só pagamento aprovado.
const arred = v => Math.round((Number(v) || 0) * 100) / 100;
function diaDe(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : diaSaoPaulo(d);
}
function somarDias(dia, n) {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const ROTULO_METODO = {
  pix: 'Pix', bolbradesco: 'Boleto', boleto: 'Boleto',
  consumer_credits: 'Mercado Crédito',
  account_money: 'Saldo Mercado Pago',
  visa: 'Cartão Visa', master: 'Cartão Mastercard', elo: 'Cartão Elo',
  amex: 'Cartão Amex', hipercard: 'Cartão Hipercard',
  debvisa: 'Cartão de débito Visa', debmaster: 'Cartão de débito Mastercard',
  debelo: 'Cartão de débito Elo',
};
function rotuloMetodo(m) {
  if (!m) return '—';
  return ROTULO_METODO[String(m).toLowerCase()] || String(m);
}
// Status do pedido/pagamento com nome amigável pro painel.
const ROTULO_STATUS = {
  approved: ['✅ Aprovado', 'aprovado'],
  aprovado: ['✅ Aprovado', 'aprovado'],
  aguardando_pagamento: ['⏳ Aguardando pagamento', 'aguardando'],
  aguardando: ['⏳ Aguardando pagamento', 'aguardando'],
  pending: ['⏳ Aguardando pagamento', 'aguardando'],
  in_process: ['🔄 Em análise', 'analise'],
  in_mediation: ['🔄 Em mediação', 'analise'],
  authorized: ['🔐 Autorizado', 'analise'],
  rejected: ['❌ Recusado', 'recusado'],
  cancelled: ['🚫 Cancelado', 'cancelado'],
  refunded: ['↩️ Reembolsado', 'cancelado'],
  charged_back: ['⚠️ Contestação (chargeback)', 'recusado'],
};
function rotuloStatus(status) {
  const [rotulo, classe] = ROTULO_STATUS[String(status || '').toLowerCase()]
    || [String(status || '—'), 'aguardando'];
  return { rotulo, classe };
}
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim().toLowerCase())
  ? String(v).trim().toLowerCase() : '';

async function pagamentosAprovadosMP(catalogo) {
  if (!mpToken()) return { lista: [], erro: 'sem token do Mercado Pago' };
  const lista = [];
  try {
    for (let offset = 0; offset < 300; offset += 100) {
      const { status, corpo } = await mpFetch(
        `/v1/payments/search?status=approved&sort=date_approved&criteria=desc&limit=100&offset=${offset}`);
      if (status !== 200) return { lista, erro: 'Mercado Pago respondeu ' + status };
      const resultados = corpo?.results || [];
      for (const pg of resultados) {
        const ref = lerExternalReference(pg.external_reference, catalogo);
        if (!ref) continue; // compra pessoal no MP, não é da loja
        lista.push({
          pedido: ref.pedido, produtos: ref.ids, total: arred(pg.transaction_amount),
          status: 'approved', metodo: pg.payment_method_id || null,
          aprovadoEm: pg.date_approved || null, pagamento: String(pg.id),
          email: emailOk(pg.payer?.email),
        });
      }
      if (resultados.length < 100) break;
    }
    return { lista, erro: null };
  } catch (e) {
    return { lista, erro: e?.message || 'falha ao consultar o Mercado Pago' };
  }
}

async function montarBalanco(diaEscolhidoBruto = '') {
  const catalogo = await lerCatalogo();
  const nomeDe = id => acharProduto(catalogo, id)?.nome || id;
  const [registros, mp, metricas] = await Promise.all([
    lerRegistrosPedidos(1000, { cacheSegundos: 60 }).catch(() => []),
    pagamentosAprovadosMP(catalogo),
    lerMetricas().catch(() => []),
  ]);

  // mescla por pedido: registro do Blob (cupom/e-mail/criadoEm) + MP (aprovação)
  const porPedido = new Map();
  for (const r of registros) {
    if (!r?.pedido) continue;
    porPedido.set(r.pedido, { ...r });
  }
  for (const pg of mp.lista) {
    const atual = porPedido.get(pg.pedido) || {};
    porPedido.set(pg.pedido, {
      ...atual, ...pg,
      cupom: atual.cupom || null,
      origem: atual.origem || null,
      // e-mail do registro da loja manda; sem ele, usa o do Mercado Pago
      email: emailOk(atual.email) || pg.email || '',
      criadoEm: atual.criadoEm || null,
    });
  }
  const pedidos = [...porPedido.values()].map(p => ({
    ...p,
    total: arred(p.total),
    dia: diaDe(p.aprovadoEm) || diaDe(p.criadoEm),
    aprovado: p.status === 'approved',
  })).filter(p => p.dia);
  const aprovados = pedidos.filter(p => p.aprovado);

  const hoje = diaSaoPaulo();
  const ontem = somarDias(hoje, -1);
  // Dia específico escolhido no painel (AAAA-MM-DD, fuso de São Paulo).
  // Só aceita data real, não futura; qualquer outra coisa é ignorada.
  let diaEscolhido = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(diaEscolhidoBruto))) {
    const d = new Date(diaEscolhidoBruto + 'T12:00:00Z');
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === diaEscolhidoBruto
      && diaEscolhidoBruto <= hoje) diaEscolhido = diaEscolhidoBruto;
  }
  const periodos = {
    hoje: { rotulo: 'Hoje', desde: hoje, ate: hoje },
    ontem: { rotulo: 'Ontem', desde: ontem, ate: ontem },
    ...(diaEscolhido ? {
      dia: {
        rotulo: '📅 ' + diaEscolhido.slice(8) + '/' + diaEscolhido.slice(5, 7) + '/' + diaEscolhido.slice(0, 4),
        desde: diaEscolhido, ate: diaEscolhido,
      },
    } : {}),
    '7d': { rotulo: 'Últimos 7 dias', desde: somarDias(hoje, -6), ate: hoje },
    '30d': { rotulo: 'Últimos 30 dias', desde: somarDias(hoje, -29), ate: hoje },
    total: { rotulo: 'Total', desde: '0000-01-01', ate: hoje },
  };
  const noPeriodo = (dia, desde, ate = hoje) => dia >= desde && dia <= ate;

  function resumoVendas(desde, ate) {
    const lista = aprovados.filter(p => noPeriodo(p.dia, desde, ate));
    const receita = arred(lista.reduce((s, p) => s + p.total, 0));
    const porProduto = {};
    const porMetodo = {};
    const cupons = {};
    for (const p of lista) {
      porMetodo[rotuloMetodo(p.metodo)] = (porMetodo[rotuloMetodo(p.metodo)] || 0) + 1;
      if (p.cupom?.codigo) {
        const c = cupons[p.cupom.codigo] || { codigo: p.cupom.codigo, usos: 0, desconto: 0, produtoNome: p.cupom.produtoNome || nomeDe(p.cupom.produto) };
        c.usos += 1;
        c.desconto = arred(c.desconto + Math.max(0, (Number(p.cupom.de) || 0) - (Number(p.cupom.por) || 0)));
        cupons[p.cupom.codigo] = c;
      }
      // receita por produto: rateia o total pelos preços (cupom manda no dele)
      const pesos = p.produtos.map(id => {
        if (p.cupom?.produto === id && Number(p.cupom.por) > 0) return Number(p.cupom.por);
        const prod = acharProduto(catalogo, id);
        return prod ? precoVenda(prod) : 0;
      });
      const somaPesos = pesos.reduce((s, v) => s + v, 0);
      p.produtos.forEach((id, i) => {
        const item = porProduto[id] || { id, nome: nomeDe(id), vendas: 0, receita: 0 };
        item.vendas += 1;
        item.receita = arred(item.receita + (somaPesos > 0 ? p.total * pesos[i] / somaPesos : p.total / p.produtos.length));
        porProduto[id] = item;
      });
    }
    return {
      receita, pedidos: lista.length,
      ticketMedio: lista.length ? arred(receita / lista.length) : 0,
      porProduto: Object.values(porProduto).sort((a, b) => b.receita - a.receita),
      porMetodo,
      cupons: Object.values(cupons).sort((a, b) => b.usos - a.usos),
    };
  }
  function resumoMetricas(desde, ate) {
    const dias = metricas.filter(d => noPeriodo(d.dia, desde, ate));
    const eventos = {};
    const porProduto = {};
    for (const d of dias) {
      for (const [ev, n] of Object.entries(d.eventos || {})) eventos[ev] = (eventos[ev] || 0) + (Number(n) || 0);
      for (const [id, evs] of Object.entries(d.produtos || {})) {
        const item = porProduto[id] || { id, nome: nomeDe(id) };
        for (const [ev, n] of Object.entries(evs || {})) item[ev] = (item[ev] || 0) + (Number(n) || 0);
        porProduto[id] = item;
      }
    }
    return {
      visitas: eventos.visita || 0,
      cliquesProduto: eventos.clique_produto || 0,
      adicionarCarrinho: eventos.adicionar_carrinho || 0,
      checkout: eventos.checkout || 0,
      whatsapp: eventos.whatsapp || 0,
      makerworld: eventos.makerworld || 0,
      porProduto: Object.values(porProduto)
        .sort((a, b) => ((b.adicionar_carrinho || 0) + (b.clique_produto || 0)) - ((a.adicionar_carrinho || 0) + (a.clique_produto || 0))),
    };
  }

  // De onde vêm visitas e vendas: visitas por canal vêm das métricas
  // diárias (contagem nova, sem histórico); vendas aprovadas pelo canal
  // gravado no pedido. Pedido antigo sem canal = "sem-origem".
  function resumoOrigens(desde, ate) {
    const canais = {};
    const item = canal => canais[canal] || (canais[canal] = {
      canal, nome: rotuloOrigem(canal), visitas: 0, pedidos: 0, receita: 0,
    });
    for (const d of metricas.filter(d => noPeriodo(d.dia, desde, ate))) {
      for (const [canal, n] of Object.entries(d.origens || {})) {
        item(canal).visitas += Number(n) || 0;
      }
    }
    for (const p of aprovados.filter(p => noPeriodo(p.dia, desde, ate))) {
      const it = item(p.origem?.canal || 'sem-origem');
      it.pedidos += 1;
      it.receita = arred(it.receita + p.total);
    }
    return Object.values(canais)
      .map(it => ({
        ...it,
        conversao: it.visitas > 0 ? Math.round((it.pedidos / it.visitas) * 1000) / 10 : null,
      }))
      .sort((a, b) => (b.receita - a.receita) || (b.visitas - a.visitas));
  }

  const saidaPeriodos = {};
  for (const [chave, cfg] of Object.entries(periodos)) {
    const vendas = resumoVendas(cfg.desde, cfg.ate);
    const met = resumoMetricas(cfg.desde, cfg.ate);
    saidaPeriodos[chave] = {
      rotulo: cfg.rotulo, ...vendas, metricas: met,
      origens: resumoOrigens(cfg.desde, cfg.ate),
      conversao: met.visitas > 0 ? Math.round((vendas.pedidos / met.visitas) * 1000) / 10 : null,
    };
  }

  // série diária dos últimos 14 dias (receita/pedidos/visitas)
  const serie = [];
  for (let i = 13; i >= 0; i--) {
    const dia = somarDias(hoje, -i);
    const doDia = aprovados.filter(p => p.dia === dia);
    const met = metricas.find(d => d.dia === dia);
    serie.push({
      dia, receita: arred(doDia.reduce((s, p) => s + p.total, 0)),
      pedidos: doDia.length, visitas: Number(met?.visitas) || 0,
    });
  }

  // Pedidos recentes: TODOS os status. A lista antiga cortava nos 30
  // mais recentes e, num dia de muitas vendas aprovadas, as falhas e
  // os aguardando sumiam da tela. Agora entram os 40 mais recentes
  // MAIS os 25 não aprovados mais recentes (sem duplicar), pra falha
  // nenhuma ficar escondida atrás das vendas.
  const quandoPedido = p => String(p.atualizadoEm || p.aprovadoEm || p.criadoEm || '');
  const ordenados = [...pedidos].sort((a, b) => quandoPedido(b).localeCompare(quandoPedido(a)));
  const escolhidos = new Map();
  for (const p of ordenados.slice(0, 40)) escolhidos.set(p.pedido, p);
  for (const p of ordenados.filter(p => !p.aprovado).slice(0, 25)) escolhidos.set(p.pedido, p);
  const recentes = [...escolhidos.values()]
    .sort((a, b) => quandoPedido(b).localeCompare(quandoPedido(a)))
    .map(p => {
      const status = p.aprovado ? 'approved' : (p.status || 'aguardando_pagamento');
      const { rotulo, classe } = rotuloStatus(status);
      return {
        pedido: p.pedido,
        produtos: (p.produtos || []).map(nomeDe),
        total: p.total, metodo: rotuloMetodo(p.metodo),
        status, statusRotulo: rotulo, statusClasse: classe,
        data: p.aprovado ? (p.aprovadoEm || p.criadoEm || null)
          : (p.atualizadoEm || p.criadoEm || p.aprovadoEm || null),
        cupom: p.cupom?.codigo || null,
        origem: p.origem?.canal ? rotuloOrigem(p.origem.canal) : null,
        email: emailOk(p.email),
      };
    });

  return {
    ok: true, geradoEm: new Date().toISOString(), hoje, diaEscolhido,
    periodos: saidaPeriodos, serie, recentes,
    aguardando: pedidos.filter(p => !p.aprovado && p.status !== 'rejected' && p.status !== 'cancelled').length,
    fonteMercadoPago: mp.erro ? ('indisponível agora (' + mp.erro + ') — mostrando registros da loja') : 'ok',
    metricasDesde: metricas.length ? metricas[0].dia : null,
  };
}

export default async function handler(req, res) {
  const acao = String(req.query?.acao || '');

  if (acao === 'login') {
    if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
    if (!process.env.ADMIN_SECRET) {
      return json(res, 503, { erro: 'senha do painel ainda não configurada (ADMIN_SECRET na Vercel)' });
    }
    const corpo = await lerCorpo(req);
    if (!senhaAdminOk(corpo?.senha)) {
      await new Promise(r => setTimeout(r, 600)); // freia tentativa atrás de tentativa
      return json(res, 401, { erro: 'senha incorreta' });
    }
    res.setHeader('Set-Cookie', cookieSessaoAdmin(criarSessaoAdmin(7), 7 * 24 * 3600));
    return json(res, 200, { ok: true });
  }

  if (acao === 'sair') {
    res.setHeader('Set-Cookie', cookieSessaoAdmin('', 0));
    return json(res, 200, { ok: true });
  }

  // daqui pra baixo: só com sessão válida
  if (!sessaoAdminOk(req)) return json(res, 401, { erro: 'faça login no painel' });

  if (acao === 'me') return json(res, 200, { ok: true });

  if (acao === 'balanco' && req.method === 'GET') {
    try {
      return json(res, 200, await montarBalanco(String(req.query?.dia || '')));
    } catch (e) {
      console.error('balanco falhou:', e?.message);
      return json(res, 500, { erro: 'não consegui montar o balanço agora' });
    }
  }

  if (acao === 'produtos' && req.method === 'GET') {
    const catalogo = await lerCatalogo();
    return json(res, 200, {
      produtos: await listaParaPainel(catalogo),
      arquivados: catalogo.arquivados.length,
      armazenamentoConfigurado: blobConfigurado(),
    });
  }

  if (req.method !== 'POST') return json(res, 405, { erro: 'método não permitido' });
  const corpo = await lerCorpo(req);
  const catalogo = await lerCatalogo();

  if (acao === 'salvar') {
    const entrada = corpo?.produto || {};
    const existente = catalogo.produtos.find(p => p.id === entrada.id) || null;
    if (!existente) {
      const id = texto(entrada.id, 60);
      if (!SLUG_OK.test(id)) return json(res, 400, { erro: 'identificador do produto inválido' });
      if (catalogo.arquivados.some(p => p.id === id)) {
        return json(res, 400, { erro: 'já existiu um produto com esse identificador; muda o nome um pouquinho' });
      }
    }
    const { produto, erro } = montarProduto(entrada, existente);
    if (erro) return json(res, 400, { erro });
    if (produto.cupom?.codigo) {
      const conflito = catalogo.produtos.some(p => p.id !== produto.id
        && p.cupom?.codigo === produto.cupom.codigo);
      if (conflito) return json(res, 400, { erro: 'esse código de cupom já está em outro produto — cada cupom vale só pra um' });
    }

    // foto nova enviada pelo painel (base64 já reduzida no celular)
    if (corpo.fotoBase64) {
      const m = String(corpo.fotoBase64).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return json(res, 400, { erro: 'foto em formato não aceito (usa JPG, PNG ou WebP)' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 2 * 1024 * 1024) return json(res, 400, { erro: 'foto muito pesada (máx. 2 MB)' });
      if (!blobConfigurado()) return json(res, 503, { erro: 'armazenamento não configurado' });
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const caminho = `fotos/${produto.id}-${Date.now()}.${ext}`;
      await gravarArquivoPrivado(caminho, buf, `image/${m[1]}`);
      produto.foto = `/api/foto?caminho=${caminho}`;
    }

    if (existente) {
      catalogo.produtos = catalogo.produtos.map(p => (p.id === produto.id ? produto : p));
    } else {
      produto.ordem = Math.max(0, ...catalogo.produtos.map(p => p.ordem || 0)) + 1;
      catalogo.produtos.push(produto);
    }
    await salvarCatalogo(catalogo);
    return json(res, 200, { ok: true, produto });
  }

  if (acao === 'duplicar') {
    const id = texto(corpo?.id, 60);
    const alvo = catalogo.produtos.find(p => p.id === id);
    if (!alvo) return json(res, 404, { erro: 'produto não encontrado' });
    const usados = new Set([...catalogo.produtos, ...catalogo.arquivados].map(p => p.id));
    let novoId = `${id}-copia`.slice(0, 60);
    for (let n = 2; usados.has(novoId); n++) novoId = `${id}-copia-${n}`.slice(0, 60);
    const nome = `${alvo.nome} (cópia)`.slice(0, 90);
    const copia = {
      ...alvo, id: novoId, nome,
      // cópia nasce fora da vitrine e do carrossel, sem herdar o arquivo
      // de entrega (ele sobe o arquivo dela no painel quando for vender)
      ativo: false, carrossel: false, arquivo: '', arquivoNome: '',
      nomeCheckout: alvo.tipo === 'pago' ? `${nome} (STL/3MF)` : '',
      nomeCarrinho: nome,
      ordem: Math.max(0, ...catalogo.produtos.map(p => p.ordem || 0)) + 1,
    };
    delete copia.arquivoPresente; delete copia.arquivoTamanho;
    delete copia.cupom; // cupom é de um produto só, cópia não herda
    catalogo.produtos.push(copia);
    await salvarCatalogo(catalogo);
    return json(res, 200, { ok: true, produto: copia });
  }

  if (acao === 'excluir') {
    const id = texto(corpo?.id, 60);
    const alvo = catalogo.produtos.find(p => p.id === id);
    if (!alvo) return json(res, 404, { erro: 'produto não encontrado' });
    catalogo.produtos = catalogo.produtos.filter(p => p.id !== id);
    // arquiva em vez de apagar de vez: quem já comprou continua baixando
    catalogo.arquivados.push({ ...alvo, ativo: false, excluidoEm: new Date().toISOString() });
    await salvarCatalogo(catalogo);
    return json(res, 200, { ok: true });
  }

  if (acao === 'reordenar') {
    const ids = Array.isArray(corpo?.ids) ? corpo.ids.map(String) : [];
    const atuais = new Set(catalogo.produtos.map(p => p.id));
    if (ids.length !== atuais.size || new Set(ids).size !== ids.length
        || ids.some(id => !atuais.has(id))) {
      return json(res, 400, { erro: 'ordem inválida' });
    }
    ids.forEach((id, i) => {
      catalogo.produtos.find(p => p.id === id).ordem = i + 1;
    });
    await salvarCatalogo(catalogo);
    return json(res, 200, { ok: true, ids });
  }

  return json(res, 400, { erro: 'ação desconhecida' });
}

// usado só nos testes locais
export const _teste = { montarProduto, montarBalanco, SLUG_OK, ARQUIVO_OK };
