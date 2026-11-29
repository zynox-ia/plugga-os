import { z } from "zod";

import { diaDoCalendario } from "./compras.js";
import {
  codigoDaCategoriaSchema, lancamentoResumoSchema, naturezaDeCategoriaSchema, tipoDeCategoriaSchema, tipoDeLancamentoSchema,
  type TipoDeLancamento,
} from "./financeiro.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, isoDate, uuid } from "./primitivas.js";

/**
 * Relatório por grupo e categoria do Financeiro (PLU-360), em
 * `/financeiro/relatorios`: entradas e saídas do período somadas por grupo do
 * plano de contas e, dentro do grupo, por categoria.
 *
 * Regime de caixa: entra o que foi PAGO ou RECEBIDO no período, pelo dia da
 * liquidação (`liquidado_em`, o dia do pagamento ou do recebimento no
 * calendário de Manaus), com o valor liquidado (na entrada, o recebido; na
 * saída, o valor da conta). Cancelado não entra; a transferência entre contas
 * não é entrada nem saída. O lançamento sem categoria cai em "Sem categoria",
 * para o total fechar com o caixa.
 *
 * A tela é de quem tem `financeiro.relatorios`, e cada seção soma só o que as
 * políticas de lançamento deixam a sessão ver: Saídas com Contas a pagar,
 * Entradas com Contas a receber. A seção que a pessoa não vê vem nula, e o
 * resultado só vem com as duas.
 */

/**
 * A faixa de dias aceita: larga para qualquer relatório do negócio, e longe dos
 * extremos do calendário (o dia seguinte a 9999-12-31 nem cabe no formato).
 */
export const PRIMEIRO_DIA_DO_RELATORIO = "2000-01-01";
export const ULTIMO_DIA_DO_RELATORIO = "2100-12-31";
const diaDoRelatorio = diaDoCalendario.refine((dia) => dia >= PRIMEIRO_DIA_DO_RELATORIO && dia <= ULTIMO_DIA_DO_RELATORIO, "Escolha um dia entre 01/01/2000 e 31/12/2100.");

/** O período (os dois dias inclusos) e a empresa; sem empresa, as duas. */
export const relatorioPorCategoriaQuerySchema = z
  .object({
    empresa: companyKeySchema.optional(),
    de: diaDoRelatorio,
    ate: diaDoRelatorio,
  })
  .strict()
  .refine((q) => q.de <= q.ate, { path: ["ate"], message: "O fim do período vem depois do início." });
export type RelatorioPorCategoriaQuery = z.infer<typeof relatorioPorCategoriaQuerySchema>;

/** Percentual sobre o total da seção, com uma casa ("12.5"). */
const percentual = z.string().regex(/^\d{1,3}\.\d$/);

/**
 * Uma linha de categoria. Com as duas empresas, a mesma categoria (código e nome)
 * das duas soma numa linha só, e `categorias` traz os ids de cada uma. Sem
 * categoria: `codigo` nulo e `categorias` vazio.
 */
export const categoriaDoRelatorioSchema = z.object({
  chave: z.string(),
  codigo: z.string().nullable(),
  nome: z.string(),
  categorias: z.array(uuid),
  total: decimalString,
  quantidade: z.number().int().nonnegative(),
  percentual,
});
export type CategoriaDoRelatorio = z.infer<typeof categoriaDoRelatorioSchema>;

/** O grupo do plano ("2.01", "Impostos"), com as categorias que tiveram movimento. */
export const grupoDoRelatorioSchema = z.object({
  chave: z.string(),
  codigo: z.string().nullable(),
  nome: z.string(),
  total: decimalString,
  quantidade: z.number().int().nonnegative(),
  percentual,
  categorias: z.array(categoriaDoRelatorioSchema),
});
export type GrupoDoRelatorio = z.infer<typeof grupoDoRelatorioSchema>;

export const secaoDoRelatorioSchema = z.object({
  total: decimalString,
  quantidade: z.number().int().nonnegative(),
  grupos: z.array(grupoDoRelatorioSchema),
});
export type SecaoDoRelatorio = z.infer<typeof secaoDoRelatorioSchema>;

export const relatorioPorCategoriaSchema = z.object({
  de: diaDoCalendario,
  ate: diaDoCalendario,
  empresa: companyKeySchema.nullable(),
  /** Nula sem Contas a receber. */
  entradas: secaoDoRelatorioSchema.nullable(),
  /** Nula sem Contas a pagar. */
  saidas: secaoDoRelatorioSchema.nullable(),
  /** Entradas menos saídas, com sinal ("-120.50"); nulo quando a sessão não vê os dois lados. */
  resultado: z.string().regex(/^-?\d+\.\d{2}$/).nullable(),
});
export type RelatorioPorCategoria = z.infer<typeof relatorioPorCategoriaSchema>;

/** Os lançamentos que somam uma linha do relatório: os ids da linha, ou `sem` para "Sem categoria". */
export const LIMITE_DOS_LANCAMENTOS_DO_RELATORIO = 500;
export const lancamentosDoRelatorioQuerySchema = z
  .object({
    empresa: companyKeySchema.optional(),
    de: diaDoRelatorio,
    ate: diaDoRelatorio,
    tipo: tipoDeLancamentoSchema,
    categoria: z.union([
      z.literal("sem"),
      z.string().transform((v) => v.split(",")).pipe(z.array(uuid).min(1).max(10)),
    ]),
  })
  .strict()
  .refine((q) => q.de <= q.ate, { path: ["ate"], message: "O fim do período vem depois do início." });
