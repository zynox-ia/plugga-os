import { Prisma } from "@prisma/client";
import {
  companyKeys,
  decimalNoCsv,
  numeroDoCsv,
  obterModeloDoRelatorio,
  rotulosDasBasesDoRelatorio,
  rotulosDasSituacoesDoRelatorio,
  textoDoCsv,
  type BaseDoRelatorio,
  type CelulaDoCsv,
  type CompanyKey,
  type FormatoDeExportacao,
  type ModeloDeRelatorio,
  type SituacaoDoRelatorio,
  type TipoDeLancamento,
} from "@plugga/shared";

import { codigoDoLancamento } from "./financeiro.rules";
import type { ParteDoRelatorio } from "./relatorios.rules";

/**
 * A exportação dos Relatórios do Financeiro (PLU-360, R5): regras puras sobre o que o banco devolve para o Excel e o
 * CSV (todos os lançamentos, linha a linha), o nome do arquivo e os rótulos. O PDF (resumo) vive em
 * `relatorios-exportacao.pdf.ts`.
 */

export const NOME_DA_EMPRESA: Readonly<Record<CompanyKey, string>> = { plugga: "Plugga", waze: "Waze Energia" };
const ROTULO_DA_PARTE: Readonly<Record<ParteDoRelatorio, string>> = { entrada: "Entrada", saida: "Saída", desconto: "Desconto", imposto_retido: "Imposto retido" };

/** Uma linha de `relatorio_exportacao`, como o banco a devolve. */
export type LancamentoDoBanco = {
  id: string;
  tipo: TipoDeLancamento;
  numero: number;
  empresa: CompanyKey;
  descricao: string;
  favorecido: string | null;
  situacao: SituacaoDoRelatorio;
  /** O dia na base, `aaaa-mm-dd` (na Competência, o primeiro dia do mês). */
  dia: string;
  grupoCodigo: string | null;
  grupoNome: string | null;
  catCodigo: string | null;
  catNome: string | null;
  projeto: string | null;
  conta: string | null;
  valor: Prisma.Decimal;
  total: number;
  /** O desconto e o imposto retido vêm em linha própria, com o `tipo` da cobrança (entrada). */
  parte?: ParteDoRelatorio;
};

/** Um lançamento da planilha: o que a pessoa vê em cada coluna, já em texto, e o valor como decimal exato. */
export type LancamentoExportado = {
  codigo: string;
  tipo: string;
  /** `aaaa-mm-dd`. Na Competência a coluna é o mês (`mensal`), e o dia é o primeiro dele. */
  dia: string;
  descricao: string;
  empresa: string;
  grupo: string;
  categoria: string;
  favorecido: string;
  projeto: string;
  conta: string;
  situacao: string;
  valor: string;
};

export const COLUNAS_DA_EXPORTACAO = ["Código", "Tipo", "Data na base", "Descrição", "Empresa", "Grupo", "Categoria", "Favorecido", "Projeto", "Conta", "Situação", "Valor (R$)"] as const;

const SEM_CATEGORIA = "Sem categoria";

const comCodigo = (codigo: string | null, nome: string | null): string => (codigo === null ? SEM_CATEGORIA : `${codigo} ${nome ?? ""}`.trim());

/** As linhas do banco nas colunas da planilha. O código é o do lançamento (`SAI-0001`), o grupo e a categoria levam o código do plano. */
export function montarLancamentosExportados(linhas: readonly LancamentoDoBanco[]): LancamentoExportado[] {
  return linhas.map((l) => ({
    codigo: codigoDoLancamento(l.tipo, l.numero),
    tipo: ROTULO_DA_PARTE[l.parte ?? l.tipo],
    dia: l.dia,
    descricao: l.descricao,
    empresa: NOME_DA_EMPRESA[l.empresa] ?? l.empresa,
    grupo: l.grupoCodigo === null ? SEM_CATEGORIA : comCodigo(l.grupoCodigo, l.grupoNome),
    categoria: comCodigo(l.catCodigo, l.catNome),
    favorecido: l.favorecido ?? "",
    projeto: l.projeto ?? "",
    conta: l.conta ?? "",
    situacao: rotulosDasSituacoesDoRelatorio[l.situacao],
    valor: l.valor.toFixed(2),
  }));
}

