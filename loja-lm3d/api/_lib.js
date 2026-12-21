// Loja LM3D — biblioteca compartilhada das funções serverless.
// O Access Token do Mercado Pago vive SÓ na variável de ambiente
// MP_ACCESS_TOKEN da Vercel. Nunca coloque token neste arquivo.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const PRODUTOS = {
  diorama: {
    nome: 'Diorama Palmeiras (STL/3MF)',
    preco: 39.90,
    arquivo: 'arquivos/DIORAMA-PALMEIRAS.3mf',
    download: 'DIORAMA-PALMEIRAS.3mf',
    codigo: 'DIORAMA',
  },
  jesus: {
    nome: 'Jesus Maneiro (STL/3MF)',
    preco: 29.90,
    arquivo: 'arquivos/JESUS-MANEIRO.3mf',
    download: 'JESUS-MANEIRO.3mf',
    codigo: 'JESUS',
  },
};

export const SITE_URL = (process.env.SITE_URL || 'https://loja-lm3d.vercel.app').replace(/\/$/, '');

export function mpToken() {
  return process.env.MP_ACCESS_TOKEN || '';
}
export function blobConfigurado() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}
export function json(res, status, obj) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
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
function iguais(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// external_reference: LM3D.<pedido>.<produtos>.<assinatura>
export function montarExternalReference(pedido, ids) {
  const totalCentavos = ids.reduce((s, id) => s + Math.round(PRODUTOS[id].preco * 100), 0);
  const base = `LM3D.${pedido}.${ids.join('_')}`;
  return `${base}.${assinar(base + '.' + totalCentavos, 24)}`;
}
export function lerExternalReference(ref) {
  const partes = String(ref || '').split('.');
  if (partes.length !== 4 || partes[0] !== 'LM3D') return null;
  const [, pedido, produtos, assinatura] = partes;
  const ids = produtos.split('_').filter(Boolean);
  if (!ids.length || ids.some(id => !PRODUTOS[id])) return null;
  const totalCentavos = ids.reduce((s, id) => s + Math.round(PRODUTOS[id].preco * 100), 0);
  const esperado = assinar(`LM3D.${pedido}.${produtos}.${totalCentavos}`, 24);
  if (!iguais(assinatura, esperado)) return null;
  return { pedido, ids, total: totalCentavos / 100 };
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
    if (!dados.p || !PRODUTOS[dados.prod]) return null;
    if (dados.exp < Math.floor(Date.now() / 1000)) return { expirado: true };
    return dados;
  } catch { return null; }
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
  const { status, corpo } = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`);
  if (status !== 200 || !corpo) return null;
  return corpo;
}

// Confere pagamento de verdade na API: status, assinatura do pedido e valor.
export function conferirPagamento(pagamento) {
  if (!pagamento) return { ok: false, motivo: 'pagamento não encontrado' };
  const pedido = lerExternalReference(pagamento.external_reference);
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
  const email = (p.email || '').trim();
  return { nome: nome || 'Comprador LM3D', email };
}

// ---------- Vercel Blob (privado) ----------
export async function registrarPedido(pedido, dados) {
  if (!blobConfigurado()) return;
  try {
    const { put } = await import('@vercel/blob');
    await put(`pedidos/${pedido}.json`, JSON.stringify(dados, null, 2), {
      access: 'private', allowOverwrite: true, contentType: 'application/json',
    });
  } catch (e) {
    console.error('registrarPedido falhou:', e?.message);
  }
}

export async function lerArquivoFonte(pathname) {
  const { get } = await import('@vercel/blob');
  const resultado = await get(pathname, { access: 'private' });
  if (!resultado || resultado.statusCode !== 200 || !resultado.stream) return null;
  return Buffer.from(await new Response(resultado.stream).arrayBuffer());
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
