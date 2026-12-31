// Loja LM3D — biblioteca compartilhada das funções serverless.
// O Access Token do Mercado Pago vive SÓ na variável de ambiente
// MP_ACCESS_TOKEN da Vercel e a senha do painel SÓ em ADMIN_SECRET.
// Nunca coloque token/senha neste arquivo.
//
// Catálogo: vive no Blob privado (catalogo/produtos.json) e é editado
// pelo painel /admin.html. Se o JSON ainda não existe no Blob, vale o
// CATALOGO_PADRAO abaixo (os 4 produtos de 2026-12-21, ids preservados:
// diorama/jesus são os mesmos que checkout/download já usavam).
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const LICENCA_PAGO = [
  '**✅ Venda a peça impressa à vontade.**',
  '🚫 Arquivo digital **não pode ser repassado**.',
  '⚠️ **Marcado digitalmente** — vazamento implica **processos judiciais**.',
].join('\n');
const LICENCA_GRATIS = [
  '**✅ Venda a peça impressa à vontade.**',
  '🚫 Arquivo não pode ser repassado.',
].join('\n');

export const CATALOGO_PADRAO = {
  versao: 1,
  produtos: [
    {
      id: 'diorama', nome: 'Diorama Palmeiras', tipo: 'pago', preco: 39.90,
      descricao: 'Lutador verde, base com as lápides dos rivais. 100% multipart.',
      foto: '/api/foto?padrao=diorama', fotoAlt: 'Diorama Palmeiras impresso em 3D',
      licenca: LICENCA_PAGO, linkExterno: '',
      arquivo: 'arquivos/DIORAMA-PALMEIRAS.3mf', arquivoNome: 'DIORAMA-PALMEIRAS.3mf',
      nomeCheckout: 'Diorama Palmeiras (STL/3MF)', nomeCarrinho: 'Diorama Palmeiras (STL)',
      ativo: true, carrossel: true, ordem: 1,
    },
    {
      id: 'jesus', nome: 'Jesus Maneiro', tipo: 'pago', preco: 29.90,
      descricao: '100% multipart, configurado no fatiador com suportes. É só imprimir!',
      foto: '/api/foto?padrao=jesus', fotoAlt: 'Jesus Maneiro impresso em 3D',
      licenca: LICENCA_PAGO, linkExterno: '',
      arquivo: 'arquivos/JESUS-MANEIRO.3mf', arquivoNome: 'JESUS-MANEIRO.3mf',
      nomeCheckout: 'Jesus Maneiro (STL/3MF)', nomeCarrinho: 'Jesus Maneiro (STL)',
      ativo: true, carrossel: true, ordem: 2,
    },
    {
      id: 'abel', nome: 'Abel Ferreira', tipo: 'gratis', preco: 0,
      descricao: 'STL grátis no MakerWorld. Deixa seu like e boost! 💚',
      foto: '/api/foto?padrao=abel', fotoAlt: 'Abel Ferreira impresso em 3D',
      licenca: LICENCA_GRATIS, linkExterno: 'https://makerworld.com/models/3817712',
      arquivo: '', arquivoNome: '', nomeCheckout: '', nomeCarrinho: '',
      ativo: true, carrossel: true, ordem: 3,
    },
    {
      id: 'base-abel', nome: 'Base do Abel Ferreira — 14 Títulos', tipo: 'gratis', preco: 0,
      descricao: 'Base do action figure do Abel. Grátis no MakerWorld — deixa like e boost! 💚',
      foto: '/api/foto?padrao=base-abel', fotoAlt: 'Base do Abel Ferreira 14 Títulos impressa em 3D',
      licenca: LICENCA_GRATIS,
      linkExterno: 'https://makerworld.com/pt/models/3876036-base-for-abel-ferreira-action-figure#profileId-4489405',
      arquivo: '', arquivoNome: '', nomeCheckout: '', nomeCarrinho: '',
      ativo: true, carrossel: true, ordem: 4,
    },
  ],
  // Produtos excluídos no painel saem da vitrine mas ficam aqui dentro,
  // pra quem já comprou continuar baixando.
  arquivados: [],
};

// Preços/arquivos originais, só pra validar pedidos e links de download
// emitidos antes do painel (external_reference antiga não guardava o total).
export const LEGADO = {
  diorama: { nome: 'Diorama Palmeiras', nomeCheckout: 'Diorama Palmeiras (STL/3MF)', preco: 39.90, arquivo: 'arquivos/DIORAMA-PALMEIRAS.3mf', arquivoNome: 'DIORAMA-PALMEIRAS.3mf' },
  jesus: { nome: 'Jesus Maneiro', nomeCheckout: 'Jesus Maneiro (STL/3MF)', preco: 29.90, arquivo: 'arquivos/JESUS-MANEIRO.3mf', arquivoNome: 'JESUS-MANEIRO.3mf' },
};

export const SITE_URL = (process.env.SITE_URL || 'https://www.leomaker3d.com.br').replace(/\/$/, '');

export function mpToken() {
  return process.env.MP_ACCESS_TOKEN || '';
}
export function blobConfigurado() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}
export function json(res, status, obj, cacheControl = 'no-store') {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(obj));
}
export async function lerCorpo(req) {
  let corpo = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  return corpo;
}