/** "2026-11-29" → "29/11/2026". */
export const dataBr = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
/** "2026-11-01" → "11/2026" (a Competência é por mês). */
export const mesBr = (dia: string): string => `${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** "R$ 1.234,56" e, para o negativo, "–R$ 1.234,56" (o sinal da tela é o "–"). */
export function reais(valor: string | Prisma.Decimal): string {
  const decimal = new Prisma.Decimal(valor);
  const [inteiro = "0", casas = "00"] = decimal.abs().toFixed(2).split(".");
  const milhares = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${decimal.isNegative() && !decimal.isZero() ? "–" : ""}R$ ${milhares},${casas}`;
}

/** O CSV dos lançamentos: as mesmas colunas do Excel, `;`, vírgula decimal e BOM. A data na base é `dd/mm/aaaa` (`mm/aaaa` na Competência). */
export function csvDosLancamentos(linhas: readonly LancamentoExportado[], base: BaseDoRelatorio): string {
  const data = base === "competencia" ? mesBr : dataBr;
  const corpo: CelulaDoCsv[][] = linhas.map((l) => [
    l.codigo, l.tipo, data(l.dia), l.descricao, l.empresa, l.grupo, l.categoria, l.favorecido, l.projeto, l.conta, l.situacao, numeroDoCsv(decimalNoCsv(l.valor)),
  ]);
  return textoDoCsv([[...COLUNAS_DA_EXPORTACAO], ...corpo]);
}

// ---------------------------------------------------------------- o arquivo

export const TIPO_DO_ARQUIVO: Readonly<Record<FormatoDeExportacao, string>> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
};

/** "Receitas e Despesas — Novembro/2026" → "receitas-e-despesas-novembro-2026": sem acento, minúsculas, até 60 caracteres. */
export function slugDoRelatorio(nome: string): string {
  const slug = nome
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "relatorio";
}

/** `relatorio_<slug>_<de>_a_<ate>.<ext>`, as datas em `aaaa-mm-dd`. */
export const nomeDoArquivoDoRelatorio = (nome: string, periodo: { de: string; ate: string }, formato: FormatoDeExportacao): string =>
  `relatorio_${slugDoRelatorio(nome)}_${periodo.de}_a_${periodo.ate}.${formato}`;

export const nomeDoModelo = (modelo: ModeloDeRelatorio): string => obterModeloDoRelatorio(modelo).nome;

/** As empresas do relatório por extenso; vazio ou as duas = "Plugga e Waze Energia". */
export function empresasPorExtenso(empresas: readonly CompanyKey[]): string {
  const lista = empresas.length === 0 ? [...companyKeys] : [...empresas];
  return lista.map((e) => NOME_DA_EMPRESA[e] ?? e).join(" e ");
}

/** Os nomes curtos das empresas no relatório completo (capa e PDF, como no Figma): "Plugga e Waze". */
export const NOME_CURTO_DA_EMPRESA: Readonly<Record<CompanyKey, string>> = { plugga: "Plugga", waze: "Waze" };

/** As empresas do relatório pelo nome curto; vazio ou as duas = "Plugga e Waze". */
export function empresasCurtas(empresas: readonly CompanyKey[]): string {
  const lista = empresas.length === 0 ? [...companyKeys] : [...empresas];
  return lista.map((e) => NOME_CURTO_DA_EMPRESA[e] ?? e).join(" e ");
}

/** O rótulo da base na capa. */
export const baseNaCapa = (base: BaseDoRelatorio): string => rotulosDasBasesDoRelatorio[base];

/** O período legível: "01/11/2026 a 30/11/2026". */
export const periodoPorExtenso = (periodo: { de: string; ate: string }): string => `${dataBr(periodo.de)} a ${dataBr(periodo.ate)}`;
