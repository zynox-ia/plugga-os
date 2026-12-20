/**
 * Planilha .xlsx mínima, sem biblioteca: um pacote ZIP (sem compressão) com as partes do Office Open XML.
 * Cada aba é uma tabela de textos; serve para exportar dados que a pessoa vai abrir no Excel.
 */

export type AbaDaPlanilha = { nome: string; linhas: string[][] };

const codificador = new TextEncoder();

const tabelaCrc = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (tabelaCrc[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Caracteres de controle (exceto tab, LF e CR) não existem em XML 1.0. */
const ehControleInvalido = (codigo: number) => codigo < 0x20 && codigo !== 0x09 && codigo !== 0x0a && codigo !== 0x0d;

const escaparXml = (texto: string) => [...texto].filter((letra) => !ehControleInvalido(letra.codePointAt(0) ?? 0)).join("")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A, B, … Z, AA, AB… */
function letraDaColuna(indice: number): string {
  let letra = "";
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) letra = String.fromCharCode(65 + ((n - 1) % 26)) + letra;
  return letra;
}

/** O Excel recusa nomes de aba com `[]:*?/\` ou com mais de 31 caracteres. */
const nomeDeAba = (nome: string, indice: number) => nome.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || `Aba ${indice + 1}`;

function xmlDaAba(linhas: string[][]): string {
  const corpo = linhas.map((linha, indiceDaLinha) => {
    const celulas = linha.map((valor, indiceDaColuna) => valor === ""
      ? ""
      : `<c r="${letraDaColuna(indiceDaColuna)}${indiceDaLinha + 1}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`).join("");
    return `<row r="${indiceDaLinha + 1}">${celulas}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="8" width="28" customWidth="1"/></cols><sheetData>${corpo}</sheetData></worksheet>`;
}

type ParteDoPacote = { caminho: string; bytes: Uint8Array };

function empacotar(partes: ParteDoPacote[]): Uint8Array {
  const locais: Uint8Array[] = [];
  const centrais: Uint8Array[] = [];
  let posicao = 0;
  for (const parte of partes) {
    const nome = codificador.encode(parte.caminho);
    const crc = crc32(parte.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
    local.setUint16(10, 0, true); local.setUint16(12, 0x21, true); local.setUint32(14, crc, true);
    local.setUint32(18, parte.bytes.length, true); local.setUint32(22, parte.bytes.length, true); local.setUint16(26, nome.length, true); local.setUint16(28, 0, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true); central.setUint16(12, 0, true); central.setUint16(14, 0x21, true); central.setUint32(16, crc, true);
    central.setUint32(20, parte.bytes.length, true); central.setUint32(24, parte.bytes.length, true); central.setUint16(28, nome.length, true);
    central.setUint32(42, posicao, true);
    locais.push(new Uint8Array(local.buffer), nome, parte.bytes);
    centrais.push(new Uint8Array(central.buffer), nome);
    posicao += 30 + nome.length + parte.bytes.length;
  }
  const tamanhoDoDiretorio = centrais.reduce((soma, trecho) => soma + trecho.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, partes.length, true); fim.setUint16(10, partes.length, true);
  fim.setUint32(12, tamanhoDoDiretorio, true); fim.setUint32(16, posicao, true);
  const trechos = [...locais, ...centrais, new Uint8Array(fim.buffer)];
  const arquivo = new Uint8Array(trechos.reduce((soma, trecho) => soma + trecho.length, 0));
  let deslocamento = 0;
  for (const trecho of trechos) { arquivo.set(trecho, deslocamento); deslocamento += trecho.length; }
  return arquivo;
}

/** Bytes do .xlsx com uma aba por item de `abas`. */
export function bytesDaPlanilha(abas: AbaDaPlanilha[]): Uint8Array {
  const lista = abas.length > 0 ? abas : [{ nome: "Dados", linhas: [] }];
  const cabecalho = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const partes: ParteDoPacote[] = [
    { caminho: "[Content_Types].xml", texto: `${cabecalho}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${lista.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { caminho: "_rels/.rels", texto: `${cabecalho}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { caminho: "xl/workbook.xml", texto: `${cabecalho}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${lista.map((aba, i) => `<sheet name="${escaparXml(nomeDeAba(aba.nome, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { caminho: "xl/_rels/workbook.xml.rels", texto: `${cabecalho}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lista.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` },
    ...lista.map((aba, i) => ({ caminho: `xl/worksheets/sheet${i + 1}.xml`, texto: xmlDaAba(aba.linhas) })),
  ].map(({ caminho, texto }) => ({ caminho, bytes: codificador.encode(texto) }));
  return empacotar(partes);
}

export const TIPO_DO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function planilhaXlsx(abas: AbaDaPlanilha[]): Blob {
  const bytes = bytesDaPlanilha(abas);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: TIPO_DO_XLSX });
}