// Produtos lançados depois do catálogo já existir no Blob: entram na
// leitura enquanto ainda não estiverem gravados lá (sem precisar da senha
// do painel). Na próxima gravação do painel eles são persistidos junto e
// viram produtos normais (editáveis, ocultáveis, excluíveis). Se o Leonardo
// excluir um deles no painel, ele vai pra `arquivados` e NÃO volta.
// Calendário Perpétuo v2 (2026-12-28): porta-objetos + porta-celular,
// 10 placas. A descrição v1 abaixo é só pra reconhecer o cadastro antigo
// já persistido no Blob e trocar pela v2 na leitura; se o Leonardo editar
// a descrição no painel, o texto dele vence e a mescla para de valer.
const DESCRICAO_CALENDARIO_V1 = 'Calendário perpétuo 100% multipart, com ou sem AMS e sem precisar de cola. Plaquinhas da base personalizáveis — coloca a frase que você quiser, tipo "Meus dias com Jesus". Acompanha o balancinho pro Mini Jesus. São 6 placas, 203,42 g de filamento e umas 5h19 de impressão.';
const DESCRICAO_CALENDARIO_SEMANAL_ANTIGA = 'Calendário perpétuo semanal 100% multipart, com ou sem AMS e sem precisar de cola. Agora com os dias da semana e banquinho pra sentar quem você quiser — Jesus, Maria ou alguém que você ama. Porta-objetos e porta-celular com passagem pro cabo, monta do lado esquerdo, direito ou dos dois. Plaquinhas da base personalizáveis: coloca a frase que você quiser. São 8 placas.';
const DESCRICAO_CALENDARIO_SEMANAL = 'Calendário perpétuo semanal 100% multipart, com ou sem AMS e sem precisar de cola. Agora com os dias da semana e banquinho pra sentar quem você quiser — Jesus, Maria ou alguém que você ama. Porta-objetos e porta-celular com passagem pro cabo, monta do lado esquerdo, direito ou dos dois. Plaquinhas da base personalizáveis: coloca a frase que você quiser. São 9 placas.';
const DESCRICAO_CALENDARIO_V2_CURTA = 'Calendário perpétuo 100% multipart, com ou sem AMS e sem precisar de cola. V2 com porta-objetos e porta-celular com passagem pro cabo — monta do lado esquerdo, direito ou dos dois. Plaquinhas da base personalizáveis: coloca a frase que você quiser, tipo \"Meus dias com Jesus\". Acompanha o balancinho ';
const DESCRICAO_CALENDARIO_V2 = 'Calendário perpétuo 100% multipart, com ou sem AMS e sem precisar de cola. V2 com porta-objetos e porta-celular com passagem pro cabo — monta do lado esquerdo, direito ou dos dois. Plaquinhas da base personalizáveis: coloca a frase que você quiser, tipo "Meus dias com Jesus". Acompanha o balancinho pro Mini Jesus. São 10 placas.';
function comCalendarioV2(catalogo) {
  return {
    ...catalogo,
    produtos: catalogo.produtos.map(p => {
      if (p.id === 'calendario-semanal' && p.descricao === DESCRICAO_CALENDARIO_SEMANAL_ANTIGA) {
        return { ...p, descricao: DESCRICAO_CALENDARIO_SEMANAL };
      }
      if (p.id !== 'calendario-perpetuo') return p;
      return {
        ...p,
        ...([DESCRICAO_CALENDARIO_V1, DESCRICAO_CALENDARIO_V2_CURTA, DESCRICAO_CALENDARIO_SEMANAL_ANTIGA, DESCRICAO_CALENDARIO_SEMANAL].includes(p.descricao) ? { descricao: DESCRICAO_CALENDARIO_V2 } : {}),
        ...(['/api/foto?padrao=calendario-perpetuo', '/api/foto?padrao=calendario-perpetuo&v=v2-20261228', '/api/foto?padrao=calendario-perpetuo&v=semanal-20261229'].includes(p.foto)
          ? { foto: '/api/foto?padrao=calendario-perpetuo&v=branco-20261229', fotoAlt: 'Calendário Perpétuo LM3D com porta-objetos e porta-celular' }
          : {}),
      };
    }),
  };
}
const PRODUTOS_NOVOS = [
  {
    id: 'goku-maneiro', nome: 'Goku Maneiro', tipo: 'gratis', preco: 0,
    descricao: '20 cm, 100% multipart, NO AMS: imprime as partes coloridas separadas e monta, sem precisar de AMS. Grátis no MakerWorld — deixa like e boost! 💚',
    foto: '/api/foto?padrao=goku-maneiro', fotoAlt: 'Goku Maneiro impresso em 3D',
    licenca: LICENCA_GRATIS,
    linkExterno: 'https://makerworld.com/pt/models/3916857-goku-maneiro#profileId-4550803',
    arquivo: '', arquivoNome: '', nomeCheckout: '', nomeCarrinho: 'Goku Maneiro',
    ativo: true, carrossel: true, ordem: 1.5, // logo depois do 1º (Edmundo)
  },
  {
    id: 'calendario-perpetuo', nome: 'Calendário Perpétuo', tipo: 'pago', preco: 19.90,
    descricao: DESCRICAO_CALENDARIO_V2,
    foto: '/api/foto?padrao=calendario-perpetuo&v=branco-20261229', fotoAlt: 'Calendário Perpétuo LM3D com porta-objetos e porta-celular',
    licenca: LICENCA_PAGO, linkExterno: '',
    arquivo: 'arquivos/CALENDARIO-PERPETUO.3mf', arquivoNome: 'CALENDARIO-PERPETUO.3mf',
    nomeCheckout: 'Calendário Perpétuo (STL/3MF)', nomeCarrinho: 'Calendário Perpétuo',
    ativo: true, carrossel: true, ordem: 0.6, // segundo, depois do Semanal (2026-12-29)
  },
  {
    id: 'calendario-semanal', nome: 'Calendário Semanal LM3D', tipo: 'pago', preco: 19.90,
    descricao: DESCRICAO_CALENDARIO_SEMANAL,
    foto: '/api/foto?padrao=calendario-semanal&v=semanal-20261229', fotoAlt: 'Calendário Semanal LM3D com dias da semana e banquinho',
    licenca: LICENCA_PAGO, linkExterno: '',
    arquivo: 'arquivos/CALENDARIO-SEMANAL.3mf', arquivoNome: 'CALENDARIO-SEMANAL.3mf',
    nomeCheckout: 'Calendário Semanal LM3D (STL/3MF)', nomeCarrinho: 'Calendário Semanal LM3D',
    ativo: true, carrossel: true, ordem: 0.5, // lançamento na frente (2026-12-29); Perpétuo mantido
  },
  {
    id: 'balancinho-calendario', nome: 'Balancinho Novo — Atualização do Calendário Perpétuo', tipo: 'gratis', preco: 0,
    descricao: 'Peça de atualização grátis no MakerWorld: novo balancinho pra substituir o balanço do Mini Jesus no seu Calendário Perpétuo. 100% multipart, NO AMS, encaixe fácil. Atenção: é só a peça de reposição, não é o calendário completo — o Calendário Perpétuo completo tá aqui na loja por R$ 19,90. Deixa like e boost! 💚',
    foto: '/api/foto?padrao=balancinho-calendario', fotoAlt: 'Balancinho novo do Calendário Perpétuo LM3D com Mini Jesus',
    licenca: LICENCA_GRATIS,
    linkExterno: 'https://makerworld.com/pt/models/3973935-balance-replacement-plate#profileId-4636231',
    arquivo: '', arquivoNome: '', nomeCheckout: '', nomeCarrinho: 'Balancinho Novo',
    ativo: true, carrossel: true, ordem: 2.5, // terceiro, logo depois dos dois calendários (2026-12-30)
  },
];

// Capas padronizadas em pôster (2026-12-25, pedido do Leonardo): troca só a
// foto exibida dos produtos abaixo, sem tocar em preço/ordem/descrição/link.
// Vale enquanto a foto gravada for a antiga conhecida; se ele trocar a foto
// no painel depois, a foto dele vence e esta mescla para de valer pra ela.
const CAPAS_POSTER = {
  'edmundo-animal': '/api/foto?caminho=fotos/edmundo-animal-1798171911439.jpg',
  'diorama': '/api/foto?padrao=diorama',
  'jesus': '/api/foto?padrao=jesus',
  'abel': '/api/foto?padrao=abel',
  'base-abel': '/api/foto?padrao=base-abel',
};
function comCapasPoster(catalogo) {
  return {
    ...catalogo,
    produtos: catalogo.produtos.map(p => (
      CAPAS_POSTER[p.id] && p.foto === CAPAS_POSTER[p.id]
        ? { ...p, foto: `/api/foto?padrao=${p.id}&v=poster-20261225` }
        : p
    )),
  };
}

// Desconto por produto (2026-12-26, pedido do Leonardo): o cadastro
// guarda o preço NORMAL em `preco` e, opcionalmente, `precoPromo`
// (preço promocional) e/ou `descontoPct` (% que gerou o promocional,
// quando ele escolheu por %). Quem cobra/exibe usa precoVenda().
// A promoção fixa do diorama (de 199 por 99, mescla no código) foi
// desfeita no mesmo dia a pedido dele: se uma gravação do painel tiver
// persistido aquele resultado (99 com precoDe 199), volta pra 39,90.
function desfazerPromocaoDiorama(catalogo) {
  return {
    ...catalogo,
    produtos: catalogo.produtos.map(p => {
      if (p.id !== 'diorama' || Number(p.preco) !== 99 || Number(p.precoDe) !== 199) return p;
      const { precoDe, ...resto } = p;
      return { ...resto, preco: 39.90 };
    }),
  };
}

// Preço que o cliente paga: promocional quando válido, senão o normal.
export function precoVenda(p) {
  const normal = Number(p?.preco) || 0;
  const promo = Number(p?.precoPromo) || 0;
  if (p?.tipo === 'pago' && promo > 0 && promo < normal) {
    return Math.round(promo * 100) / 100;
  }
  return normal;
}

