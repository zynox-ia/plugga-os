import { Prisma } from "@prisma/client";
import {
  decimalNoCsv,
  numeroDoCsv,
  rotulosDaSituacaoDoProjeto,
  rotulosDoGrupoDaSaida,
  textoDoCsv,
  type CelulaDoCsv,
  type EntradaDoProjeto,
  type FormatoDeExportacaoDoCentro,
  type ProjetoDoCentroResumo,
  type SaidaDoProjeto,
} from "@plugga/shared";

import { dataBr, NOME_DA_EMPRESA, reais } from "./relatorios-exportacao.rules";

/**
 * A exportação do Centro de custo (Entrega 6), em regras puras: o resumo dos projetos escolhidos e as entradas ou saídas escolhidas
 * de um projeto. Cada exportação vira uma `TabelaExportada`: o PDF desenha as colunas enxutas e o CSV leva todas as colunas, com
 * decimal de vírgula e números crus (a planilha soma). O dado é o que as telas já mostram; nada é recalculado aqui além dos totais.
 */

export const TIPO_DO_ARQUIVO_DO_CENTRO: Readonly<Record<FormatoDeExportacaoDoCentro, string>> = {
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
};

export type ColunaDoPdf = { titulo: string; /** O quanto da largura a coluna toma, em relação às outras. */ peso: number; alinhar?: "right" };

export type TabelaExportada = {
  /** "Centro de custo · Resumo dos projetos". */
  titulo: string;
  /** Linhas de contexto sob o título (rótulo, valor): empresa, projeto, quantos itens. */
  contexto: readonly (readonly [string, string])[];
  colunasDoPdf: readonly ColunaDoPdf[];
  linhasDoPdf: readonly (readonly string[])[];
  /** A linha de totais do PDF (mesmas colunas), ou nula. */
  totalDoPdf: readonly string[] | null;
  /** Cabeçalho e linhas do CSV, na ordem das linhas do PDF. */
  cabecalhoDoCsv: readonly string[];
  linhasDoCsv: readonly (readonly CelulaDoCsv[])[];
};

const ZERO = new Prisma.Decimal(0);
const somar = (valores: readonly string[]): Prisma.Decimal => valores.reduce((total, v) => total.add(v), ZERO);
const numero = (valor: string): CelulaDoCsv => numeroDoCsv(decimalNoCsv(valor));
const SEM_DADO = "—";
const dataOuTraco = (dia: string | null): string => (dia ? dataBr(dia) : SEM_DADO);

// ---------------------------------------------------------------- o resumo dos projetos

export function tabelaDoResumoDosProjetos(projetos: readonly ProjetoDoCentroResumo[]): TabelaExportada {
  const consumido = (p: ProjetoDoCentroResumo): string => (p.resumo.orcamentoConsumido ? `${p.resumo.orcamentoConsumido.percentual}%` : SEM_DADO);
  const soma = (campo: "recebido" | "aReceber" | "gasto" | "aPagar" | "resultado"): string => somar(projetos.map((p) => p.resumo[campo])).toFixed(2);
  return {
    titulo: "Centro de custo · Resumo dos projetos",
    contexto: [
      ["Projetos", String(projetos.length)],
      ["Empresas", [...new Set(projetos.map((p) => NOME_DA_EMPRESA[p.empresa] ?? p.empresa))].join(" e ")],
    ],
    colunasDoPdf: [
      { titulo: "PROJETO", peso: 5 },
      { titulo: "CLIENTE", peso: 3.6 },
      { titulo: "SITUAÇÃO", peso: 1.7 },
      { titulo: "RECEBIDO", peso: 2.2, alinhar: "right" },
      { titulo: "GASTO", peso: 2.2, alinhar: "right" },
      { titulo: "RESULTADO", peso: 2.3, alinhar: "right" },
      { titulo: "ORÇAMENTO", peso: 1.6, alinhar: "right" },
    ],
    linhasDoPdf: projetos.map((p) => [
      p.nome,
      p.cliente?.nome ?? SEM_DADO,
      rotulosDaSituacaoDoProjeto[p.situacao],
      reais(p.resumo.recebido),
      reais(p.resumo.gasto),
      reais(p.resumo.resultado),
      consumido(p),
    ]),
    totalDoPdf: ["Total", "", "", reais(soma("recebido")), reais(soma("gasto")), reais(soma("resultado")), ""],
    cabecalhoDoCsv: [
      "Projeto", "Cliente", "Empresa", "Tipo", "Situação", "Responsável", "Orçamento", "Recebido", "A receber", "Gasto", "A pagar", "Resultado", "Resultado previsto", "Orçamento consumido (%)",
    ],
    linhasDoCsv: projetos.map((p) => [
      p.nome,
      p.cliente?.nome ?? "",
      NOME_DA_EMPRESA[p.empresa] ?? p.empresa,
      p.tipo,
      rotulosDaSituacaoDoProjeto[p.situacao],
      p.responsavel?.nome ?? "",
      p.orcamento === null ? "" : numero(p.orcamento),
      numero(p.resumo.recebido),
      numero(p.resumo.aReceber),
      numero(p.resumo.gasto),
      numero(p.resumo.aPagar),
      numero(p.resumo.resultado),
      numero(p.resumo.resultadoPrevisto),
      p.resumo.orcamentoConsumido ? numeroDoCsv(String(p.resumo.orcamentoConsumido.percentual)) : "",
    ]),
  };
}

