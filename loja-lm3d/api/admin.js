// Painel administrativo da Loja LM3D (usado pelo /admin.html).
// Login com a senha ADMIN_SECRET -> cookie de sessão assinado (HttpOnly).
// Todas as ações de escrita exigem sessão válida. A senha nunca é
// devolvida nem fica salva no navegador.
import {
  lerCatalogo, salvarCatalogo, produtosOrdenados, blobConfigurado,
  senhaAdminOk, criarSessaoAdmin, sessaoAdminOk, cookieSessaoAdmin,
  gravarArquivoPrivado, lerCorpo, json,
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
export const _teste = { montarProduto, SLUG_OK, ARQUIVO_OK };