export type LancamentosDoRelatorioQuery = z.infer<typeof lancamentosDoRelatorioQuerySchema>;

export const lancamentoDoRelatorioSchema = lancamentoResumoSchema.extend({
  /** O valor que entrou ou saiu do caixa (na entrada, o recebido). */
  valorLiquidado: decimalString,
});
export type LancamentoDoRelatorio = z.infer<typeof lancamentoDoRelatorioSchema>;

export const lancamentosDoRelatorioSchema = z.object({
  itens: z.array(lancamentoDoRelatorioSchema),
  /** Quantos são no total (a lista para em 500) e a soma de todos. */
  total: z.number().int().nonnegative(),
  soma: decimalString,
});
export type LancamentosDoRelatorio = z.infer<typeof lancamentosDoRelatorioSchema>;

// =====================================================================================================================
// Relatórios v3 (PLU-360, fatia R2): os 8 modelos, o filtro por modelo, o período, o resultado, o resumo do card, os
// relatórios e modelos da equipe e as opções dos filtros. O contrato é o que a tela aprovada mostra. Os schemas da v1
// (acima) seguem até a R6, que os apaga junto com os endpoints.
//
// A tela Relatórios mostra tudo (decisão A6): quem tem `financeiro.relatorios` vê entradas e saídas, só leitura, mesmo
// sem Contas a pagar/receber. Por isso os lados NÃO são nuláveis por acesso e não há estado "sem acesso": um lado só
// é nulo quando o modelo não o usa (Saídas por fornecedor não tem entradas; o filtro "só entradas" não tem saídas).
// =====================================================================================================================

/** Tetos (D8 do plano): as listas de cada filtro, as opções, os relatórios da lista, os lançamentos, as janelas e a exportação. */
export const LIMITE_DAS_LISTAS_DO_FILTRO = 50;
export const LIMITE_DAS_OPCOES_DO_RELATORIO = 500;
export const LIMITE_DOS_RELATORIOS_SALVOS = 200;
export const LIMITE_DE_JANELAS_POR_DIA = 366;
export const LIMITE_DE_MESES_DO_COMPARATIVO = 36;
export const LIMITE_DE_LANCAMENTOS_DA_EXPORTACAO = 20_000;

const contagem = z.number().int().nonnegative();
/** O saldo e o resultado podem ser negativos. */
const decimalComSinal = z.string().regex(/^-?\d+\.\d{2}$/, "valor deve ser um decimal com sinal e 2 casas");
const pessoaOuCoisa = z.object({ id: uuid, nome: z.string() });

// ---------------------------------------------------------------- vocabulário

export const modelosDeRelatorio = ["categorias", "impostos", "fornecedor", "cliente", "projeto", "fluxo", "abertas", "comparativo"] as const;
export const modeloDeRelatorioSchema = z.enum(modelosDeRelatorio);
export type ModeloDeRelatorio = z.infer<typeof modeloDeRelatorioSchema>;

/** D1: o dia que enquadra o lançamento no período. Realizado = `liquidado_em`; vencimento = `vencimento`; competência = o mês da cobrança (a saída entra pelo vencimento, Q4). */
export const basesDoRelatorio = ["realizado", "vencimento", "competencia"] as const;
export const baseDoRelatorioSchema = z.enum(basesDoRelatorio);
export type BaseDoRelatorio = z.infer<typeof baseDoRelatorioSchema>;

/** D2: realizada = liquidada; vencida = não liquidada com vencimento antes de hoje (Manaus); senão aberta. */
export const situacoesDoRelatorio = ["realizada", "aberta", "vencida"] as const;
export const situacaoDoRelatorioSchema = z.enum(situacoesDoRelatorio);
export type SituacaoDoRelatorio = z.infer<typeof situacaoDoRelatorioSchema>;

/** Como cada lado se divide em grupos; a categoria é sempre a linha dentro do grupo. */
export const agrupamentosDoRelatorio = ["categorias", "fornecedor", "cliente", "projeto", "periodo", "atraso"] as const;
export const agrupamentoDoRelatorioSchema = z.enum(agrupamentosDoRelatorio);
export type AgrupamentoDoRelatorio = z.infer<typeof agrupamentoDoRelatorioSchema>;

/** A janela do agrupamento por período, no calendário de Manaus (a semana começa na segunda). */
export const janelasDoRelatorio = ["dia", "semana", "mes"] as const;
export const janelaDoRelatorioSchema = z.enum(janelasDoRelatorio);
export type JanelaDoRelatorio = z.infer<typeof janelaDoRelatorioSchema>;

/** D7: as faixas do agrupamento por atraso, contra o hoje de Manaus. */
export const faixasDeAtraso = ["a_vencer", "ate_30", "de_31_a_60", "mais_de_60"] as const;
export const faixaDeAtrasoSchema = z.enum(faixasDeAtraso);
export type FaixaDeAtraso = z.infer<typeof faixaDeAtrasoSchema>;

