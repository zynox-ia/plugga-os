import type { Dashboard } from "@plugga/shared";

import { valorCompacto } from "./visao-geral-do-financeiro.ts";

/**
 * Apresentação do Dashboard: textos, escalas e a planilha, tudo calculado a partir da resposta
 * da API. Funções puras; o relógio entra como parâmetro.
 */

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"] as const;
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

export type AbaDoDashboard = "financeiro" | "comercial" | "operacao";

/** "R$ 1,52 mi", "R$ 412 mil", "-R$ 3 mil". */
export const reais = (valor: string): string => `${Number(valor) < 0 ? "-" : ""}${valorCompacto(valor)}`;
export const porcento = (valor: number): string => `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
export const emDias = (valor: number): string => `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${valor === 1 ? "dia" : "dias"}`;
export const contar = (n: number, um: string, varios: string): string => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** "2026-12" → "Dezembro"; `curto` → "Dez". */
export const nomeDoMes = (mes: string, curto = false): string => {
  const nome = MESES[Number(mes.slice(5, 7)) - 1]!;
  return curto ? nome.slice(0, 3) : nome;
};
export const mesEAno = (dia: string): string => `${nomeDoMes(dia)} de ${dia.slice(0, 4)}`;
/** "2026-12-31" → "31 de dezembro". */
export const diaEMes = (dia: string): string => `${Number(dia.slice(8, 10))} de ${nomeDoMes(dia).toLowerCase()}`;
export const diaDaSemana = (dia: string): string => DIAS[new Date(`${dia}T12:00:00Z`).getUTCDay()]!;

/** `hora` é a do relógio de quem lê (0–23). */
export const saudacao = (hora: number): string => (hora < 5 ? "Boa noite" : hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite");

export function subtitulo(d: Dashboard): string {
  const mes = mesEAno(d.hoje);
  const f = d.faturamento;
  if (f.estado !== "ok") return mes;
  const meta = f.dados.meta === null ? "sem meta definida" : `${porcento((Number(f.dados.realizado) / Number(f.dados.meta)) * 100)} da meta`;
  return `${mes} · ${reais(f.dados.realizado)} faturados · ${meta}`;
}

/** O que aparece no lugar do número quando o bloco não veio. */
export const avisoDoBloco = (estado: "sem_acesso" | "erro", area: string): string => (estado === "sem_acesso" ? `Sem acesso ${area}` : "Não foi possível carregar");

/** Três marcas "redondas" (passo, 2×, 3×) que cobrem o maior valor. */
export function marcasDaEscala(maior: number): [number, number, number] {
  const bruto = Math.max(maior, 3) / 3;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 5, 10].map((m) => m * base).find((p) => p >= bruto)!;
  return [passo, passo * 2, passo * 3];
}

export type PontoDaCurva = { x: number; y: number };

/** A curva do faturamento na caixa de 640×256: seis meses de x=28 a x=428 e a projeção em x=522. */
export function curvaDoFaturamento(serie: readonly { valor: string }[], projecao: string): { pontos: PontoDaCurva[]; projecao: PontoDaCurva } {
  const base = 238;
  const topo = 38;
  const maior = Math.max(0, Number(projecao), ...serie.map((p) => Number(p.valor)));
  const y = (valor: number) => (maior === 0 ? base : Math.round(base - (Math.max(0, valor) / maior) * (base - topo)));
  const passo = serie.length > 1 ? 400 / (serie.length - 1) : 0;
  return { pontos: serie.map((p, i) => ({ x: Math.round(28 + passo * i), y: y(Number(p.valor)) })), projecao: { x: 522, y: y(Number(projecao)) } };
}

/** Curva suave que passa por todos os pontos. */
export function caminhoSuave(pontos: readonly PontoDaCurva[]): string {
  return pontos.map((p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const anterior = pontos[i - 1]!;
    const meio = Math.round((anterior.x + p.x) / 2);
    return `C ${meio} ${anterior.y} ${meio} ${p.y} ${p.x} ${p.y}`;
  }).join(" ");
}

/** As linhas da planilha do Exportar: os mesmos números da aba aberta, por extenso de casas decimais. */
export function linhasDaExportacao(d: Dashboard, aba: AbaDoDashboard): string[][] {
  const cabecalho = [["Indicador", "Valor"], ["Mês", mesEAno(d.hoje)]];
  const dinheiro = (v: string) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
  const opcional = <T,>(v: T | null, formatar: (v: T) => string) => (v === null ? "Sem dado" : formatar(v));
  if (aba === "financeiro") {
    const b = d.faturamento;
    if (b.estado !== "ok") return [...cabecalho, ["Financeiro", avisoDoBloco(b.estado, "ao Financeiro")]];
    return [...cabecalho,
      ["Faturamento líquido", dinheiro(b.dados.realizado)],
      ["Meta do mês", opcional(b.dados.meta, dinheiro)],
      ["Projeção", dinheiro(b.dados.projecao)],
      ["EBITDA", opcional(b.dados.ebitda, porcento)],
      ["Margem líquida", opcional(b.dados.margemLiquida, porcento)],
      ...b.dados.serie.map((p) => [`Faturado em ${nomeDoMes(p.mes).toLowerCase()} de ${p.mes.slice(0, 4)}`, dinheiro(p.valor)]),
    ];
  }
  if (aba === "comercial") {
    const b = d.comercial;
    if (b.estado !== "ok") return [...cabecalho, ["Comercial", avisoDoBloco(b.estado, "ao CRM")]];
    return [...cabecalho,
      ["Vendas fechadas no mês", dinheiro(b.dados.vendasNoMes)],
      ["Meta do trimestre atingida", opcional(b.dados.percentualDaMetaDoTrimestre, porcento)],
      ["Pipeline em aberto", dinheiro(b.dados.pipelineAberto)],
      ["Conversão no mês", opcional(b.dados.conversaoNoMes, porcento)],
      ["Ticket médio", opcional(b.dados.ticketMedio, dinheiro)],
      ["Leads criados no mês", String(b.dados.leadsNoMes)],
      ["Negócios ganhos no mês", String(b.dados.fechadosNoMes)],
    ];
  }
  const b = d.operacao;
  if (b.estado !== "ok") return [...cabecalho, ["Operação", avisoDoBloco(b.estado, "à Engenharia")]];
  return [...cabecalho,
    ["Ordens concluídas no mês", String(b.dados.concluidasNoMes)],
    ["Entregues no prazo", opcional(b.dados.percentualNoPrazo, porcento)],
    ["Equipes em campo", String(b.dados.equipesEmCampo)],
    ["SLA médio", opcional(b.dados.slaMedioEmDias, emDias)],
    ["Retrabalho", opcional(b.dados.percentualDeRetrabalho, porcento)],
    ...b.dados.semana.flatMap((s) => [[`Concluídas em ${s.dia.split("-").reverse().join("/")}`, String(s.concluidas)], [`Planejadas em ${s.dia.split("-").reverse().join("/")}`, String(s.planejadas)]]),
  ];
}

export const csvDe = (linhas: readonly (readonly string[])[]): string => linhas.map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
