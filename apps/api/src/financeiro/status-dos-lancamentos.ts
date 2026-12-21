import type { Prisma } from "@prisma/client";
import { etapasLiquidadas, type ColunaDoQuadroDeLancamentos, type StatusDosLancamentos } from "@plugga/shared";

import { etapasEmAberto } from "./financeiro.rules";

/**
 * Os recortes de lançamentos que mais de uma tela conta e que não podem divergir (decisão do André: o número do chip das Tarefas e o total
 * da lista de Lançamentos com o status "Em aberto" são o MESMO número). Uma definição só, em Prisma: a lista, os cards da Visão geral e o
 * agregado do atalho das Tarefas importam daqui.
 */

/** Tudo que não é a perna de uma transferência entre contas (essas pernas só aparecem em `situacao=transferencias`). */
export const SEM_TRANSFERENCIA: Prisma.LancamentoWhereInput = { origem: { not: "transferencia" } };

/**
 * "Em aberto": nem pago, recebido ou conciliado, nem cancelado, nem transferência. Inclui as despesas para aprovar e as vencidas.
 * É o `status=aberto` da lista e o número do chip "lançamentos em aberto" das Tarefas.
 */
export const ONDE_EM_ABERTO: Prisma.LancamentoWhereInput = { canceladoEm: null, etapa: { in: etapasEmAberto }, ...SEM_TRANSFERENCIA };

/** O liquidado: pago, recebido ou conciliado (e não cancelado). */
export const ONDE_LIQUIDADO: Prisma.LancamentoWhereInput = { canceladoEm: null, etapa: { in: [...etapasLiquidadas] }, ...SEM_TRANSFERENCIA };

/** O que cada Status da lista (abas e filtro avançado) pede ao banco. `hoje` é o início do dia de hoje em Manaus. */
export function ondeDoStatus(status: StatusDosLancamentos, hoje: Date): Prisma.LancamentoWhereInput {
  switch (status) {
    case "aberto":
      return ONDE_EM_ABERTO;
    case "para_aprovar":
      return { AND: [ONDE_EM_ABERTO, { tipo: "saida", etapa: "aberta" }] };
    case "atraso":
      return { AND: [ONDE_EM_ABERTO, { vencimento: { lt: hoje } }] };
    case "pagos":
      return ONDE_LIQUIDADO;
    case "cancelados":
      return { canceladoEm: { not: null }, ...SEM_TRANSFERENCIA };
    case "todos":
      return { canceladoEm: null, ...SEM_TRANSFERENCIA };
  }
}

/**
 * As colunas do Quadro de Lançamentos em SQL (a regra pura espelhada é `colunaDoQuadroDeLancamentos`). O cancelado e a transferência
 * ficam de fora de todas; `inicioDoMes` é o primeiro dia do mês corrente de Manaus, para o conciliado do mês.
 */
export function ondeDaColunaDoQuadro(coluna: ColunaDoQuadroDeLancamentos, inicioDoMes: Date): Prisma.LancamentoWhereInput {
  const base: Prisma.LancamentoWhereInput = { canceladoEm: null, ...SEM_TRANSFERENCIA };
  switch (coluna) {
    case "para_aprovar":
      return { ...base, tipo: "saida", etapa: "aberta" };
    case "em_aberto":
      return {
        ...base,
        OR: [
          { tipo: "saida", etapa: "aprovada" },
          { tipo: "entrada", etapa: { in: ["gerada", "nf_emitida", "boleto_gerado", "enviada"] } },
        ],
      };
    case "pago":
      return { ...base, etapa: { in: ["paga", "recebida"] } };
    case "conciliado":
      return { ...base, etapa: "conciliada", conciliadoEm: { gte: inicioDoMes } };
  }
}