// Cupom por produto (2026-12-28, pedido do Leonardo): cada produto pago
// pode ter UM cupom próprio {codigo, tipo:'pct'|'preco', valor, ativo},
// cadastrado no painel. O código NUNCA vai na visão pública; a validação
// é server-side e o cupom só desconta o produto dele.
export function normalizarCodigoCupom(c) {
  return String(c ?? '').trim().toUpperCase().replace(/\s+/g, '');
}
export function precoComCupom(p, codigo) {
  const base = precoVenda(p);
  const cupom = p?.cupom;
  if (p?.tipo !== 'pago' || !cupom?.ativo) return base;
  if (!codigo || normalizarCodigoCupom(codigo) !== normalizarCodigoCupom(cupom.codigo)) return base;
  let final = base;
  if (cupom.tipo === 'pct') {
    const pct = Number(cupom.valor);
    if (pct >= 1 && pct <= 90) final = Math.round(base * 100 * (1 - pct / 100)) / 100;
  } else if (cupom.tipo === 'preco') {
    final = Math.round(Number(cupom.valor) * 100) / 100;
  }
  return final > 0 && final < base ? final : base;
}

// Combo dos dois calendários (2026-12-31, aprovado pelo Leonardo):
// Perpétuo + Semanal juntos no carrinho por R$ 34,90 (em vez de 39,80).
// Regra com cupom: NÃO acumula — vale o desconto mais favorável ao
// cliente (combo ou cupom, o que deixar o total menor). Tudo validado
// no servidor; o front só exibe. Preço do combo é constante aqui.
export const COMBO_CALENDARIOS = {
  ids: ['calendario-perpetuo', 'calendario-semanal'],
  preco: 34.90,
};
const arred2 = v => Math.round(v * 100) / 100;

// Preços finais do carrinho: aplica cupom e/ou combo conforme a regra.
export function precosDoCarrinho(itens, codigoCupom = '') {
  const precosCupom = {};
  let cupomAplicado = null;
  for (const p of itens) {
    precosCupom[p.id] = precoComCupom(p, codigoCupom);
    if (codigoCupom && precosCupom[p.id] < precoVenda(p)) {
      cupomAplicado = {
        codigo: normalizarCodigoCupom(codigoCupom), produto: p.id,
        produtoNome: p.nome, de: precoVenda(p), por: precosCupom[p.id],
      };
    }
  }
  const totalCupom = arred2(itens.reduce((s, p) => s + precosCupom[p.id], 0));
  const [idA, idB] = COMBO_CALENDARIOS.ids;
  const a = itens.find(p => p.id === idA);
  const b = itens.find(p => p.id === idB);
  if (a && b) {
    const somaBase = arred2(precoVenda(a) + precoVenda(b));
    if (somaBase > COMBO_CALENDARIOS.preco) {
      // rateia o preço do combo proporcionalmente entre os dois
      const precoA = arred2(COMBO_CALENDARIOS.preco * precoVenda(a) / somaBase);
      const precosCombo = {};
      for (const p of itens) precosCombo[p.id] = precoVenda(p);
      precosCombo[idA] = precoA;
      precosCombo[idB] = arred2(COMBO_CALENDARIOS.preco - precoA);
      const totalCombo = arred2(itens.reduce((s, p) => s + precosCombo[p.id], 0));
      if (totalCombo < totalCupom) {
        return {
          precos: precosCombo, total: totalCombo,
          cupomAplicado: null, cupomValido: Boolean(cupomAplicado),
          comboAplicado: {
            de: somaBase, por: COMBO_CALENDARIOS.preco,
            desconto: arred2(somaBase - COMBO_CALENDARIOS.preco),
          },
        };
      }
    }
  }
  return {
    precos: precosCupom, total: totalCupom,
    cupomAplicado, cupomValido: Boolean(cupomAplicado), comboAplicado: null,
  };
}

// Vídeo (reel) de cada produto, exibido no detalhe da vitrine
// (2026-12-31). Produto novo/sem vídeo: nada aparece. Se o cadastro
// tiver campo `video`, ele vence este mapa.
export const VIDEOS_PRODUTO = {
  'calendario-perpetuo': 'https://www.instagram.com/reel/DhjUUEiTKcV/',
  'calendario-semanal': 'https://www.instagram.com/reel/DhliouWP89n/',
  'edmundo-animal': 'https://www.instagram.com/reel/DhW6HUjzcge/',
  'goku-maneiro': 'https://www.instagram.com/reel/DhZybsxv11h/',
  'jesus': 'https://www.instagram.com/reel/Dg7zjKaTQsZ/',
  'diorama': 'https://www.instagram.com/reel/DgqXGVOJShx/',
  'abel': 'https://www.instagram.com/reel/Dg3kfOJh7bj/',
  'base-abel': 'https://www.instagram.com/reel/DhN8A3rz7PT/',
  'balancinho-calendario': 'https://www.instagram.com/reel/Dhk5yFgJWn2/',
};

function comProdutosNovos(catalogo) {
  catalogo = comCalendarioV2(desfazerPromocaoDiorama(comCapasPoster(catalogo)));
  const conhecidos = new Set([
    ...catalogo.produtos.map(p => p.id),
    ...catalogo.arquivados.map(p => p.id),
  ]);
  const novos = PRODUTOS_NOVOS.filter(p => !conhecidos.has(p.id));
  if (!novos.length) return catalogo;
  return normalizarCatalogo({
    ...catalogo,
    produtos: [...catalogo.produtos, ...structuredClone(novos)],
  }) || catalogo;
}

// ---------- catálogo no Blob privado ----------
const CAMINHO_CATALOGO = 'catalogo/produtos.json';

function normalizarCatalogo(dados) {
  if (!dados || !Array.isArray(dados.produtos)) return null;
  // Ordem estável 1..n: produto sem `ordem` válida (ou empatado) fica na
  // posição atual do array, sem embaralhar a loja. A próxima gravação
  // persiste os números normalizados.
  const produtos = dados.produtos
    .map((p, i) => ({ p, i, ordem: Number.isFinite(Number(p?.ordem)) && Number(p.ordem) > 0 ? Number(p.ordem) : Infinity }))
    .sort((a, b) => (a.ordem - b.ordem) || (a.i - b.i))
    .map(({ p }, i) => ({ ...p, ordem: i + 1 }));
  return {
    versao: 1,
    produtos,
    arquivados: Array.isArray(dados.arquivados) ? dados.arquivados : [],
    atualizadoEm: dados.atualizadoEm || null,
  };
}

// Cache em memória do catálogo SÓ para leitura pública (vitrine):
// cada visita lia o Blob (operação simples, limite gratuito de 10 mil).
// Leituras críticas (admin, checkout, download, webhook, pedido) chamam
// sem opção e continuam frescas. Mudança no painel pode levar até 60s
// para aparecer na vitrine; salvarCatalogo invalida o cache local.
const CACHE_CATALOGO_MS = 60_000;
let cacheCatalogo = null; // { catalogo, expiraEm }

export async function lerCatalogo(opcoes = {}) {
  if (opcoes.usarCache && cacheCatalogo && Date.now() < cacheCatalogo.expiraEm) {
    return structuredClone(cacheCatalogo.catalogo);
  }
  const catalogo = await lerCatalogoFresco();
  if (opcoes.usarCache) {
    cacheCatalogo = { catalogo: structuredClone(catalogo), expiraEm: Date.now() + CACHE_CATALOGO_MS };
  }
  return catalogo;
}

