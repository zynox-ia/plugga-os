import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, type FormatoDaPagina, type RelatorioCompleto, type SerieDoRelatorio } from "@plugga/shared";

import { montarRelatorioCompleto } from "./relatorios-completo.rules";
import type { LancamentoDoBanco } from "./relatorios-exportacao.rules";
import { montarResultado, parametrosDoRelatorio, type LinhaDoMotor } from "./relatorios.rules";

/** Dados sintéticos para os testes do relatório completo e do PDF (nomes de teste; nada vem do cadastro real). */

export const HOJE_DE_TESTE = "2026-12-21";

type Partes = readonly (readonly [grupo: string, codigo: string, total: string, realizado: string, quantidade: number])[];

const ENTRADAS: Partes = [
  ["Serviços de instalação", "1.01.01", "214552.00", "50000.00", 9],
  ["Gestão de contratos", "1.02.01", "107276.00", "40000.00", 11],
  ["Venda de equipamentos", "1.03.01", "57764.00", "20400.00", 4],
  ["Manutenção", "1.04.01", "33008.00", "8000.00", 2],
];
const SAIDAS: Partes = [
  ["Materiais", "2.01.01", "131318.00", "60000.00", 18],
  ["Equipe", "2.02.01", "80582.00", "40000.00", 8],
  ["Administrativo", "2.03.01", "50736.00", "30000.00", 15],
  ["Tributos", "2.04.01", "35814.00", "12714.00", 7],
];

const linha = (lado: "entrada" | "saida", [grupo, codigo, total, realizado, quantidade]: Partes[number]): LinhaDoMotor => ({
  lado, dimId: null, dimNome: null, catCodigo: codigo, catNome: `Categoria de ${grupo.toLowerCase()}`, catGrupoNome: grupo, catNatureza: lado === "entrada" ? "receita" : "servico",
  total: new Prisma.Decimal(total), realizado: new Prisma.Decimal(realizado), quantidade,
});

export const linhasDeExemplo = (lados: "dois" | "entradas" | "saidas" = "dois"): LinhaDoMotor[] => [
  ...(lados === "saidas" ? [] : ENTRADAS.map((p) => linha("entrada", p))),
  ...(lados === "entradas" ? [] : SAIDAS.map((p) => linha("saida", p))),
];

const lancamento = (i: number): LancamentoDoBanco => {
  const tipo = i % 3 === 0 ? "entrada" : "saida";
  const situacoes = ["realizada", "aberta", "vencida"] as const;
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    tipo, numero: 100 + i, empresa: i % 2 === 0 ? "plugga" : "waze",
    descricao: tipo === "entrada" ? `Cobrança ${i}` : `Pagamento ${i}`,
    favorecido: i % 5 === 0 ? null : tipo === "entrada" ? `Cliente ${i % 7}` : `Fornecedor ${i % 6}`,
    situacao: situacoes[Math.floor(i / 2) % 3] ?? "aberta",
    dia: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}`,
    grupoCodigo: tipo === "entrada" ? "1.01" : "2.01", grupoNome: tipo === "entrada" ? "Serviços de instalação" : "Materiais",
    catCodigo: tipo === "entrada" ? "1.01.01" : "2.01.01", catNome: tipo === "entrada" ? "Categoria de serviços" : "Categoria de materiais",
    projeto: null, conta: null, valor: new Prisma.Decimal(String(1000 + i * 137)), total: 0,
  };
};

export const lancamentosDeExemplo = (quantidade: number): LancamentoDoBanco[] => Array.from({ length: quantidade }, (_, i) => lancamento(i + 1));

const SEMANAS: readonly (readonly [chave: string, inicio: string, fim: string, rotulo: string, entradas: string, saidas: string])[] = [
  ["2026-11-30", "2026-12-01", "2026-12-06", "1 a 6", "52000.00", "40000.00"],
  ["2026-12-07", "2026-12-07", "2026-12-13", "7 a 13", "68000.00", "60000.00"],
  ["2026-12-14", "2026-12-14", "2026-12-20", "14 a 20", "95000.00", "70000.00"],
  ["2026-12-21", "2026-12-21", "2026-12-27", "21 a 27", "61000.00", "80000.00"],
  ["2026-12-28", "2026-12-28", "2026-12-31", "28 a 31", "136600.00", "48450.00"],
];

export const serieDeExemplo: SerieDoRelatorio = {
  hoje: HOJE_DE_TESTE, periodo: { de: "2026-12-01", ate: "2026-12-31" }, janela: "semana",
  pontos: SEMANAS.map(([chave, inicio, fim, rotulo, entradas, saidas]) => ({ chave, inicio, fim, rotulo, entradas, saidas })),
};

type OpcoesDoExemplo = {
  pagina?: FormatoDaPagina;
  lados?: "dois" | "entradas" | "saidas";
  lancamentos?: number;
  autor?: string | null;
  base?: "realizado" | "vencimento" | "competencia";
  /** As linhas do motor; sem elas, as de exemplo dos lados pedidos. */
  linhas?: LinhaDoMotor[];
  /** `null` simula o relatório que passou do teto de lançamentos. */
  semLancamentos?: boolean;
  vencido?: { entrada: string; saida: string };
};

/** Um relatório completo de exemplo: dezembro de 2026, base Vencimento, as duas empresas. */
export function completoDeExemplo(opcoes: OpcoesDoExemplo = {}): RelatorioCompleto {
  const lados = opcoes.lados ?? "dois";
  const base = opcoes.base ?? "vencimento";
  const definicao = definicaoDoRelatorioSchema.parse({
    modelo: "categorias",
    filtros: { base, ...(lados === "entradas" ? { tipo: "entrada" } : lados === "saidas" ? { tipo: "saida" } : {}) },
    periodo: { de: "2026-12-01", ate: "2026-12-31" },
  });
  const parametros = parametrosDoRelatorio(definicao, HOJE_DE_TESTE);
  const resultado = montarResultado(parametros, opcoes.linhas ?? linhasDeExemplo(lados), []);
  const quantidade = opcoes.lancamentos ?? 30;
  const linhas = lancamentosDeExemplo(quantidade).filter((l) => (lados === "entradas" ? l.tipo === "entrada" : lados === "saidas" ? l.tipo === "saida" : true));
  return montarRelatorioCompleto({
    pagina: opcoes.pagina ?? "apresentacao",
    nome: "Resultado de dezembro",
    autor: opcoes.autor === undefined ? "Pessoa de teste" : opcoes.autor,
    geradoEm: new Date("2026-12-21T15:00:00Z"),
    empresas: [],
    resultado,
    serie: resultado.entradas ? serieDeExemplo : null,
    vencido: opcoes.vencido ?? { entrada: "62300.00", saida: "66174.00" },
    lancamentos: { linhas: opcoes.semLancamentos ? null : linhas, total: opcoes.semLancamentos ? 25_000 : linhas.length },
  });
}
