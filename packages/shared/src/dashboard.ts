import { z } from "zod";

/**
 * Dashboard (rota "/"). Cada bloco vem separado: quem não alcança a área recebe `sem_acesso`
 * (e nenhum dado), e a falha de uma consulta vira `erro` só naquele bloco.
 * Dinheiro é texto decimal; percentual é número inteiro ou com uma casa; `null` é "sem dado".
 */

const dinheiro = z.string();
const contagem = z.number().int().nonnegative();
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const blocoDoDashboard = <T extends z.ZodTypeAny>(dados: T) =>
  z.discriminatedUnion("estado", [
    z.object({ estado: z.literal("ok"), dados }).strict(),
    z.object({ estado: z.literal("sem_acesso") }).strict(),
    z.object({ estado: z.literal("erro") }).strict(),
  ]);

export const faturamentoDoDashboardSchema = z
  .object({
    /** Receitas já recebidas no mês, sem canceladas nem transferências. */
    realizado: dinheiro,
    /** Realizado mais o que ainda está em aberto e vence de hoje até o fim do mês. */
    projecao: dinheiro,
    /** Sem tela para a gerência definir: sempre nula por enquanto. */
    meta: dinheiro.nullable(),
    /** Os últimos seis meses, o corrente por último. */
    serie: z.array(z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/), valor: dinheiro }).strict()),
    /** Percentuais; nulos enquanto as categorias não dizem o que é imposto, juros ou depreciação. */
    ebitda: z.number().nullable(),
    margemLiquida: z.number().nullable(),
  })
  .strict();

export const comercialDoDashboardSchema = z
  .object({
    vendasNoMes: dinheiro,
    /** Ganhos do trimestre sobre a meta do trimestre (a da Previsão); nulo sem meta. */
    percentualDaMetaDoTrimestre: z.number().nullable(),
    pipelineAberto: dinheiro,
    /** Ganhos ÷ (ganhos + perdidos) fechados no mês; nulo se nenhum negócio fechou. */
    conversaoNoMes: z.number().nullable(),
    ticketMedio: dinheiro.nullable(),
    leadsNoMes: contagem,
    fechadosNoMes: contagem,
  })
  .strict();

export const operacaoDoDashboardSchema = z
  .object({
    concluidasNoMes: contagem,
    percentualNoPrazo: z.number().nullable(),
    equipesEmCampo: contagem,
    slaMedioEmDias: z.number().nullable(),
    percentualDeRetrabalho: z.number().nullable(),
    /** Segunda a sábado da semana de hoje. */
    semana: z.array(z.object({ dia, concluidas: contagem, planejadas: contagem }).strict()),
  })
  .strict();

export const contasDoDashboardSchema = z
  .object({
    ate: dia,
    saldoProjetado: dinheiro.nullable(),
    aReceber: z.object({ valor: dinheiro, quantidade: contagem }).strict().nullable(),
    aPagar: z.object({ valor: dinheiro, quantidade: contagem, paraAprovar: contagem }).strict().nullable(),
    vencidos: z.object({ valor: dinheiro, quantidade: contagem }).strict(),
  })
  .strict();

export const tarefasDoDashboardSchema = z
  .object({
    departamentos: z.array(z.object({ departamento: z.enum(["financeiro", "engenharia-obras", "energia-opm"]), atrasadas: contagem }).strict()),
    concluidasHoje: contagem,
    totalDeHoje: contagem,
  })
  .strict();

export const ordensDoDashboardSchema = z.object({ emAberto: contagem, atrasadas: contagem, emCampoHoje: contagem }).strict();

export const comprasDoDashboardSchema = z.object({ pedidos: contagem, valor: dinheiro, vencidos: contagem }).strict();

export const decisoesDoDashboardSchema = z
  .object({
    /** Despesas para aprovar; nulo para quem não vê contas a pagar. */
    faturas: contagem.nullable(),
    /** Pedidos na etapa de aprovação; nulo para quem não vê Compras. */
    compras: contagem.nullable(),
  })
  .strict();

export const dashboardSchema = z
  .object({
    /** O dia de negócio (Manaus) que valeu para todas as contas. */
    hoje: dia,
    faturamento: blocoDoDashboard(faturamentoDoDashboardSchema),
    comercial: blocoDoDashboard(comercialDoDashboardSchema),
    operacao: blocoDoDashboard(operacaoDoDashboardSchema),
    contas: blocoDoDashboard(contasDoDashboardSchema),
    tarefas: blocoDoDashboard(tarefasDoDashboardSchema),
    ordens: blocoDoDashboard(ordensDoDashboardSchema),
    compras: blocoDoDashboard(comprasDoDashboardSchema),
    decisoes: blocoDoDashboard(decisoesDoDashboardSchema),
  })
  .strict();

export type Dashboard = z.infer<typeof dashboardSchema>;
export type FaturamentoDoDashboard = z.infer<typeof faturamentoDoDashboardSchema>;
export type ComercialDoDashboard = z.infer<typeof comercialDoDashboardSchema>;
export type OperacaoDoDashboard = z.infer<typeof operacaoDoDashboardSchema>;
export type ContasDoDashboard = z.infer<typeof contasDoDashboardSchema>;
export type TarefasDoDashboard = z.infer<typeof tarefasDoDashboardSchema>;
export type OrdensDoDashboard = z.infer<typeof ordensDoDashboardSchema>;
export type ComprasDoDashboard = z.infer<typeof comprasDoDashboardSchema>;
export type DecisoesDoDashboard = z.infer<typeof decisoesDoDashboardSchema>;
export type BlocoDoDashboard<T> = { estado: "ok"; dados: T } | { estado: "sem_acesso" } | { estado: "erro" };