async function lerCatalogoFresco() {
  // Override só pra teste local (nunca configurado na Vercel).
  if (process.env.LM3D_CATALOGO_ARQUIVO) {
    try {
      const fs = await import('node:fs/promises');
      const dados = JSON.parse(await fs.readFile(process.env.LM3D_CATALOGO_ARQUIVO, 'utf8'));
      return comProdutosNovos(normalizarCatalogo(dados) || structuredClone(CATALOGO_PADRAO));
    } catch {
      return comProdutosNovos(structuredClone(CATALOGO_PADRAO));
    }
  }
  if (!blobConfigurado()) return comProdutosNovos(structuredClone(CATALOGO_PADRAO));
  try {
    const buf = await lerArquivoFonte(CAMINHO_CATALOGO, { semCache: true });
    if (!buf) return comProdutosNovos(structuredClone(CATALOGO_PADRAO));
    return comProdutosNovos(normalizarCatalogo(JSON.parse(buf.toString('utf8')))
      || structuredClone(CATALOGO_PADRAO));
  } catch (e) {
    console.error('lerCatalogo falhou, usando padrão:', e?.message);
    return comProdutosNovos(structuredClone(CATALOGO_PADRAO));
  }
}

export async function salvarCatalogo(catalogo) {
  cacheCatalogo = null;
  catalogo.atualizadoEm = new Date().toISOString();
  const texto = JSON.stringify(catalogo, null, 2);
  if (process.env.LM3D_CATALOGO_ARQUIVO) {
    const fs = await import('node:fs/promises');
    await fs.writeFile(process.env.LM3D_CATALOGO_ARQUIVO, texto, 'utf8');
    return;
  }
  const { put } = await import('@vercel/blob');
  await put(CAMINHO_CATALOGO, texto, {
    access: 'private', allowOverwrite: true, contentType: 'application/json',
    cacheControlMaxAge: 60, // mínimo do Blob; leitura já ignora o cache
  });
}

export function produtosOrdenados(catalogo) {
  return catalogo.produtos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => ((a.p.ordem || Infinity) - (b.p.ordem || Infinity)) || (a.i - b.i))
    .map(({ p }) => p);
}

// Acha o produto pra entrega/pedido: vitrine, desativado, arquivado ou legado.
export function acharProduto(catalogo, id) {
  const p = catalogo.produtos.find(x => x.id === id)
    || catalogo.arquivados.find(x => x.id === id);
  if (p) return p;
  if (LEGADO[id]) return { id, tipo: 'pago', ativo: false, ...LEGADO[id] };
  return null;
}

// Visão pública: sem caminho do arquivo privado, só ativos.
export function produtoPublico(p) {
  return {
    id: p.id, nome: p.nome, tipo: p.tipo,
    // vitrine/carrinho: `preco` é o que paga (promocional, se houver)
    // e `precoDe` é o normal riscado (0 = sem desconto)
    preco: p.tipo === 'pago' ? precoVenda(p) : 0,
    precoDe: p.tipo === 'pago' && precoVenda(p) < Number(p.preco)
      ? Number(p.preco) : 0,
    descricao: p.descricao || '', foto: p.foto || '', fotoAlt: p.fotoAlt || p.nome,
    licenca: p.licenca || '', linkExterno: p.tipo === 'gratis' ? (p.linkExterno || '') : '',
    nomeCarrinho: p.nomeCarrinho || p.nome,
    video: p.video || VIDEOS_PRODUTO[p.id] || '',
    carrossel: p.carrossel !== false,
    ordem: Number(p.ordem) || 0,
    disponivel: p.tipo === 'gratis' ? Boolean(p.linkExterno) : Boolean(p.arquivo),
  };
}

// ---------- assinatura (HMAC com chave derivada do token; token nunca sai) ----------
function chave() {
  const t = mpToken();
  if (!t) throw new Error('MP_ACCESS_TOKEN não configurado');
  return crypto.createHash('sha256').update('lm3d-loja:' + t).digest();
}
export function assinar(texto, tamanho = 32) {
  return crypto.createHmac('sha256', chave()).update(texto).digest('hex').slice(0, tamanho);
}
export function iguais(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// external_reference novo: LM3D.<pedido>.<ids>.<totalCentavos>.<assinatura>
// (o total vai assinado dentro, então editar preço depois não quebra o pedido)
// Formato antigo (4 partes): total recalculado pelos preços LEGADO.
export function montarExternalReference(pedido, itens, precos = null) {
  const ids = itens.map(p => p.id);
  const totalCentavos = itens.reduce(
    (s, p) => s + Math.round((precos?.[p.id] ?? precoVenda(p)) * 100), 0);
  const base = `LM3D.${pedido}.${ids.join('_')}.${totalCentavos}`;
  return `${base}.${assinar(base, 24)}`;
}
export function lerExternalReference(ref, catalogo) {
  const partes = String(ref || '').split('.');
  if (partes[0] !== 'LM3D') return null;
  if (partes.length === 5) {
    const [, pedido, produtos, totalCentavos, assinatura] = partes;
    const ids = produtos.split('_').filter(Boolean);
    if (!ids.length || !/^\d+$/.test(totalCentavos)) return null;
    if (ids.some(id => !acharProduto(catalogo, id))) return null;
    const esperado = assinar(`LM3D.${pedido}.${produtos}.${totalCentavos}`, 24);
    if (!iguais(assinatura, esperado)) return null;
    return { pedido, ids, total: Number(totalCentavos) / 100 };
  }
  if (partes.length === 4) {
    const [, pedido, produtos, assinatura] = partes;
    const ids = produtos.split('_').filter(Boolean);
    if (!ids.length || ids.some(id => !LEGADO[id])) return null;
    const totalCentavos = ids.reduce((s, id) => s + Math.round(LEGADO[id].preco * 100), 0);
    const esperado = assinar(`LM3D.${pedido}.${produtos}.${totalCentavos}`, 24);
    if (!iguais(assinatura, esperado)) return null;
    return { pedido, ids, total: totalCentavos / 100 };
  }
  return null;
}

// token de download expirável: base64url(json).assinatura
export function tokenDownload(paymentId, produtoId, horas = 72) {
  const payload = Buffer.from(JSON.stringify({
    p: String(paymentId), prod: produtoId,
    exp: Math.floor(Date.now() / 1000) + horas * 3600,
  })).toString('base64url');
  return `${payload}.${assinar('download:' + payload, 32)}`;
}
export function lerTokenDownload(token) {
  const [payload, assinatura] = String(token || '').split('.');
  if (!payload || !assinatura) return null;
  if (!iguais(assinatura, assinar('download:' + payload, 32))) return null;
  try {
    const dados = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!dados.p || !/^[a-z0-9-]+$/.test(String(dados.prod || ''))) return null;
    if (dados.exp < Math.floor(Date.now() / 1000)) return { expirado: true };
    return dados;
  } catch { return null; }
}

