import { Readable, Writable } from "node:stream";
import { inflateRawSync } from "node:zlib";

import {
  LIMITE_DE_LINHAS_DA_IMPORTACAO,
  naturezasDeCategoria,
  type LinhaDaImportacao,
  type NaturezaDeCategoria,
  type TipoDeCategoria,
} from "@plugga/shared";

import { RequisicaoInvalida } from "../common/errors/dominio";
import { escreverZip } from "./zip-armazenado";

/**
 * A planilha do "Importar categorias" (08H/08I): leitura de XLSX e CSV sem biblioteca (o .xlsx é um zip de XML, lido com o
 * `zlib` do Node), o modelo para baixar e a conferência das linhas. Nada daqui é calculado: célula com fórmula entra como o
 * texto da fórmula.
 */

/** Cada XML de dentro do .xlsx, descomprimido, até aqui: barra zip bomba. */
const LIMITE_DO_XML = 20 * 1024 * 1024;
const COLUNAS = ["codigo", "nome", "grupo", "tipo", "natureza"] as const;
const OBRIGATORIAS = ["codigo", "nome", "grupo", "tipo"] as const;

const recusa = (problema: string) => new RequisicaoInvalida(problema, [{ campo: "arquivo", problema }]);
const semAcento = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- XLSX

function entradasDoZip(zip: Buffer): Map<string, () => string> {
  // O diretório central fica no fim; o registro final tem 22 bytes mais um comentário de até 64 KiB.
  let fim = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) if (zip.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw recusa("O arquivo não é um XLSX válido.");
  const entradas = new Map<string, () => string>();
  let p = zip.readUInt32LE(fim + 16);
  for (let n = 0; n < zip.readUInt16LE(fim + 10); n++) {
    if (p + 46 > zip.length || zip.readUInt32LE(p) !== 0x02014b50) throw recusa("O arquivo não é um XLSX válido.");
    const metodo = zip.readUInt16LE(p + 10);
    const comprimido = zip.readUInt32LE(p + 20);
    const tamanhoDoNome = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    const nome = zip.toString("utf8", p + 46, p + 46 + tamanhoDoNome);
    entradas.set(nome, () => {
      const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const dados = zip.subarray(inicio, inicio + comprimido);
      if (metodo === 0) return dados.toString("utf8");
      if (metodo !== 8) throw recusa("O arquivo não é um XLSX válido.");
      return inflateRawSync(dados, { maxOutputLength: LIMITE_DO_XML }).toString("utf8");
    });
    p += 46 + tamanhoDoNome + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return entradas;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const semEntidades = (v: string) => v.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
  e[0] !== "#" ? ENTIDADES[e]! : String.fromCodePoint(Math.min(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)), 0x10ffff)));
/** O texto de um nó de string do Excel: a junção dos `<t>`, sem a leitura fonética. */
const textoDosRuns = (xml: string) => semEntidades([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => m[1] ?? "").join(""));
const atributo = (atributos: string, nome: string) => new RegExp(`(?:^|\\s)${nome}="([^"]*)"`).exec(atributos)?.[1];

function colunaDaReferencia(ref: string): number {
  let n = 0;
  for (const letra of ref.replace(/\d+$/, "")) n = n * 26 + (letra.charCodeAt(0) - 64);
  return n - 1;
}

export type LinhaLida = { linha: number; celulas: string[] };