export const rotulosDasBasesDoRelatorio: Readonly<Record<BaseDoRelatorio, string>> = { realizado: "Pago ou recebido", vencimento: "Vencimento", competencia: "Competência" };
export const rotulosDasSituacoesDoRelatorio: Readonly<Record<SituacaoDoRelatorio, string>> = { realizada: "Pago ou recebido", aberta: "Em aberto", vencida: "Vencida" };
export const rotulosDosAgrupamentosDoRelatorio: Readonly<Record<AgrupamentoDoRelatorio, string>> = {
  categorias: "Grupo e categoria", fornecedor: "Fornecedor", cliente: "Cliente", projeto: "Projeto", periodo: "Período", atraso: "Faixa de atraso",
};
export const rotulosDasJanelasDoRelatorio: Readonly<Record<JanelaDoRelatorio, string>> = { dia: "Dia", semana: "Semana", mes: "Mês" };
export const rotulosDasFaixasDeAtraso: Readonly<Record<FaixaDeAtraso, string>> = {
  a_vencer: "A vencer", ate_30: "1 a 30 dias de atraso", de_31_a_60: "31 a 60 dias de atraso", mais_de_60: "Mais de 60 dias de atraso",
};

// ---------------------------------------------------------------- os 8 modelos

/** Os filtros que o relatório guarda além do período: listas (OU entre as opções, E entre os filtros) e escolhas únicas. */
export const camposDoFiltroDoRelatorio = [
  "empresa", "base", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta", "situacao", "tipo", "agrupamento", "janela",
] as const;
export type CampoDoFiltroDoRelatorio = (typeof camposDoFiltroDoRelatorio)[number];

export type DescricaoDoModelo = {
  id: ModeloDeRelatorio;
  nome: string;
  descricao: string;
  /** Os filtros que o modelo aceita; qualquer outro é recusado. Empresa, agrupamento e janela valem em todos. */
  campos: readonly CampoDoFiltroDoRelatorio[];
  /** O lado que o modelo usa, quando fixo (impostos e fornecedor: saída; cliente: entrada); `null` escolhe pelo filtro `tipo`. */
  tipoFixo: TipoDeLancamento | null;
  /** A base que o modelo usa, quando fixa; `null` escolhe pelo filtro `base` (padrão realizado). */
  baseFixa: BaseDoRelatorio | null;
  agrupamentoPadrao: AgrupamentoDoRelatorio;
};

const aceitos = (...campos: CampoDoFiltroDoRelatorio[]): readonly CampoDoFiltroDoRelatorio[] => ["empresa", ...campos, "agrupamento", "janela"];