// ---------------------------------------------------------------- as contas do projeto

const SITUACAO_DA_ENTRADA = { recebida: "Recebida", a_receber: "A receber", cancelada: "Cancelada" } as const;
const SITUACAO_DA_SAIDA = { paga: "Paga", a_pagar: "A pagar", cancelada: "Cancelada" } as const;

type ProjetoDaExportacao = { nome: string; empresa: string; cliente: string | null };

const contextoDoProjeto = (projeto: ProjetoDaExportacao, quantas: number, lado: string): TabelaExportada["contexto"] => [
  ["Projeto", projeto.nome],
  ["Empresa", projeto.empresa],
  ...(projeto.cliente ? ([["Cliente", projeto.cliente]] as const) : []),
  [lado, String(quantas)],
];

/**
 * O que a entrada mostra: o valor cobrado, o que já entrou e o que falta (as regras da faixa da ficha). Na recebida o `valor` é o
 * que entrou; na a receber é o saldo; o desconto e o imposto retido ficam no cobrado. A cancelada só tem o cobrado.
 */
function partesDaEntrada(e: EntradaDoProjeto): { cobrado: Prisma.Decimal; recebido: Prisma.Decimal | null; aReceber: Prisma.Decimal | null } {
  const valor = new Prisma.Decimal(e.valor);
  if (e.situacao === "cancelada") return { cobrado: valor, recebido: null, aReceber: null };
  const recebido = e.situacao === "recebida" ? valor : new Prisma.Decimal(e.recebido ?? 0);
  const aReceber = e.situacao === "recebida" ? ZERO : valor;
  return { cobrado: recebido.add(aReceber).add(e.abatido ?? 0), recebido, aReceber };
}

/** As entradas escolhidas. O total do PDF soma só as que não foram canceladas. */
export function tabelaDasEntradas(projeto: ProjetoDaExportacao, entradas: readonly EntradaDoProjeto[]): TabelaExportada {
  const linhas = entradas.map((e) => ({ e, ...partesDaEntrada(e) }));
  const total = (campo: "cobrado" | "recebido" | "aReceber"): string =>
    reais(linhas.filter((l) => l.e.situacao !== "cancelada").reduce((t, l) => t.add(l[campo] ?? ZERO), ZERO));
  const noPdf = (v: Prisma.Decimal | null): string => (v ? reais(v) : SEM_DADO);
  const noCsv = (v: Prisma.Decimal | null): CelulaDoCsv => (v ? numero(v.toFixed(2)) : "");
  return {
    titulo: "Centro de custo · Entradas do projeto",
    contexto: contextoDoProjeto(projeto, entradas.length, "Entradas"),
    colunasDoPdf: [
      { titulo: "CÓDIGO", peso: 1.3 },
      { titulo: "DESCRIÇÃO", peso: 4 },
      { titulo: "VENCIMENTO", peso: 1.6 },
      { titulo: "RECEBIDA EM", peso: 1.6 },
      { titulo: "SITUAÇÃO", peso: 1.4 },
      { titulo: "VALOR", peso: 2.1, alinhar: "right" },
      { titulo: "RECEBIDO", peso: 2.1, alinhar: "right" },
      { titulo: "A RECEBER", peso: 2.1, alinhar: "right" },
    ],
    linhasDoPdf: linhas.map(({ e, cobrado, recebido, aReceber }) => [e.codigo, e.descricao, dataBr(e.vencimento), dataOuTraco(e.recebidaEm), SITUACAO_DA_ENTRADA[e.situacao], reais(cobrado), noPdf(recebido), noPdf(aReceber)]),
    totalDoPdf: ["Total", "", "", "", "", total("cobrado"), total("recebido"), total("aReceber")],
    cabecalhoDoCsv: ["Código", "Descrição", "Vencimento", "Recebida em", "Situação", "Valor", "Recebido", "A receber", "Observação"],
    linhasDoCsv: linhas.map(({ e, cobrado, recebido, aReceber }) => [e.codigo, e.descricao, dataBr(e.vencimento), e.recebidaEm ? dataBr(e.recebidaEm) : "", SITUACAO_DA_ENTRADA[e.situacao], numero(cobrado.toFixed(2)), noCsv(recebido), noCsv(aReceber), e.observacao ?? ""]),
  };
}

