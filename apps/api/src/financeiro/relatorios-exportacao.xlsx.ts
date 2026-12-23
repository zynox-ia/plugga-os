import { Readable, Writable } from "node:stream";

import { pareceFormula, type BaseDoRelatorio } from "@plugga/shared";

import { COLUNAS_DA_EXPORTACAO, type LancamentoExportado } from "./relatorios-exportacao.rules";
import { escreverZip } from "./zip-armazenado";

/**
 * O Excel dos Relatórios (Figma 07I): uma aba "Lançamentos" com as mesmas colunas do CSV, sem biblioteca (um .xlsx é um zip de
 * XML; o zip é o do Financeiro, `zip-armazenado`). A data na base vai como DATA do Excel (mm/aaaa na Competência) e o valor como
 * NÚMERO, para a planilha filtrar e somar. Texto vai sempre como texto (`inlineStr`): nada do que a pessoa digitou vira fórmula,
 * e o que começa com `= + - @` leva também `quotePrefix`, para continuar texto se for editado.
 */

/** Os estilos da planilha, na ordem de `cellXfs`. */
const ESTILO = { normal: 0, cabecalho: 1, data: 2, mes: 3, valor: 4, textoComApostrofo: 5 } as const;

const CABECALHO_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const LARGURAS = [13, 10, 14, 44, 14, 28, 30, 34, 28, 24, 18, 16];

/** Letras das colunas: A, B, … Z, AA. */
function letraDaColuna(indice: number): string {
  let letra = "";
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) letra = String.fromCharCode(65 + ((n - 1) % 26)) + letra;
  return letra;
}

/** Caracteres de controle (menos tab, LF e CR) não existem em XML 1.0. */
// eslint-disable-next-line no-control-regex
const CONTROLE_INVALIDO = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const escaparXml = (texto: string): string =>
  texto.replace(CONTROLE_INVALIDO, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "2026-11-29" no número de dias do Excel (a partir de 30/12/1899). */
export function serialDoExcel(dia: string): number {
  return Math.round((Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, Number(dia.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

const texto = (ref: string, valor: string, estilo: number): string =>
  `<c r="${ref}" t="inlineStr"${estilo === ESTILO.normal ? "" : ` s="${estilo}"`}><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`;
const numero = (ref: string, valor: string | number, estilo: number): string => `<c r="${ref}" s="${estilo}"><v>${valor}</v></c>`;

function linhaDeCabecalho(): string {
  return `<row r="1">${COLUNAS_DA_EXPORTACAO.map((c, i) => texto(`${letraDaColuna(i)}1`, c, ESTILO.cabecalho)).join("")}</row>`;
}

function linhaDoLancamento(l: LancamentoExportado, linha: number, base: BaseDoRelatorio): string {
  const textos = [l.codigo, l.tipo, null, l.descricao, l.empresa, l.grupo, l.categoria, l.favorecido, l.projeto, l.conta, l.situacao];
  const celulas = textos.map((valor, i) => {
    const ref = `${letraDaColuna(i)}${linha}`;
    if (valor === null) return numero(ref, serialDoExcel(l.dia), base === "competencia" ? ESTILO.mes : ESTILO.data);
    if (valor === "") return "";
    return texto(ref, valor, pareceFormula(valor) ? ESTILO.textoComApostrofo : ESTILO.normal);
  });
  // O valor é decimal exato em texto ("-1234.50"): vai cru para o número da célula.
  celulas.push(numero(`${letraDaColuna(textos.length)}${linha}`, l.valor, ESTILO.valor));
  return `<row r="${linha}">${celulas.join("")}</row>`;
}

function xmlDaAba(linhas: readonly LancamentoExportado[], base: BaseDoRelatorio): string {
  const ultima = `${letraDaColuna(COLUNAS_DA_EXPORTACAO.length - 1)}${linhas.length + 1}`;
  const colunas = LARGURAS.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join("");
  return `${CABECALHO_XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${colunas}</cols><sheetData>${linhaDeCabecalho()}${linhas.map((l, i) => linhaDoLancamento(l, i + 2, base)).join("")}</sheetData>`
    + `<autoFilter ref="A1:${ultima}"/></worksheet>`;
}

const ESTILOS_XML = `${CABECALHO_XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
  + `<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="mm/yyyy"/></numFmts>`
  + `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
  + `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>`
  + `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>`
  + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
  + `<cellXfs count="6">`
  + `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`
  + `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`
  + `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
  + `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
  + `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
  + `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1"/>`
  + `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function partesDoPacote(linhas: readonly LancamentoExportado[], base: BaseDoRelatorio): [string, string][] {
  const tipo = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return [
    ["[Content_Types].xml", `${CABECALHO_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tipo}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/></Types>`],
    ["_rels/.rels", `${CABECALHO_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${CABECALHO_XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Lançamentos" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Lançamentos'!$A$1:$L$${linhas.length + 1}</definedName></definedNames></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${CABECALHO_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", ESTILOS_XML],
    ["xl/worksheets/sheet1.xml", xmlDaAba(linhas, base)],
  ];
}

/** Os bytes do .xlsx dos lançamentos; `agora` é a data gravada nas partes do zip. */
export async function xlsxDosLancamentos(linhas: readonly LancamentoExportado[], base: BaseDoRelatorio, agora: Date): Promise<Buffer> {
  const pedacos: Buffer[] = [];
  const destino = new Writable({ write(pedaco: Buffer, _codificacao, feito) { pedacos.push(pedaco); feito(); } });
  await escreverZip(destino, partesDoPacote(linhas, base).map(([nome, conteudo]) => ({ nome, data: agora, abrir: async () => Readable.from([Buffer.from(conteudo, "utf8")]) })));
  return Buffer.concat(pedacos);
}