export const modelosDoRelatorio: readonly DescricaoDoModelo[] = [
  { id: "categorias", nome: "Entradas e saídas por categoria", descricao: "Abra os grupos e veja o que compõe cada categoria.",
    campos: aceitos("base", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta", "situacao", "tipo"),
    tipoFixo: null, baseFixa: null, agrupamentoPadrao: "categorias" },
  { id: "impostos", nome: "Impostos por modalidade", descricao: "Confira quanto foi pago de ICMS, ISS e outros tributos.",
    campos: aceitos("categoria", "fornecedor", "projeto", "conta"),
    tipoFixo: "saida", baseFixa: "realizado", agrupamentoPadrao: "categorias" },
  { id: "fornecedor", nome: "Saídas por fornecedor", descricao: "Veja os gastos com cada fornecedor e suas categorias.",
    campos: aceitos("base", "fornecedor", "grupo", "categoria", "projeto", "conta", "situacao"),
    tipoFixo: "saida", baseFixa: null, agrupamentoPadrao: "fornecedor" },
  { id: "cliente", nome: "Entradas por cliente", descricao: "Veja as receitas de cada cliente por categoria.",
    campos: aceitos("base", "cliente", "grupo", "categoria", "projeto", "conta", "situacao"),
    tipoFixo: "entrada", baseFixa: null, agrupamentoPadrao: "cliente" },
  { id: "projeto", nome: "Por projeto", descricao: "Confira receitas, despesas e resultado por centro de custo.",
    campos: aceitos("base", "projeto", "grupo", "categoria", "situacao", "tipo"),
    tipoFixo: null, baseFixa: null, agrupamentoPadrao: "projeto" },
  { id: "fluxo", nome: "Fluxo de caixa realizado", descricao: "Acompanhe recebimentos e pagamentos por dia, semana ou mês.",
    campos: aceitos("conta", "grupo", "categoria", "tipo"),
    tipoFixo: null, baseFixa: "realizado", agrupamentoPadrao: "periodo" },
  { id: "abertas", nome: "Contas em aberto e vencidas", descricao: "Acompanhe contas a pagar e a receber por faixa de atraso.",
    campos: aceitos("tipo", "situacao", "cliente", "fornecedor", "projeto"),
    tipoFixo: null, baseFixa: "vencimento", agrupamentoPadrao: "atraso" },
  { id: "comparativo", nome: "Comparativo mês a mês", descricao: "Compare entradas, saídas e resultado ao longo dos meses.",
    campos: aceitos("base", "grupo", "categoria", "projeto", "conta", "situacao", "tipo"),
    tipoFixo: null, baseFixa: null, agrupamentoPadrao: "periodo" },
];

export function obterModeloDoRelatorio(id: ModeloDeRelatorio): DescricaoDoModelo {
  const modelo = modelosDoRelatorio.find((item) => item.id === id);
  if (!modelo) throw new RangeError(`Modelo de relatório desconhecido: ${id}`);
  return modelo;
}

// ---------------------------------------------------------------- filtros por modelo

const listaDe = <T extends z.ZodType>(item: T) => z.array(item).max(LIMITE_DAS_LISTAS_DO_FILTRO, `Escolha até ${LIMITE_DAS_LISTAS_DO_FILTRO} opções por filtro.`);
/** O grupo do plano ("2.01"): os dois primeiros níveis do código. */
const codigoDoGrupoSchema = z.string().trim().regex(/^\d\.\d{2}$/, "Use o formato 2.01.");

/**
 * Todos os filtros, todos opcionais. Empresa, grupo e categoria vão por código (o mesmo código vale nas duas
 * empresas); cliente, fornecedor, projeto e conta, por id. Lista vazia = sem o filtro.
 */
const filtrosCompletosSchema = z.object({
  empresa: z.array(companyKeySchema).max(2).optional(),
  base: baseDoRelatorioSchema.optional(),
  grupo: listaDe(codigoDoGrupoSchema).optional(),
  categoria: listaDe(codigoDaCategoriaSchema).optional(),
  cliente: listaDe(uuid).optional(),
  fornecedor: listaDe(uuid).optional(),
  projeto: listaDe(uuid).optional(),
  conta: listaDe(uuid).optional(),
  situacao: situacaoDoRelatorioSchema.optional(),
  tipo: tipoDeLancamentoSchema.optional(),
  agrupamento: agrupamentoDoRelatorioSchema.optional(),
  janela: janelaDoRelatorioSchema.optional(),
}).strict();
/** Os filtros de um relatório de qualquer modelo; `filtrosDoRelatorioSchema(modelo)` recusa os que o modelo não aceita. */
export type FiltrosDoRelatorio = z.infer<typeof filtrosCompletosSchema>;

type FiltrosDeUmModelo = Pick<FiltrosDoRelatorio, "base" | "tipo" | "agrupamento" | "janela">;

/** O lado do relatório: o fixo do modelo, senão o filtro; `null` = os dois. */
export function tipoDoRelatorio(modelo: ModeloDeRelatorio, filtros: Pick<FiltrosDeUmModelo, "tipo">): TipoDeLancamento | null {
  return obterModeloDoRelatorio(modelo).tipoFixo ?? filtros.tipo ?? null;
}

/** A base de data do relatório: a fixa do modelo, senão o filtro, senão realizado. */
export function baseDoRelatorio(modelo: ModeloDeRelatorio, filtros: Pick<FiltrosDeUmModelo, "base">): BaseDoRelatorio {
  return obterModeloDoRelatorio(modelo).baseFixa ?? filtros.base ?? "realizado";
}

export function agrupamentoDoRelatorio(modelo: ModeloDeRelatorio, filtros: Pick<FiltrosDeUmModelo, "agrupamento">): AgrupamentoDoRelatorio {
  return filtros.agrupamento ?? obterModeloDoRelatorio(modelo).agrupamentoPadrao;
}

/** A janela do relatório, só no agrupamento por período (padrão: mês); `null` nos demais. */
export function janelaDoRelatorio(modelo: ModeloDeRelatorio, filtros: Pick<FiltrosDeUmModelo, "agrupamento" | "janela">): JanelaDoRelatorio | null {
  return agrupamentoDoRelatorio(modelo, filtros) === "periodo" ? filtros.janela ?? "mes" : null;
}

function filtrosDoModelo(modelo: DescricaoDoModelo) {
  const mascara = Object.fromEntries(modelo.campos.map((campo) => [campo, true])) as { [K in CampoDoFiltroDoRelatorio]?: true };
  return filtrosCompletosSchema.pick(mascara).strict().superRefine((filtros, ctx) => {
    if (filtros.agrupamento === "atraso" && modelo.id !== "abertas") {
      ctx.addIssue({ code: "custom", path: ["agrupamento"], message: "A faixa de atraso só vale em Contas em aberto e vencidas." });
    }
    if (filtros.situacao === undefined) return;
    if (baseDoRelatorio(modelo.id, filtros) === "realizado") {
      ctx.addIssue({ code: "custom", path: ["situacao"], message: "A situação só vale com a base Vencimento ou Competência." });
    } else if (modelo.id === "abertas" && filtros.situacao === "realizada") {
      ctx.addIssue({ code: "custom", path: ["situacao"], message: "Contas em aberto e vencidas não incluem o que já foi pago ou recebido." });
    }
  });
}

const filtrosPorModelo = Object.fromEntries(modelosDoRelatorio.map((modelo) => [modelo.id, filtrosDoModelo(modelo)])) as unknown as Record<ModeloDeRelatorio, z.ZodType<FiltrosDoRelatorio>>;

/** Os filtros de um relatório do modelo: só os campos do modelo, listas de até 50, e a situação só fora da base Realizado. */
export const filtrosDoRelatorioSchema = (modelo: ModeloDeRelatorio): z.ZodType<FiltrosDoRelatorio> => filtrosPorModelo[modelo];

// ---------------------------------------------------------------- período

/** O atalho do período, resolvido contra o hoje de Manaus a cada uso ("mês passado" se recalcula). */
export const atalhosDoPeriodoDoRelatorio = ["mes", "anterior", "trimestre", "ano"] as const;
export const atalhoDoPeriodoDoRelatorioSchema = z.enum(atalhosDoPeriodoDoRelatorio);
export type AtalhoDoPeriodoDoRelatorio = z.infer<typeof atalhoDoPeriodoDoRelatorioSchema>;

export const rotulosDosAtalhosDoPeriodoDoRelatorio: Readonly<Record<AtalhoDoPeriodoDoRelatorio, string>> = {
  mes: "Este mês", anterior: "Mês passado", trimestre: "Este trimestre", ano: "Este ano",
};

/** Um atalho OU datas fixas (os dois dias inclusos, de 2000 a 2100): nunca os dois, nunca nenhum. */
export type PeriodoDoRelatorio = { atalho: AtalhoDoPeriodoDoRelatorio } | { de: string; ate: string };

export const periodoDoRelatorioSchema = z.object({
  atalho: atalhoDoPeriodoDoRelatorioSchema.optional(),
  de: diaDoRelatorio.optional(),
  ate: diaDoRelatorio.optional(),
}).strict().superRefine((periodo, ctx) => {
  const datas = periodo.de !== undefined || periodo.ate !== undefined;
  if (periodo.atalho !== undefined && datas) {
    ctx.addIssue({ code: "custom", path: ["atalho"], message: "Escolha um atalho ou informe as datas, não os dois." });
  } else if (periodo.atalho === undefined && !datas) {
    ctx.addIssue({ code: "custom", path: ["atalho"], message: "Escolha um atalho ou informe as datas." });
  } else if (periodo.atalho === undefined && (periodo.de === undefined || periodo.ate === undefined)) {
    ctx.addIssue({ code: "custom", path: [periodo.de === undefined ? "de" : "ate"], message: "Informe o início e o fim do período." });
  } else if (periodo.de !== undefined && periodo.ate !== undefined && periodo.de > periodo.ate) {
    ctx.addIssue({ code: "custom", path: ["ate"], message: "O fim do período vem depois do início." });
  }
}).transform((periodo): PeriodoDoRelatorio => (periodo.atalho !== undefined ? { atalho: periodo.atalho } : { de: periodo.de ?? "", ate: periodo.ate ?? "" }));

const DIA_DO_CALENDARIO = /^(\d{4})-(\d{2})-(\d{2})$/;
const dois = (n: number) => String(n).padStart(2, "0");
const ultimoDiaDoMes = (ano: number, mes: number) => `${ano}-${dois(mes)}-${dois(new Date(Date.UTC(ano, mes, 0)).getUTCDate())}`;

/**
 * O atalho no calendário de `hoje` (AAAA-MM-DD, o dia de Manaus que o chamador leu do relógio): o mês inteiro, o mês
 * passado (vira o ano em janeiro), o trimestre civil (jan–mar, abr–jun…) ou o ano. Pura.
 */
export function resolverAtalhoDoPeriodo(atalho: AtalhoDoPeriodoDoRelatorio, hoje: string): { de: string; ate: string } {
  const partes = DIA_DO_CALENDARIO.exec(hoje);
  if (!partes) throw new RangeError(`Dia inválido: ${hoje}`);
  const ano = Number(partes[1]);
  const mes = Number(partes[2]);
  if (atalho === "ano") return { de: `${ano}-01-01`, ate: `${ano}-12-31` };
  if (atalho === "anterior") {
    const [a, m] = mes === 1 ? [ano - 1, 12] : [ano, mes - 1];
    return { de: `${a}-${dois(m)}-01`, ate: ultimoDiaDoMes(a, m) };
  }
  if (atalho === "trimestre") {
    const primeiro = Math.floor((mes - 1) / 3) * 3 + 1;
    return { de: `${ano}-${dois(primeiro)}-01`, ate: ultimoDiaDoMes(ano, primeiro + 2) };
  }
  return { de: `${ano}-${dois(mes)}-01`, ate: ultimoDiaDoMes(ano, mes) };
}

/** Os dois dias do período: as datas fixas como estão, o atalho resolvido contra `hoje`. */
export function resolverPeriodo(periodo: PeriodoDoRelatorio, hoje: string): { de: string; ate: string } {
  return "atalho" in periodo ? resolverAtalhoDoPeriodo(periodo.atalho, hoje) : { de: periodo.de, ate: periodo.ate };
}

/** O período já resolvido, como a API devolve. */
export const diasDoPeriodoSchema = z.object({ de: diaDoCalendario, ate: diaDoCalendario });
export type DiasDoPeriodo = z.infer<typeof diasDoPeriodoSchema>;

// ---------------------------------------------------------------- definição, relatório salvo, criar e editar

/** O que define um relatório: o modelo, os filtros (só os do modelo) e o período. */
const camposDaDefinicao = { modelo: modeloDeRelatorioSchema, filtros: filtrosCompletosSchema, periodo: periodoDoRelatorioSchema };

/** Os filtros valem para o modelo: campo que o modelo não aceita, lista longa demais ou combinação inválida viram erro no caminho do filtro. */
function validarFiltrosDoModelo(definicao: { modelo: ModeloDeRelatorio; filtros: FiltrosDoRelatorio }, ctx: z.core.$RefinementCtx) {
  const resultado = filtrosDoRelatorioSchema(definicao.modelo).safeParse(definicao.filtros);
  if (resultado.success) return;
  const nomeDoModelo = obterModeloDoRelatorio(definicao.modelo).nome;
  for (const problema of resultado.error.issues) {
    if (problema.code === "unrecognized_keys") {
      for (const campo of problema.keys) {
        ctx.addIssue({ code: "custom", path: ["filtros", campo], message: `O filtro "${campo}" não vale no modelo "${nomeDoModelo}".` });
      }
    } else {
      ctx.addIssue({ code: "custom", path: ["filtros", ...problema.path], message: problema.message });
    }
  }
}

export const definicaoDoRelatorioSchema = z.object(camposDaDefinicao).strict().superRefine(validarFiltrosDoModelo);
export type DefinicaoDoRelatorio = z.infer<typeof definicaoDoRelatorioSchema>;

/** Relatório (da equipe, com valores sempre atuais) ou modelo (o ponto de partida do seletor, "Modelos da equipe"). */
export const especiesDeRelatorio = ["relatorio", "modelo"] as const;
export const especieDeRelatorioSchema = z.enum(especiesDeRelatorio);
export type EspecieDeRelatorio = z.infer<typeof especieDeRelatorioSchema>;

const nomeDoRelatorio = z.string().trim().min(1, "Informe o nome.").max(100);

/** `POST /financeiro/relatorios/salvos`. */
export const criarRelatorioSchema = z.object({
  especie: especieDeRelatorioSchema.default("relatorio"),
  nome: nomeDoRelatorio,
  ...camposDaDefinicao,
}).strict().superRefine(validarFiltrosDoModelo);
export type CriarRelatorio = z.infer<typeof criarRelatorioSchema>;

/** `PATCH /financeiro/relatorios/salvos/:id`: manda o nome e a definição inteira; a espécie e o autor não mudam. */
export const editarRelatorioSchema = z.object({ nome: nomeDoRelatorio, ...camposDaDefinicao }).strict().superRefine(validarFiltrosDoModelo);
export type EditarRelatorio = z.infer<typeof editarRelatorioSchema>;

/** O relatório ou modelo salvo. `createdAt` e `updatedAt` são do banco; "Gerado em" na tela é o `updatedAt`. */
export const relatorioSalvoSchema = z.object({
  id: uuid,
  especie: especieDeRelatorioSchema,
  nome: z.string(),
  ...camposDaDefinicao,
  /** Quem criou; só o autor e a gerência do Financeiro editam e apagam. */
  autor: pessoaOuCoisa,
  createdAt: isoDate,
  updatedAt: isoDate,
}).superRefine(validarFiltrosDoModelo);
export type RelatorioSalvo = z.infer<typeof relatorioSalvoSchema>;

// ---------------------------------------------------------------- resultado

/**
 * Uma linha de categoria dentro do grupo. Com as duas empresas, a mesma categoria (código e nome) soma numa linha só.
 * `chave` é opaca: a API a monta e a tela a devolve para pedir os lançamentos da linha. Sem categoria: `codigo` e
 * `natureza` nulos.
 */
export const linhaDoResultadoSchema = z.object({
  chave: z.string(),
  codigo: z.string().nullable(),
  nome: z.string(),
  natureza: naturezaDeCategoriaSchema.nullable(),
  total: decimalString,
  quantidade: contagem,
});
export type LinhaDoResultado = z.infer<typeof linhaDoResultadoSchema>;

/**
 * O grupo do agrupamento: o grupo do plano, o fornecedor, o cliente, o projeto, a janela do período ou a faixa de
 * atraso. "Sem fornecedor", "Sem cliente", "Sem projeto" e "Sem categoria" são grupos como os outros (`codigo` nulo).
 * `inicio` é o primeiro dia da janela no agrupamento por período, e nulo nos demais.
 */
export const grupoDoResultadoSchema = z.object({
  chave: z.string(),
  codigo: z.string().nullable(),
  nome: z.string(),
  inicio: diaDoCalendario.nullable(),
  total: decimalString,
  quantidade: contagem,
  linhas: z.array(linhaDoResultadoSchema),
});
export type GrupoDoResultado = z.infer<typeof grupoDoResultadoSchema>;

export const ladoDoResultadoSchema = z.object({
  total: decimalString,
  quantidade: contagem,
  /** Quanto do total já foi pago ou recebido; o resto está em aberto (fora da base Realizado). */
  realizado: decimalString,
  emAberto: decimalString,
  grupos: z.array(grupoDoResultadoSchema),
});
export type LadoDoResultado = z.infer<typeof ladoDoResultadoSchema>;

/** Uma categoria do plano na aba Por categoria; a ativa sem movimento vem zerada (`quantidade` 0). */
export const categoriaDoPlanoDoResultadoSchema = z.object({
  codigo: z.string().nullable(),
  nome: z.string(),
  natureza: naturezaDeCategoriaSchema.nullable(),
  total: decimalString,
  quantidade: contagem,
});
export type CategoriaDoPlanoDoResultado = z.infer<typeof categoriaDoPlanoDoResultadoSchema>;

export const grupoDoPlanoDoResultadoSchema = z.object({
  codigo: z.string().nullable(),
  nome: z.string(),
  total: decimalString,
  quantidade: contagem,
  categorias: z.array(categoriaDoPlanoDoResultadoSchema),
});
export type GrupoDoPlanoDoResultado = z.infer<typeof grupoDoPlanoDoResultadoSchema>;

export const ladoDoPlanoDoResultadoSchema = z.object({
  total: decimalString,
  quantidade: contagem,
  grupos: z.array(grupoDoPlanoDoResultadoSchema),
});
export type LadoDoPlanoDoResultado = z.infer<typeof ladoDoPlanoDoResultadoSchema>;

/**
 * `GET /financeiro/relatorios/resultado`: o relatório aberto. Entradas e saídas são nulas só quando o modelo não usa
 * o lado (A6); `saldo` e o plano seguem a mesma regra.
 */
export const resultadoDoRelatorioSchema = z.object({
  /** O dia de hoje em Manaus, contra o qual o atalho, a situação e as faixas foram resolvidos. */
  hoje: diaDoCalendario,
  modelo: modeloDeRelatorioSchema,
  /** O período resolvido (o atalho já virou dias). */
  periodo: diasDoPeriodoSchema,
  /** O que o modelo e os filtros resolveram: base, lado (nulo = os dois), agrupamento e janela (só no agrupamento por período). */
  base: baseDoRelatorioSchema,
  tipo: tipoDeLancamentoSchema.nullable(),
  agrupamento: agrupamentoDoRelatorioSchema,
  janela: janelaDoRelatorioSchema.nullable(),
  /** Q4: na base Competência as saídas entram pelo mês do vencimento (a nota da capa). */
  saidasPeloVencimento: z.boolean(),
  entradas: ladoDoResultadoSchema.nullable(),
  saidas: ladoDoResultadoSchema.nullable(),
  /** Entradas menos saídas, com sinal; nulo quando o relatório é de um lado só. */
  saldo: decimalComSinal.nullable(),
  /** O plano de contas inteiro para a aba Por categoria, no recorte do relatório. */
  plano: z.object({ entradas: ladoDoPlanoDoResultadoSchema.nullable(), saidas: ladoDoPlanoDoResultadoSchema.nullable() }),
}).superRefine((resultado, ctx) => {
  const doisLados = resultado.entradas !== null && resultado.saidas !== null;
  if (doisLados !== (resultado.saldo !== null)) {
    ctx.addIssue({ code: "custom", path: ["saldo"], message: "O saldo existe só quando o relatório tem os dois lados." });
  }
  if ((resultado.plano.entradas === null) !== (resultado.entradas === null) || (resultado.plano.saidas === null) !== (resultado.saidas === null)) {
    ctx.addIssue({ code: "custom", path: ["plano"], message: "O plano tem os mesmos lados do resultado." });
  }
});
export type ResultadoDoRelatorio = z.infer<typeof resultadoDoRelatorioSchema>;

// ---------------------------------------------------------------- lançamentos da linha

/** O lançamento que a linha expandida mostra: o dia na base, a descrição, o código, o favorecido, a empresa, o valor e o estado. */
export const lancamentoDaLinhaSchema = z.object({
  id: uuid,
  /** CP-0412 (saída) ou CR-2081 (entrada). */
  codigo: z.string(),
  tipo: tipoDeLancamentoSchema,
  empresa: companyKeySchema,
  descricao: z.string(),
  /** O fornecedor (saída) ou o cliente (entrada); nulo sem favorecido. */
  favorecido: z.string().nullable(),
  situacao: situacaoDoRelatorioSchema,
  /** O dia que enquadra o lançamento na base do relatório. */
  dia: diaDoCalendario,
  vencimento: diaDoCalendario,
  liquidadoEm: diaDoCalendario.nullable(),
  /** O valor que soma na linha: o efetivamente pago ou recebido (A5) quando baixado; senão o da conta. */
  valor: decimalString,
});
export type LancamentoDaLinha = z.infer<typeof lancamentoDaLinhaSchema>;

/** `GET /financeiro/relatorios/resultado/lancamentos`: a lista para em 500; `total` e `soma` são de todos. */
export const lancamentosDaLinhaSchema = z.object({
  itens: z.array(lancamentoDaLinhaSchema),
  total: contagem,
  soma: decimalString,
});
export type LancamentosDaLinha = z.infer<typeof lancamentosDaLinhaSchema>;

// ---------------------------------------------------------------- resumo do card

const maiorCategoriaSchema = z.object({ nome: z.string(), total: decimalString, percentual }).nullable();

export const ladoDoResumoSchema = z.object({
  total: decimalString,
  quantidade: contagem,
  /** A maior categoria do lado (somando a mesma categoria em todos os grupos) e o percentual dela no total do lado. */
  maiorCategoria: maiorCategoriaSchema,
});
export type LadoDoResumo = z.infer<typeof ladoDoResumoSchema>;

/** O que o card e a linha da lista mostram: o período resolvido, os totais de cada lado, o saldo e a maior categoria. */
export const resumoDoRelatorioSchema = z.object({
  periodo: diasDoPeriodoSchema,
  base: baseDoRelatorioSchema,
  tipo: tipoDeLancamentoSchema.nullable(),
  entradas: ladoDoResumoSchema.nullable(),
  saidas: ladoDoResumoSchema.nullable(),
  /** Nulo quando o relatório é de um lado só. */
  saldo: decimalComSinal.nullable(),
});
export type ResumoDoRelatorio = z.infer<typeof resumoDoRelatorioSchema>;

/**
 * `GET /financeiro/relatorios/salvos`: os mais recentes (200), cada um com o resumo calculado na sessão de quem lê.
 * Se o resumo de um relatório não puder ser calculado (um teto de janelas estourado, uma falha do banco), o `resumo`
 * vem nulo e o `erro` traz o motivo legível: o card daquele relatório mostra o erro e os outros seguem.
 */
export const relatorioSalvoComResumoSchema = z.object({
  relatorio: relatorioSalvoSchema,
  resumo: resumoDoRelatorioSchema.nullable(),
  erro: z.string().min(1).optional(),
}).superRefine((item, ctx) => {
  if ((item.resumo === null) !== (item.erro !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["erro"], message: "O erro vem junto com o resumo nulo, e só nesse caso." });
  }
});
export type RelatorioSalvoComResumo = z.infer<typeof relatorioSalvoComResumoSchema>;