/** As saídas escolhidas. O total do PDF soma só as que não foram canceladas. */
export function tabelaDasSaidas(projeto: ProjetoDaExportacao, saidas: readonly SaidaDoProjeto[]): TabelaExportada {
  const total = somar(saidas.filter((s) => s.situacao !== "cancelada").map((s) => s.valor));
  const categoria = (s: SaidaDoProjeto): string => (s.categoria ? `${s.categoria.codigo} ${s.categoria.nome}` : "");
  return {
    titulo: "Centro de custo · Saídas do projeto",
    contexto: contextoDoProjeto(projeto, saidas.length, "Saídas"),
    colunasDoPdf: [
      { titulo: "CÓDIGO", peso: 1.3 },
      { titulo: "DESCRIÇÃO", peso: 4 },
      { titulo: "FAVORECIDO", peso: 3 },
      { titulo: "VENCIMENTO", peso: 1.6 },
      { titulo: "PAGA EM", peso: 1.6 },
      { titulo: "SITUAÇÃO", peso: 1.4 },
      { titulo: "VALOR", peso: 2.1, alinhar: "right" },
    ],
    linhasDoPdf: saidas.map((s) => [s.codigo, s.descricao, s.favorecido, dataBr(s.vencimento), dataOuTraco(s.pagaEm), SITUACAO_DA_SAIDA[s.situacao], reais(s.valor)]),
    totalDoPdf: ["Total", "", "", "", "", "", reais(total)],
    cabecalhoDoCsv: ["Código", "Descrição", "Favorecido", "Grupo", "Categoria", "Vencimento", "Paga em", "Situação", "Origem", "Valor", "Observação"],
    linhasDoCsv: saidas.map((s) => [
      s.codigo,
      s.descricao,
      s.favorecido,
      rotulosDoGrupoDaSaida[s.grupo],
      categoria(s),
      dataBr(s.vencimento),
      s.pagaEm ? dataBr(s.pagaEm) : "",
      SITUACAO_DA_SAIDA[s.situacao],
      s.origem.tipo === "pedido_de_compra" ? s.origem.codigo : "Lançada no Financeiro",
      numero(s.valor),
      s.observacao ?? "",
    ]),
  };
}

// ---------------------------------------------------------------- o CSV e o nome do arquivo

/** O CSV da tabela: BOM, `;`, CRLF; texto livre neutralizado contra fórmula pelo `textoDoCsv`. */
export const csvDaTabela = (tabela: TabelaExportada): string => textoDoCsv([[...tabela.cabecalhoDoCsv], ...tabela.linhasDoCsv.map((l) => [...l])]);

/**
 * O nome do arquivo, sem nenhum caractere que o Windows recuse (`\ / : * ? " < > |`, controle, ponto ou espaço no fim): só letras
 * minúsculas sem acento, números, `-` e `_`. `centro-de-custo_<o-que>_<aaaa-mm-dd>.<ext>`.
 */
export function nomeDoArquivoDoCentro(partes: readonly string[], dia: string, formato: FormatoDeExportacaoDoCentro): string {
  const slug = (texto: string): string =>
    texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");
  return `${["centro-de-custo", ...partes.map(slug).filter((p) => p !== "")].join("_")}_${dia}.${formato}`;
}