function lerXlsx(arquivo: Buffer): LinhaLida[] {
  const zip = entradasDoZip(arquivo);
  const xml = (nome: string) => zip.get(nome)?.();
  // A primeira aba na ordem da pasta de trabalho.
  const primeira = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(xml("xl/workbook.xml") ?? "")?.[1];
  const alvo = [...(xml("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b([^>]*)>/g)].map((m) => m[1]!)
    .find((a) => atributo(a, "Id") === primeira);
  const caminho = alvo ? atributo(alvo, "Target")! : "worksheets/sheet1.xml";
  const aba = xml(caminho.startsWith("/") ? caminho.slice(1) : `xl/${caminho}`);
  if (aba === undefined) throw recusa("O arquivo não é um XLSX válido.");
  const compartilhadas = [...(xml("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textoDosRuns(m[1] ?? ""));

  const linhas: LinhaLida[] = [];
  let anterior = 0;
  for (const linha of aba.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    anterior = Number(atributo(linha[1]!, "r") ?? anterior + 1);
    const celulas: string[] = [];
    let coluna = -1;
    for (const c of (linha[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = atributo(c[1]!, "r");
      coluna = ref ? colunaDaReferencia(ref) : coluna + 1;
      if (coluna >= 20) continue;
      const corpo = c[2] ?? "";
      const tipo = atributo(c[1]!, "t");
      const formula = /<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/.exec(corpo);
      const valor = semEntidades(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(corpo)?.[1] ?? "");
      celulas[coluna] = formula ? `=${semEntidades(formula[1] ?? "")}` : tipo === "s" ? compartilhadas[Number(valor)] ?? "" : tipo === "inlineStr" ? textoDosRuns(corpo) : valor;
    }
    linhas.push({ linha: anterior, celulas: Array.from(celulas, (v) => (v ?? "").trim()) });
    // O cabeçalho, as linhas e uma folga para linhas em branco: nada além disso é lido.
    if (linhas.length > LIMITE_DE_LINHAS_DA_IMPORTACAO * 2) break;
  }
  return linhas;
}

// ---------------------------------------------------------------- CSV

function lerCsv(arquivo: Buffer): LinhaLida[] {
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(arquivo);
  } catch {
    // O "CSV" do Excel em português sai em Windows-1252.
    texto = new TextDecoder("windows-1252").decode(arquivo);
  }
  if (texto.includes("\u0000")) throw recusa("Envie um arquivo XLSX ou CSV.");
  texto = texto.replace(/^\ufeff/, "");
  const cabecalho = texto.slice(0, texto.search(/[\r\n]|$/));
  const separador = [";", ",", "\t"].sort((a, b) => cabecalho.split(b).length - cabecalho.split(a).length)[0]!;
  const linhas: LinhaLida[] = [];
  let celulas: string[] = [];
  let campo = "";
  let aspas = false;
  let numero = 1;
  const fecharLinha = () => {
    celulas.push(campo.trim());
    linhas.push({ linha: numero++, celulas });
    celulas = [];
    campo = "";
  };
  for (let i = 0; i < texto.length && linhas.length <= LIMITE_DE_LINHAS_DA_IMPORTACAO * 2; i++) {
    const c = texto[i]!;
    if (aspas) {
      if (c !== "\"") campo += c;
      else if (texto[i + 1] === "\"") { campo += "\""; i++; }
      else aspas = false;
    } else if (c === "\"" && campo === "") aspas = true;
    else if (c === separador) { celulas.push(campo.trim()); campo = ""; }
    else if (c === "\n") fecharLinha();
    else if (c !== "\r") campo += c;
  }
  if (campo !== "" || celulas.length > 0) fecharLinha();
  return linhas;
}

// ---------------------------------------------------------------- linhas

export type LinhaDaPlanilha = { linha: number; codigo: string; nome: string; grupo: string; tipo: string; natureza: string };

/** As linhas preenchidas da planilha, pelo cabeçalho (em qualquer ordem). Recusa o arquivo sem as colunas ou grande demais. */
export function lerPlanilha(arquivo: Buffer): LinhaDaPlanilha[] {
  const ehZip = arquivo.length > 4 && arquivo.readUInt32LE(0) === 0x04034b50;
  let brutas: LinhaLida[];
  try {
    brutas = ehZip ? lerXlsx(arquivo) : lerCsv(arquivo);
  } catch (erro) {
    if (erro instanceof RequisicaoInvalida) throw erro;
    throw recusa("Não foi possível ler a planilha.");
  }
  const preenchidas = brutas.filter((l) => l.celulas.some((c) => c !== ""));
  const cabecalho = preenchidas[0]?.celulas.map(semAcento) ?? [];
  const indice = Object.fromEntries(COLUNAS.map((c) => [c, cabecalho.indexOf(c)])) as Record<(typeof COLUNAS)[number], number>;
  if (OBRIGATORIAS.some((c) => indice[c] < 0)) throw recusa("A primeira linha precisa ter as colunas Código, Nome, Grupo e Tipo. Use o modelo da planilha.");
  const linhas = preenchidas.slice(1).map((l) => ({
    linha: l.linha,
    ...(Object.fromEntries(COLUNAS.map((c) => [c, l.celulas[indice[c]] ?? ""])) as Record<(typeof COLUNAS)[number], string>),
  }));
  if (linhas.length === 0) throw recusa("A planilha não tem nenhuma linha depois do cabeçalho.");
  if (linhas.length > LIMITE_DE_LINHAS_DA_IMPORTACAO) throw recusa(`A planilha passa de ${LIMITE_DE_LINHAS_DA_IMPORTACAO} linhas. Divida o arquivo.`);
  return linhas;
}

// ---------------------------------------------------------------- conferência

const NATUREZAS = new Map<string, NaturezaDeCategoria>([
  ...naturezasDeCategoria.map((n) => [n as string, n] as const),
  ["telecomunicacoes", "telecom"], ["tarifa bancaria", "tarifa"],
]);
const CODIGO = /^\d\.\d{2}\.\d{2}$/;

export type PlanoDaEmpresa = {
  codigos: ReadonlySet<string>;
  grupos: readonly { codigo: string; nome: string; tipo: TipoDeCategoria }[];
};

/** A linha conferida: o que a tela mostra e, quando é nova, o que se grava. */
export type LinhaConferida = LinhaDaImportacao & { dados?: { codigo: string; nome: string; tipo: TipoDeCategoria; natureza: NaturezaDeCategoria; grupoNome: string } };

/** Cada linha contra o plano da empresa e contra o que veio antes na própria planilha. */
export function conferirPlanilha(linhas: readonly LinhaDaPlanilha[], plano: PlanoDaEmpresa): LinhaConferida[] {
  const vistos = new Set<string>();
  // Os grupos que a própria planilha abre: o primeiro nome e tipo de cada prefixo novo valem para o resto.
  const novos = new Map<string, { nome: string; tipo: TipoDeCategoria }>();
  return linhas.map((l): LinhaConferida => {
    const base = { linha: l.linha, codigo: l.codigo, nome: l.nome, grupo: l.grupo, grupoNovo: false };
    const erro = (problema: string): LinhaConferida => ({ ...base, situacao: "erro", problema });
    if (!CODIGO.test(l.codigo)) return erro(/^\d(\.\d{1,2})?\.?$/.test(l.codigo) || l.codigo === "" ? "Código incompleto" : "Código inválido: use o formato 2.01.01");
    if (vistos.has(l.codigo)) return erro("Código repetido na planilha");
    vistos.add(l.codigo);
    if (plano.codigos.has(l.codigo)) return { ...base, situacao: "existe" };
    if (l.nome.length < 2) return erro("Informe o nome da categoria");
    if (l.nome.length > 120) return erro("Nome com mais de 120 letras");
    if (l.grupo.length < 2) return erro("Informe o nome do grupo");
    if (l.grupo.length > 80) return erro("Grupo com mais de 80 letras");
    const tipo = semAcento(l.tipo);
    if (tipo !== "despesa" && tipo !== "receita") return erro("Tipo deve ser Despesa ou Receita");
    const natureza = l.natureza === "" ? (tipo === "receita" ? "receita" : "outros") : NATUREZAS.get(semAcento(l.natureza));
    if (!natureza) return erro("Natureza desconhecida");
    const prefixo = l.codigo.slice(0, 4);
    const doPlano = plano.grupos.filter((g) => g.codigo === prefixo);
    const candidatos = doPlano.length > 0 ? doPlano : novos.has(prefixo) ? [novos.get(prefixo)!] : [];
    let grupoNome = l.grupo;
    if (candidatos.length > 0) {
      const mesmoNome = candidatos.filter((g) => semAcento(g.nome) === semAcento(l.grupo));
      if (mesmoNome.length === 0) return erro(`O grupo ${prefixo} já se chama "${candidatos[0]!.nome}"`);
      const mesmoTipo = mesmoNome.find((g) => g.tipo === tipo);
      if (!mesmoTipo) return erro(`O grupo ${prefixo} é de ${mesmoNome[0]!.tipo === "receita" ? "receitas" : "despesas"}`);
      grupoNome = mesmoTipo.nome;
    } else novos.set(prefixo, { nome: grupoNome, tipo });
    return { ...base, grupo: grupoNome, grupoNovo: doPlano.length === 0, situacao: "nova", dados: { codigo: l.codigo, nome: l.nome, tipo, natureza, grupoNome } };
  });
}

// ---------------------------------------------------------------- modelo

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml";

/** O modelo: só o cabeçalho, com todas as colunas em formato de texto (sem isso, o Excel lê "2.01.01" como data). */
export async function modeloDaPlanilha(): Promise<Buffer> {
  const cabecalho = ["Código", "Nome", "Grupo", "Tipo", "Natureza"];
  const celulas = cabecalho.map((c, i) => `<c r="${"ABCDE"[i]}1" t="inlineStr" s="1"><is><t>${c}</t></is></c>`).join("");
  const partes: [string, string][] = [
    ["[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TIPO}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}.styles+xml"/></Types>`],
    ["_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Categorias" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", `<worksheet xmlns="${MAIN}"><cols><col min="1" max="1" width="12" style="0" customWidth="1"/><col min="2" max="3" width="36" style="0" customWidth="1"/><col min="4" max="5" width="18" style="0" customWidth="1"/></cols><sheetData><row r="1">${celulas}</row></sheetData></worksheet>`],
  ];
  const pedacos: Buffer[] = [];
  const destino = new Writable({ write(dados: Buffer, _codificacao, pronto) { pedacos.push(dados); pronto(); } });
  const agora = new Date();
  await escreverZip(destino, partes.map(([nome, corpo]) => ({ nome, data: agora, abrir: async () => Readable.from([Buffer.from(XML + corpo, "utf8")]) })));
  return Buffer.concat(pedacos);
}