export const listarRelatoriosSalvosRespostaSchema = z.object({
  hoje: diaDoCalendario,
  itens: z.array(relatorioSalvoComResumoSchema),
  /** Quantos existem, que pode passar do teto da lista. */
  total: contagem,
});
export type ListarRelatoriosSalvosResposta = z.infer<typeof listarRelatoriosSalvosRespostaSchema>;

// ---------------------------------------------------------------- opções dos filtros

/** Uma categoria do plano de contas, para os filtros de grupo e categoria (vão por código). */
export const opcaoDeCategoriaSchema = z.object({
  empresa: companyKeySchema,
  codigo: z.string(),
  nome: z.string(),
  tipo: tipoDeCategoriaSchema,
  natureza: naturezaDeCategoriaSchema,
  grupo: z.object({ codigo: z.string(), nome: z.string() }),
  ativa: z.boolean(),
});
export type OpcaoDeCategoria = z.infer<typeof opcaoDeCategoriaSchema>;

const listaDeOpcoes = <T extends z.ZodType>(item: T) => z.object({ itens: z.array(item), total: contagem });

/**
 * `GET /financeiro/relatorios/opcoes`: o plano e as listas dos filtros com movimento, até 500 cada (`total` diz
 * quantos existem). Projeto e conta levam a empresa, para o filtro de empresa estreitar as opções.
 */