// ---------- sessão do painel admin ----------
// Cookie HttpOnly assinado com chave derivada do ADMIN_SECRET.
// A senha em si nunca vai pro navegador depois do login.
const COOKIE_ADMIN = 'lm3d_admin';
function chaveAdmin() {
  const s = process.env.ADMIN_SECRET || '';
  if (!s) return null;
  return crypto.createHash('sha256').update('lm3d-admin:' + s).digest();
}
export function senhaAdminOk(senha) {
  const esperada = process.env.ADMIN_SECRET || '';
  if (!esperada || !senha) return false;
  return iguais(String(senha), esperada);
}
export function criarSessaoAdmin(dias = 7) {
  const k = chaveAdmin();
  if (!k) return null;
  const payload = Buffer.from(JSON.stringify({
    admin: true, exp: Math.floor(Date.now() / 1000) + dias * 24 * 3600,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', k).update(payload).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}
export function sessaoAdminOk(req) {
  const k = chaveAdmin();
  if (!k) return false;
  // compatível com o admin antigo: header com a senha também vale
  if (senhaAdminOk(req.headers['x-admin-secret'])) return true;
  const cookies = String(req.headers.cookie || '');
  const m = cookies.match(new RegExp('(?:^|;\\s*)' + COOKIE_ADMIN + '=([^;]+)'));
  if (!m) return false;
  const [payload, sig] = decodeURIComponent(m[1]).split('.');
  if (!payload || !sig) return false;
  const esperado = crypto.createHmac('sha256', k).update(payload).digest('hex').slice(0, 32);
  if (!iguais(sig, esperado)) return false;
  try {
    const dados = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return dados.admin === true && dados.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}
export function cookieSessaoAdmin(valor, maxAgeSegundos) {
  return `${COOKIE_ADMIN}=${encodeURIComponent(valor)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSegundos}`;
}

// ---------- Mercado Pago ----------
export async function mpFetch(caminho, opcoes = {}) {
  const resp = await fetch('https://api.mercadopago.com' + caminho, {
    ...opcoes,
    headers: {
      Authorization: `Bearer ${mpToken()}`,
      'Content-Type': 'application/json',
      ...(opcoes.headers || {}),
    },
    redirect: 'manual',
  });
  const texto = await resp.text();
  let corpo = null;
  try { corpo = JSON.parse(texto); } catch { /* corpo não-JSON */ }
  return { status: resp.status, corpo };
}

export async function buscarPagamento(paymentId) {
  // Override só pra teste local (nunca configurado na Vercel): JSON
  // { "<paymentId>": { ...pagamento... } }.
  if (process.env.LM3D_PAGAMENTOS_TESTE) {
    try {
      const mapa = JSON.parse(process.env.LM3D_PAGAMENTOS_TESTE);
      return mapa[String(paymentId)] || null;
    } catch { return null; }
  }
  const { status, corpo } = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`);
  if (status !== 200 || !corpo) return null;
  return corpo;
}

// Confere pagamento de verdade na API: status, assinatura do pedido e valor.
export function conferirPagamento(pagamento, catalogo) {
  if (!pagamento) return { ok: false, motivo: 'pagamento não encontrado' };
  const pedido = lerExternalReference(pagamento.external_reference, catalogo);
  if (!pedido) return { ok: false, motivo: 'pedido não reconhecido' };
  if (pagamento.currency_id !== 'BRL') return { ok: false, motivo: 'moeda inesperada' };
  if (Math.abs(Number(pagamento.transaction_amount) - pedido.total) > 0.01) {
    return { ok: false, motivo: 'valor divergente' };
  }
  return { ok: true, pedido, aprovado: pagamento.status === 'approved' };
}

export function identificacaoComprador(pagamento) {
  const p = pagamento?.payer || {};
  const nome = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  // Pix de convidado: o Mercado Pago às vezes devolve no payer.email um
  // valor que NÃO é e-mail (sem @). Gravar isso como e-mail do pedido
  // impedia o pedido de aparecer em "Meus pedidos" pra sempre.
  const bruto = (p.email || '').trim().toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(bruto) ? bruto : '';
  return { nome: nome || 'Comprador LM3D', email };
}

// ---------- Vercel Blob (privado) ----------
// Registros de pedido no Blob privado (pedidos/<pedido>.json).
// registrarPedido MESCLA com o registro existente: checkout, webhook e
// página de retorno escrevem em momentos diferentes sem apagar o que o
// outro gravou (criadoEm, e-mail do comprador etc.).
// Override só pra teste local: LM3D_PEDIDOS_ARQUIVO aponta pra um JSON
// com a lista de registros (nunca configurado na Vercel).
async function lerPedidosArquivoTeste() {
  const fs = await import('node:fs/promises');
  try {
    const dados = JSON.parse(await fs.readFile(process.env.LM3D_PEDIDOS_ARQUIVO, 'utf8'));
    return Array.isArray(dados) ? dados : [];
  } catch { return []; }
}
// Cache curto opcional (só o Balanço do painel usa): listar+ler todos os
// pedidos a cada abertura gastava 1 operação simples por pedido.
const cachePedidos = new Map(); // limite -> { registros, expiraEm }

export async function lerRegistrosPedidos(limite = 200, opcoes = {}) {
  if (process.env.LM3D_PEDIDOS_ARQUIVO) return lerPedidosArquivoTeste();
  if (!blobConfigurado()) return [];
  const cacheMs = Number(opcoes.cacheSegundos || 0) * 1000;
  if (cacheMs > 0) {
    const emCache = cachePedidos.get(limite);
    if (emCache && Date.now() < emCache.expiraEm) return structuredClone(emCache.registros);
  }
  const { list, get } = await import('@vercel/blob');
  const { blobs } = await list({ prefix: 'pedidos/', limit: limite });
  const registros = [];
  for (const b of blobs) {
    try {
      const r = await get(b.pathname, { access: 'private', useCache: false });
      if (r?.statusCode === 200 && r.stream) {
        registros.push(JSON.parse(await new Response(r.stream).text()));
      }
    } catch (e) { console.error('ler pedido falhou:', b.pathname, e?.message); }
  }
  if (cacheMs > 0) {
    cachePedidos.set(limite, { registros: structuredClone(registros), expiraEm: Date.now() + cacheMs });
  }
  return registros;
}
// Um registro só, pelo código do pedido (null se não existe).
export async function lerRegistroPedido(pedido) {
  if (process.env.LM3D_PEDIDOS_ARQUIVO) {
    const registros = await lerPedidosArquivoTeste();
    return registros.find(r => r.pedido === pedido) || null;
  }
  if (!blobConfigurado()) return null;
  try {
    const buf = await lerArquivoFonte(`pedidos/${pedido}.json`, { semCache: true });
    return buf ? JSON.parse(buf.toString('utf8')) : null;
  } catch { return null; }
}
export async function registrarPedido(pedido, dados) {
  cachePedidos.clear();
  try {
    if (process.env.LM3D_PEDIDOS_ARQUIVO) {
      const fs = await import('node:fs/promises');
      const registros = await lerPedidosArquivoTeste();
      const i = registros.findIndex(r => r.pedido === pedido);
      if (i >= 0) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(dados.email || '')) && registros[i].email) {
          dados = { ...dados, email: registros[i].email };
        }
        registros[i] = { ...registros[i], ...dados };
      }
      else registros.push(dados);
      await fs.writeFile(process.env.LM3D_PEDIDOS_ARQUIVO, JSON.stringify(registros, null, 2), 'utf8');
      return;
    }
    if (!blobConfigurado()) return;
    let existente = {};
    try {
      const buf = await lerArquivoFonte(`pedidos/${pedido}.json`, { semCache: true });
      if (buf) existente = JSON.parse(buf.toString('utf8')) || {};
    } catch { /* sem registro anterior */ }
    // E-mail vazio/inválido nunca apaga um e-mail bom já gravado
    // (ex.: checkout logado gravou, webhook do Pix veio sem e-mail).
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(dados.email || '')) && existente.email) {
      dados = { ...dados, email: existente.email };
    }
    const { put } = await import('@vercel/blob');
    await put(`pedidos/${pedido}.json`, JSON.stringify({ ...existente, ...dados }, null, 2), {
      access: 'private', allowOverwrite: true, contentType: 'application/json',
      cacheControlMaxAge: 60,
    });
  } catch (e) {
    console.error('registrarPedido falhou:', e?.message);
  }
}

export async function lerArquivoFonte(pathname, opcoes = {}) {
  const { get } = await import('@vercel/blob');
  // semCache: ignora o cache CDN do Blob e lê a versão mais recente da
  // origem. Essencial pra arquivos sobrescritos no mesmo caminho
  // (catálogo/pedidos): sem isso, reordenar no painel "não ficava",
  // porque cada leitura devolvia a ordem antiga em cache.
  const resultado = await get(pathname, {
    access: 'private',
    ...(opcoes.semCache ? { useCache: false } : {}),
  });
  if (!resultado || resultado.statusCode !== 200 || !resultado.stream) return null;
  return Buffer.from(await new Response(resultado.stream).arrayBuffer());
}

export async function gravarArquivoPrivado(pathname, conteudo, contentType) {
  const { put } = await import('@vercel/blob');
  return put(pathname, conteudo, {
    access: 'private', allowOverwrite: true, contentType,
  });
}

// ---------- marca digital no 3MF (zip) ----------
// Copia as entradas comprimidas sem descomprimir a geometria (467 MB abertos);
// só reescreve [Content_Types].xml, 3D/3dmodel.model e adiciona a licença.
const CRC_TABELA = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function textoLicenca({ comprador, email, produtoNome, codigo, data }) {
  return [
    'LICENÇA DE USO — LM3D (@leomaker3d)',
    '',
    `Produto: ${produtoNome}`,
    `Comprador licenciado: ${comprador}${email ? ' <' + email + '>' : ''}`,
    `Data da compra: ${data}`,
    `Código de identificação desta cópia: ${codigo}`,
    '',
    '✅ Pode vender à vontade a peça impressa.',
    '🚫 O arquivo digital NÃO pode ser repassado, compartilhado, revendido nem redistribuído.',
    '⚠️ Esta cópia é marcada digitalmente com a identificação do comprador.',
    '   Vazamento ou repasse do arquivo implica em processos judiciais.',
    '',
  ].join('\n');
}

function marcarModeloXml(xml, { comprador, email, produtoNome, codigo, data }) {
  const campos = {
    Title: `${produtoNome} — LM3D`,
    Description: `Cópia licenciada para ${comprador}${email ? ' <' + email + '>' : ''}. Código ${codigo}.`,
    Copyright: 'LM3D (@leomaker3d)',
    License: 'Pode vender a peça impressa. Arquivo digital não pode ser repassado/compartilhado/revendido. Cópia marcada digitalmente; vazamento implica em processos judiciais.',
    Designer: 'Leonardo Oliveira — LM3D',
    'LM3D:LicensedBuyer': `${comprador}${email ? ' <' + email + '>' : ''}`,
    'LM3D:LicenseCode': codigo,
    'LM3D:SaleDate': data,
  };
  for (const [nome, valor] of Object.entries(campos)) {
    const tag = `<metadata name="${nome}">${escXml(valor)}</metadata>`;
    const re = new RegExp(`<metadata name="${nome.replace(/[:]/g, '\\:')}">[^<]*</metadata>`);
    if (re.test(xml)) xml = xml.replace(re, tag);
    else xml = xml.replace('<resources>', ` ${tag}\n <resources>`);
  }
  return xml;
}

export function marcar3mf(fonte, info) {
  // acha o fim do diretório central (EOCD)
  let eocd = -1;
  for (let i = fonte.length - 22; i >= Math.max(0, fonte.length - 22 - 65536); i--) {
    if (fonte.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('arquivo 3MF inválido (sem diretório zip)');
  const totalEntradas = fonte.readUInt16LE(eocd + 10);
  let pos = fonte.readUInt32LE(eocd + 16);

  const entradas = [];
  for (let n = 0; n < totalEntradas; n++) {
    if (fonte.readUInt32LE(pos) !== 0x02014b50) throw new Error('diretório zip corrompido');
    const nomeLen = fonte.readUInt16LE(pos + 28);
    const extraLen = fonte.readUInt16LE(pos + 30);
    const comentarioLen = fonte.readUInt16LE(pos + 32);
    const nome = fonte.toString('utf8', pos + 46, pos + 46 + nomeLen);
    const metodo = fonte.readUInt16LE(pos + 10);
    const crc = fonte.readUInt32LE(pos + 16);
    const tamComprimido = fonte.readUInt32LE(pos + 20);
    const tamOriginal = fonte.readUInt32LE(pos + 24);
    const offsetLocal = fonte.readUInt32LE(pos + 42);
    // início dos dados comprimidos no cabeçalho local
    const nomeLenLocal = fonte.readUInt16LE(offsetLocal + 26);
    const extraLenLocal = fonte.readUInt16LE(offsetLocal + 28);
    const inicioDados = offsetLocal + 30 + nomeLenLocal + extraLenLocal;
    entradas.push({
      nome, metodo, crc, tamComprimido, tamOriginal,
      hora: fonte.readUInt16LE(pos + 12), dataDos: fonte.readUInt16LE(pos + 14),
      attrsExternos: fonte.readUInt32LE(pos + 38),
      dadosComprimidos: fonte.subarray(inicioDados, inicioDados + tamComprimido),
    });
    pos += 46 + nomeLen + extraLen + comentarioLen;
  }

  const descomprimir = e => e.metodo === 8
    ? zlib.inflateRawSync(e.dadosComprimidos)
    : Buffer.from(e.dadosComprimidos);

  const licencaNome = 'Metadata/LICENCA-LM3D.txt';
  const saida = [];
  for (const e of entradas) {
    if (e.nome === licencaNome) continue; // recoloca no fim, atualizada
    if (e.nome === '[Content_Types].xml') {
      let xml = descomprimir(e).toString('utf8');
      if (!/Extension="txt"/.test(xml)) {
        xml = xml.replace('</Types>',
          ' <Default Extension="txt" ContentType="text/plain"/>\n</Types>');
      }
      saida.push({ nome: e.nome, conteudo: Buffer.from(xml, 'utf8'), hora: e.hora, dataDos: e.dataDos });
    } else if (e.nome === '3D/3dmodel.model') {
      const xml = marcarModeloXml(descomprimir(e).toString('utf8'), info);
      saida.push({ nome: e.nome, conteudo: Buffer.from(xml, 'utf8'), hora: e.hora, dataDos: e.dataDos });
    } else {
      saida.push(e); // intacta: copia comprimida, geometria sem tocar
    }
  }
  saida.push({ nome: licencaNome, conteudo: Buffer.from(textoLicenca(info), 'utf8') });

  const partes = [];
  const central = [];
  let offset = 0;
  for (const e of saida) {
    let metodo, crc, tamOriginal, dados;
    if (e.conteudo) {
      metodo = 8;
      crc = crc32(e.conteudo);
      tamOriginal = e.conteudo.length;
      dados = zlib.deflateRawSync(e.conteudo, { level: 6 });
    } else {
      ({ metodo, crc, tamOriginal } = e);
      dados = e.dadosComprimidos;
    }
    const nomeBuf = Buffer.from(e.nome, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    local.writeUInt16LE(metodo, 8);
    local.writeUInt16LE(e.hora || 0, 10);
    local.writeUInt16LE(e.dataDos || 0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(tamOriginal, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nomeBuf, dados);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(metodo, 10);
    cen.writeUInt16LE(e.hora || 0, 12);
    cen.writeUInt16LE(e.dataDos || 0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(dados.length, 20);
    cen.writeUInt32LE(tamOriginal, 24);
    cen.writeUInt16LE(nomeBuf.length, 28);
    cen.writeUInt32LE(e.attrsExternos || 0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nomeBuf);
    offset += 30 + nomeBuf.length + dados.length;
  }
  const centralBuf = Buffer.concat(central);
  const comentario = Buffer.from(
    `LM3D ${info.codigo} - copia licenciada para ${info.comprador}${info.email ? ' <' + info.email + '>' : ''} em ${info.data}. Arquivo marcado digitalmente; nao repassar.`,
    'utf8').subarray(0, 500);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(saida.length, 8);
  fim.writeUInt16LE(saida.length, 10);
  fim.writeUInt32LE(centralBuf.length, 12);
  fim.writeUInt32LE(offset, 16);
  fim.writeUInt16LE(comentario.length, 20);
  return Buffer.concat([...partes, centralBuf, fim, comentario]);
}

// Arquivo que não é 3MF (ex.: STL solto): entrega num ZIP com a licença
// identificada junto, já que não dá pra marcar dentro do STL.
export function zipComLicenca(nomeArquivo, conteudo, info) {
  const entradas = [
    { nome: nomeArquivo, conteudo },
    { nome: 'LICENCA-LM3D.txt', conteudo: Buffer.from(textoLicenca(info), 'utf8') },
  ];
  const partes = [], central = [];
  let offset = 0;
  for (const e of entradas) {
    const nomeBuf = Buffer.from(e.nome, 'utf8');
    const crc = crc32(e.conteudo);
    const dados = zlib.deflateRawSync(e.conteudo, { level: 6 });
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(e.conteudo.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    partes.push(local, nomeBuf, dados);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(dados.length, 20);
    cen.writeUInt32LE(e.conteudo.length, 24);
    cen.writeUInt16LE(nomeBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nomeBuf);
    offset += 30 + nomeBuf.length + dados.length;
  }
  const centralBuf = Buffer.concat(central);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(centralBuf.length, 12);
  fim.writeUInt32LE(offset, 16);
  return Buffer.concat([...partes, centralBuf, fim]);
}


// ---------- métricas do site (sem dados pessoais) ----------
// Contadores agregados por dia (America/Sao_Paulo) no Blob privado:
// metricas/dia-AAAA-MM-DD.json {dia, visitas, eventos:{...}, produtos:{id:{...}}}
// Nada de IP, e-mail ou identificação: só contagem.
export function diaSaoPaulo(data = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(data);
  const v = Object.fromEntries(partes.map(x => [x.type, x.value]));
  return `${v.year}-${v.month}-${v.day}`;
}
export const EVENTOS_METRICA = ['visita', 'clique_produto', 'adicionar_carrinho', 'checkout', 'whatsapp', 'makerworld'];

// ---------- origem das visitas/vendas (rastreamento de canal) ----------
// O front manda o canal já resolvido (UTM ou referrer, guardado por 30
// dias no navegador); aqui só normaliza/valida pra não gravar lixo nem
// dado pessoal. Canal = "fonte" ou "fonte/meio" (ex.: instagram/bio).
const ROTULO_ORIGEM = {
  instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp',
  makerworld: 'MakerWorld', google: 'Google', youtube: 'YouTube',
  tiktok: 'TikTok', pinterest: 'Pinterest', direto: 'Direto',
  'sem-origem': 'Sem origem (antes do rastreamento)',
};
const ROTULO_MEIO = {
  bio: 'bio', story: 'story', reel: 'reel', grupos: 'grupos',
  mensagem: 'mensagem', modelo: 'modelo', anuncio: 'anúncio',
};
function slugOrigem(v, max = 40) {
  return String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
}
// Aceita string ("instagram/bio") ou objeto {canal, campanha} /
// {source, medium, campaign}. Devolve {canal, campanha?} ou null.
export function normalizarOrigem(bruto) {
  let canal = '', campanha = '';
  if (typeof bruto === 'string') canal = bruto;
  else if (bruto && typeof bruto === 'object') {
    canal = bruto.canal || [bruto.source, bruto.medium].filter(Boolean).join('/');
    campanha = bruto.campanha || bruto.campaign || '';
  }
  const partes = String(canal).split('/').map(p => slugOrigem(p)).filter(Boolean).slice(0, 2);
  if (!partes.length || partes[0].length < 2) return null;
  // domínio de referrer vira o nome do site (ex.: l.instagram.com -> instagram)
  partes[0] = partes[0].replace(/^(?:www|l|m|lm)\./, '').replace(/\.(com|com\.br|net|org|io|me)$/, '');
  if (partes[0] === 'wa') partes[0] = 'whatsapp';
  if (partes[0] === 'fb') partes[0] = 'facebook';
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(partes[0])) return null;
  const saida = { canal: partes.join('/') };
  const camp = slugOrigem(campanha, 60);
  if (camp) saida.campanha = camp;
  return saida;
}
export function rotuloOrigem(canal) {
  const [fonte, meio] = String(canal || 'sem-origem').split('/');
  const nome = ROTULO_ORIGEM[fonte] || fonte;
  return meio ? nome + ' — ' + (ROTULO_MEIO[meio] || meio) : nome;
}

// Métricas agrupadas em memória: antes, cada evento fazia get+put no Blob
// (a leitura conta no limite gratuito de operações simples). Agora os
// eventos viram deltas nesta instância e são gravados em lote (a cada 10
// eventos ou 20s, no próximo evento). Antes de gravar, relê o arquivo do
// dia e SOMA os deltas, para não sobrescrever contagens de outra
// instância com dado velho — a janela de corrida fica igual à de antes
// (só durante o próprio flush). Se a instância for reciclada antes do
// flush, perdem-se no máximo os últimos segundos de contagem do Balanço
// (sem impacto em venda/download). O Balanço pode atrasar um pouquinho.
const METRICA_FLUSH_EVENTOS = 10;
const METRICA_FLUSH_MS = 20_000;
const filaMetricas = new Map(); // dia -> { visitas, eventos:{}, produtos:{}, origens:{}, pendentes, ultimoFlush }
let cacheMetricas = null; // { dias, expiraEm } — leitura do Balanço
let flushMetricasEmCurso = Promise.resolve();

function somarDeltaMetrica(alvo, delta) {
  alvo.eventos = alvo.eventos || {};
  alvo.produtos = alvo.produtos || {};
  alvo.origens = alvo.origens || {};
  alvo.visitas = (Number(alvo.visitas) || 0) + (delta.visitas || 0);
  for (const [evento, qtd] of Object.entries(delta.eventos)) {
    alvo.eventos[evento] = (Number(alvo.eventos[evento]) || 0) + qtd;
  }
  for (const [produtoId, eventos] of Object.entries(delta.produtos)) {
    const prod = alvo.produtos[produtoId] || {};
    for (const [evento, qtd] of Object.entries(eventos)) {
      prod[evento] = (Number(prod[evento]) || 0) + qtd;
    }
    alvo.produtos[produtoId] = prod;
  }
  for (const [canal, qtd] of Object.entries(delta.origens || {})) {
    alvo.origens[canal] = (Number(alvo.origens[canal]) || 0) + qtd;
  }
  return alvo;
}

async function gravarFilaMetricas(dia) {
  const fila = filaMetricas.get(dia);
  if (!fila || fila.pendentes === 0) return;
  // Snapshot do que será gravado; eventos que chegarem durante o flush
  // ficam na fila para o próximo lote.
  const delta = {
    visitas: fila.visitas,
    eventos: { ...fila.eventos },
    produtos: structuredClone(fila.produtos),
    origens: { ...(fila.origens || {}) },
    pendentes: fila.pendentes,
  };
  const caminho = `metricas/dia-${dia}.json`;
  let atual = { dia, visitas: 0, eventos: {}, produtos: {}, origens: {} };
  try {
    const buf = await lerArquivoFonte(caminho, { semCache: true });
    if (buf) atual = { ...atual, ...JSON.parse(buf.toString('utf8')) };
  } catch { /* dia novo */ }
  somarDeltaMetrica(atual, delta);
  atual.atualizadoEm = new Date().toISOString();
  const { put } = await import('@vercel/blob');
  await put(caminho, JSON.stringify(atual), {
    access: 'private', allowOverwrite: true, contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
  // Desconta só o snapshot gravado, preservando o que chegou no meio.
  fila.visitas -= delta.visitas;
  for (const [evento, qtd] of Object.entries(delta.eventos)) fila.eventos[evento] -= qtd;
  for (const [produtoId, eventos] of Object.entries(delta.produtos)) {
    for (const [evento, qtd] of Object.entries(eventos)) fila.produtos[produtoId][evento] -= qtd;
  }
  fila.origens = fila.origens || {};
  for (const [canal, qtd] of Object.entries(delta.origens || {})) fila.origens[canal] -= qtd;
  fila.pendentes -= delta.pendentes;
  fila.ultimoFlush = Date.now();
  cacheMetricas = null;
}

export async function registrarMetrica(evento, produtoId = '', origemBruta = null) {
  if (!EVENTOS_METRICA.includes(evento) || !blobConfigurado()) return false;
  const dia = diaSaoPaulo();
  let fila = filaMetricas.get(dia);
  if (!fila) {
    fila = { visitas: 0, eventos: {}, produtos: {}, origens: {}, pendentes: 0, ultimoFlush: Date.now() };
    filaMetricas.set(dia, fila);
  }
  const delta = { visitas: evento === 'visita' ? 1 : 0, eventos: { [evento]: 1 }, produtos: {}, origens: {} };
  // visita por canal: mesmo lote agrupado das métricas, sem custo extra
  if (evento === 'visita') {
    const origem = normalizarOrigem(origemBruta);
    if (origem) delta.origens[origem.canal] = 1;
  }
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(produtoId || ''))) {
    delta.produtos[produtoId] = { [evento]: 1 };
  }
  somarDeltaMetrica(fila, delta);
  fila.pendentes += 1;
  if (fila.pendentes >= METRICA_FLUSH_EVENTOS || Date.now() - fila.ultimoFlush >= METRICA_FLUSH_MS) {
    // Serializa os flushes desta instância; falha mantém a fila para retry.
    flushMetricasEmCurso = flushMetricasEmCurso
      .then(() => gravarFilaMetricas(dia))
      .catch(e => console.error('flush de métricas falhou:', e?.message));
    await flushMetricasEmCurso;
  }
  return true;
}
export async function lerMetricas() {
  if (process.env.LM3D_METRICAS_ARQUIVO) {
    try {
      const fs = await import('node:fs/promises');
      const dados = JSON.parse(await fs.readFile(process.env.LM3D_METRICAS_ARQUIVO, 'utf8'));
      return Array.isArray(dados) ? dados : [];
    } catch { return []; }
  }
  if (!blobConfigurado()) return [];
  // Cache de 60s: só o Balanço lê isto, e cada dia era 1 operação simples.
  if (cacheMetricas && Date.now() < cacheMetricas.expiraEm) {
    return structuredClone(cacheMetricas.dias);
  }
  const { list, get } = await import('@vercel/blob');
  const { blobs } = await list({ prefix: 'metricas/dia-', limit: 400 });
  const dias = [];
  for (const b of blobs) {
    try {
      const r = await get(b.pathname, { access: 'private', useCache: false });
      if (r?.statusCode === 200 && r.stream) dias.push(JSON.parse(await new Response(r.stream).text()));
    } catch (e) { console.error('ler métrica falhou:', b.pathname, e?.message); }
  }
  const ordenados = dias.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d?.dia || '')))
    .sort((a, b) => a.dia.localeCompare(b.dia));
  cacheMetricas = { dias: structuredClone(ordenados), expiraEm: Date.now() + 60_000 };
  return ordenados;
}

// ---------- arquivos entregues (prova social da vitrine) ----------
// Contador agregado em metricas/arquivos-entregues.json, incrementado
// quando um pedido aprova (webhook/página de retorno). A vitrine lê com
// cache de 10 min — nada de varrer pedidos a cada visita (limite Blob).
// Na primeira leitura sem o arquivo, faz UMA varredura dos registros
// pra semear o número real e grava o contador.
const CAMINHO_ENTREGUES = 'metricas/arquivos-entregues.json';
let cacheEntregues = null; // { total, expiraEm }

export async function lerArquivosEntregues() {
  if (process.env.LM3D_PEDIDOS_ARQUIVO) {
    const registros = await lerRegistrosPedidos();
    return registros.filter(r => r.status === 'approved')
      .reduce((s, r) => s + (Array.isArray(r.produtos) ? r.produtos.length : 0), 0);
  }
  if (!blobConfigurado()) return 0;
  if (cacheEntregues && Date.now() < cacheEntregues.expiraEm) return cacheEntregues.total;
  let total = 0;
  try {
    const buf = await lerArquivoFonte(CAMINHO_ENTREGUES, { semCache: true });
    if (buf) {
      total = Number(JSON.parse(buf.toString('utf8'))?.total) || 0;
    } else {
      const registros = await lerRegistrosPedidos(1000);
      total = registros.filter(r => r.status === 'approved')
        .reduce((s, r) => s + (Array.isArray(r.produtos) ? r.produtos.length : 0), 0);
      await gravarArquivoPrivado(CAMINHO_ENTREGUES,
        JSON.stringify({ total, ultimosPedidos: [], atualizadoEm: new Date().toISOString() }),
        'application/json');
    }
  } catch (e) {
    console.error('lerArquivosEntregues falhou:', e?.message);
  }
  cacheEntregues = { total, expiraEm: Date.now() + 10 * 60 * 1000 };
  return total;
}

// Incrementa uma vez por pedido aprovado (ultimosPedidos segura a
// duplicação webhook x página de retorno). Melhor esforço: nunca trava
// venda/download.
export async function registrarArquivosEntregues(pedido, quantidade) {
  try {
    if (!blobConfigurado() || process.env.LM3D_PEDIDOS_ARQUIVO) return;
    let dados = { total: 0, ultimosPedidos: [] };
    const buf = await lerArquivoFonte(CAMINHO_ENTREGUES, { semCache: true });
    if (buf) dados = { ...dados, ...JSON.parse(buf.toString('utf8')) };
    else dados.total = await lerArquivosEntregues();
    dados.ultimosPedidos = Array.isArray(dados.ultimosPedidos) ? dados.ultimosPedidos : [];
    if (dados.ultimosPedidos.includes(pedido)) return;
    dados.total = (Number(dados.total) || 0) + Math.max(0, Number(quantidade) || 0);
    dados.ultimosPedidos = [...dados.ultimosPedidos, pedido].slice(-200);
    dados.atualizadoEm = new Date().toISOString();
    await gravarArquivoPrivado(CAMINHO_ENTREGUES, JSON.stringify(dados), 'application/json');
    cacheEntregues = { total: dados.total, expiraEm: Date.now() + 10 * 60 * 1000 };
  } catch (e) {
    console.error('registrarArquivosEntregues falhou:', e?.message);
  }
}