export const opcoesDosRelatoriosSchema = z.object({
  plano: z.array(opcaoDeCategoriaSchema),
  fornecedores: listaDeOpcoes(pessoaOuCoisa),
  clientes: listaDeOpcoes(pessoaOuCoisa),
  projetos: listaDeOpcoes(pessoaOuCoisa.extend({ empresa: companyKeySchema })),
  contas: listaDeOpcoes(pessoaOuCoisa.extend({ empresa: companyKeySchema })),
});
export type OpcoesDosRelatorios = z.infer<typeof opcoesDosRelatoriosSchema>;

// ---------------------------------------------------------------- consultas HTTP do motor (R3a)

/** Os filtros em lista viajam na query separados por vírgula (`empresa=plugga,waze`); a chave repetida também vale. */
const FILTROS_EM_LISTA: ReadonlySet<string> = new Set(["empresa", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta"]);
const CAMPOS_DO_PERIODO = ["atalho", "de", "ate"] as const;

function emLista(valor: unknown): unknown {
  const partes = (Array.isArray(valor) ? valor : [valor]).flatMap((parte) => (typeof parte === "string" ? parte.split(",") : [parte]));
  return partes.map((parte) => (typeof parte === "string" ? parte.trim() : parte)).filter((parte) => parte !== "");
}

/**
 * A definição de um relatório como a query a leva: `modelo`, o período (`atalho` OU `de` e `ate`) e os filtros soltos
 * (`base`, `empresa=plugga,waze`, `fornecedor=id,id`...). `reservadas` são as chaves que a rota lê à parte. Qualquer
 * outra chave vai para os filtros, onde o modelo a recusa.
 */
function definicaoDaQuery(bruto: unknown, reservadas: readonly string[] = []): unknown {
  if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return bruto;
  const query = bruto as Record<string, unknown>;
  const periodo: Record<string, unknown> = {};
  const filtros: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(query)) {
    if (chave === "modelo" || reservadas.includes(chave)) continue;
    if ((CAMPOS_DO_PERIODO as readonly string[]).includes(chave)) periodo[chave] = valor;
    else filtros[chave] = FILTROS_EM_LISTA.has(chave) ? emLista(valor) : valor;
  }
  return { modelo: query.modelo, filtros, periodo };
}

/** `GET /financeiro/relatorios/resultado`: a definição do relatório na query, validada como a do relatório salvo. */
export const resultadoDoRelatorioQuerySchema = z.preprocess((bruto) => definicaoDaQuery(bruto), definicaoDoRelatorioSchema);
export type ResultadoDoRelatorioQuery = DefinicaoDoRelatorio;

/**
 * `GET /financeiro/relatorios/resultado/lancamentos`: a definição do relatório, o lado e as chaves (opacas) do grupo e
 * da linha que o resultado devolveu. O servidor refaz a chave no banco, sem interpretá-la.
 */
export const lancamentosDaLinhaQuerySchema = z.preprocess(
  (bruto) => {
    const definicao = definicaoDaQuery(bruto, ["lado", "chaveDoGrupo", "chaveDaLinha"]);
    if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return definicao;
    const { lado, chaveDoGrupo, chaveDaLinha } = bruto as Record<string, unknown>;
    return { definicao, lado, chaveDoGrupo, chaveDaLinha };
  },
  z.object({
    definicao: definicaoDoRelatorioSchema,
    lado: tipoDeLancamentoSchema,
    chaveDoGrupo: z.string().min(1).max(300),
    chaveDaLinha: z.string().min(1).max(300),
  }).strict(),
);
export type LancamentosDaLinhaQuery = z.infer<typeof lancamentosDaLinhaQuerySchema>;

/** `GET /financeiro/relatorios/opcoes`: as empresas estreitam o plano, os projetos e as contas; a busca olha o nome nas quatro listas. */
export const opcoesDosRelatoriosQuerySchema = z.preprocess(
  (bruto) => (typeof bruto === "object" && bruto !== null && !Array.isArray(bruto) && "empresa" in bruto ? { ...bruto, empresa: emLista((bruto as { empresa: unknown }).empresa) } : bruto),
  z.object({
    empresa: z.array(companyKeySchema).max(2).optional(),
    busca: z.string().trim().max(100).optional(),
  }).strict(),
);
export type OpcoesDosRelatoriosQuery = z.infer<typeof opcoesDosRelatoriosQuerySchema>;
