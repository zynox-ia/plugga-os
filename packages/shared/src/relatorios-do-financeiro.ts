import { z } from "zod";

import { diaDoCalendario } from "./compras.js";
import {
  codigoDaCategoriaSchema, naturezaDeCategoriaSchema, tipoDeCategoriaSchema, tipoDeLancamentoSchema,
  type TipoDeLancamento,
} from "./financeiro.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, isoDate, uuid } from "./primitivas.js";

/** Relatórios do Financeiro (PLU-360), em `/financeiro/relatorios`: o contrato do motor, dos relatórios salvos e da exportação. */

/**
 * A faixa de dias aceita: larga para qualquer relatório do negócio, e longe dos
 * extremos do calendário (o dia seguinte a 9999-12-31 nem cabe no formato).
 */
export const PRIMEIRO_DIA_DO_RELATORIO = "2000-01-01";
export const ULTIMO_DIA_DO_RELATORIO = "2100-12-31";
const diaDoRelatorio = diaDoCalendario.refine((dia) => dia >= PRIMEIRO_DIA_DO_RELATORIO && dia <= ULTIMO_DIA_DO_RELATORIO, "Escolha um dia entre 01/01/2000 e 31/12/2100.");
/** Percentual sobre o total da seção, com uma casa ("12.5"). */
const percentual = z.string().regex(/^\d{1,3}\.\d$/);

// =====================================================================================================================
// Relatórios v3 (PLU-360, fatia R2): os 8 modelos, o filtro por modelo, o período, o resultado, o resumo do card, os
// relatórios e modelos da equipe e as opções dos filtros. O contrato é o que a tela aprovada mostra.
//
// A tela Relatórios mostra tudo (decisão A6): quem tem `financeiro.relatorios` vê entradas e saídas, só leitura, mesmo
// sem Contas a pagar/receber. Por isso os lados NÃO são nuláveis por acesso e não há estado "sem acesso": um lado só
// é nulo quando o modelo não o usa (Saídas por fornecedor não tem entradas; o filtro "só entradas" não tem saídas).
// =====================================================================================================================

/** Tetos (D8 do plano): as listas de cada filtro, as opções, os relatórios da lista, os lançamentos, as janelas e a exportação. */
export const LIMITE_DAS_LISTAS_DO_FILTRO = 50;
export const LIMITE_DAS_OPCOES_DO_RELATORIO = 500;
export const LIMITE_DOS_RELATORIOS_SALVOS = 200;
/**
 * O prazo total para a API calcular os resumos da lista dos relatórios (PLU-360). Cabe no tempo máximo de uma leitura da web
 * (15 s), com folga para a fila do pool e a resposta: um lote que não termina nele vira erro só nos cards dele, em vez de a
 * web cortar a lista inteira antes de a API responder.
 */
export const PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS = 10_000;
/** Os modelos da equipe do seletor do modal: teto próprio, que os relatórios não consomem. */
export const LIMITE_DOS_MODELOS_DA_EQUIPE = 200;
/** Os lançamentos de uma linha expandida. */
export const LIMITE_DOS_LANCAMENTOS_DO_RELATORIO = 500;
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

/**
 * Os lados que o relatório lê: o `tipo`, menos o que os filtros excluem (cliente só existe na entrada, fornecedor só na
 * saída). Cliente e fornecedor juntos não deixam lado nenhum. A API e a tela usam a mesma regra.
 */
export function ladosDoRelatorio(
  modelo: ModeloDeRelatorio,
  filtros: { tipo?: TipoDeLancamento | undefined; cliente?: readonly string[] | undefined; fornecedor?: readonly string[] | undefined },
): TipoDeLancamento[] {
  const tipo = tipoDoRelatorio(modelo, filtros);
  const lados: TipoDeLancamento[] = [];
  if (tipo !== "saida" && !filtros.fornecedor?.length) lados.push("entrada");
  if (tipo !== "entrada" && !filtros.cliente?.length) lados.push("saida");
  return lados;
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
  /**
   * Só nas entradas: o desconto dado e o imposto retido no recebimento das cobranças do recorte, em linha própria. Não entram em
   * `total`, `realizado` nem `emAberto`: não são dinheiro que entrou nem que falta.
   */
  desconto: decimalString.optional(),
  impostoRetido: decimalString.optional(),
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

// ---------------------------------------------------------------- série por semana (07E)

/** A janela da série: a semana (padrão) ou o mês (período longo ou base Competência, que só tem o mês). */
export const janelasDaSerie = ["semana", "mes"] as const;
export const janelaDaSerieSchema = z.enum(janelasDaSerie);
export type JanelaDaSerie = z.infer<typeof janelaDaSerieSchema>;
/** Acima de tantas semanas no período a série passa a ser mensal (um trimestre cabe em semanas; um ano, em meses). */
export const LIMITE_DE_SEMANAS_DA_SERIE = 14;

/**
 * Uma janela da série. As semanas são as ISO (começam na segunda) cortadas pelo período: dezembro de 2026 dá 1 a 6, 7 a 13,
 * 14 a 20, 21 a 27 e 28 a 31. `inicio` e `fim` são os dias já cortados; `rotulo` é o texto do eixo ("1 a 6", "30/11 a 6/12",
 * "dez" ou "dez/26"). Janela sem movimento vem com zero (`0.00`), e o lado que o relatório não lê, nulo.
 */
export const pontoDaSerieSchema = z.object({
  chave: z.string(),
  rotulo: z.string(),
  inicio: diaDoCalendario,
  fim: diaDoCalendario,
  entradas: decimalString.nullable(),
  saidas: decimalString.nullable(),
});
export type PontoDaSerie = z.infer<typeof pontoDaSerieSchema>;

/**
 * `GET /financeiro/relatorios/resultado/serie`: a definição do relatório (a query do `/resultado`) e o `hoje` opcional; a série
 * de entradas e saídas por semana (ou por mês), do primeiro ao último dia do período, na mesma base, nos mesmos filtros e nos
 * mesmos lados do resultado. Sem agrupamento: é sempre por janela.
 */
export const serieDoRelatorioSchema = z.object({
  hoje: diaDoCalendario,
  periodo: diasDoPeriodoSchema,
  janela: janelaDaSerieSchema,
  pontos: z.array(pontoDaSerieSchema),
});
export type SerieDoRelatorio = z.infer<typeof serieDoRelatorioSchema>;

// ---------------------------------------------------------------- miniatura do card (07A)

/**
 * Uma fatia da miniatura: o grupo (ou a categoria, ver `unidadeDasPartes` em `relatorios-graficos`) com o total e o percentual
 * sobre o total do lado. `outros` é a última fatia, a soma do que ficou fora das maiores. Os nomes vêm do cadastro, nunca do código.
 */
export const parteDaMiniaturaSchema = z.object({ nome: z.string(), total: decimalString, percentual, outros: z.boolean() });
export type ParteDaMiniatura = z.infer<typeof parteDaMiniaturaSchema>;

/** O total do lado e as maiores fatias (até 4 mais "Outros"), do maior para o menor. */
export const ladoDaMiniaturaSchema = z.object({ total: decimalString, partes: z.array(parteDaMiniaturaSchema) });
export type LadoDaMiniatura = z.infer<typeof ladoDaMiniaturaSchema>;

/** Uma janela do fluxo ou do comparativo; o lado que o relatório não lê vem nulo. */
export const pontoDaMiniaturaSchema = z.object({ inicio: diaDoCalendario, entradas: decimalString.nullable(), saidas: decimalString.nullable() });
export type PontoDaMiniatura = z.infer<typeof pontoDaMiniaturaSchema>;

/** Quantos pontos a miniatura de série leva (os mais recentes). */
export const LIMITE_DE_PONTOS_DA_MINIATURA = 40;
/** Quantas fatias maiores a miniatura leva antes de agrupar o resto em "Outros". */
export const LIMITE_DE_PARTES_DA_MINIATURA = 4;

/**
 * O que o card de cada modelo desenha (07A), calculado pela API a partir dos mesmos dados do resultado (a mesma consulta do
 * resumo, sem número inventado). União discriminada por `modelo`; sem dados no período a miniatura vem vazia (totais `0.00`,
 * listas vazias) e o card mostra o estado vazio:
 *  - `categorias`: barras Entradas/Saídas com o total e as fatias de cada lado;
 *  - `impostos`, `fornecedor`, `cliente`: o `lado` que o modelo usa (impostos e fornecedor: saídas; cliente: entradas) com as fatias,
 *    para o anel de modalidades e as barras por fornecedor ou cliente (nulo se os filtros excluem o lado);
 *  - `projeto`: como `categorias`, por projeto: o total de cada lado é o do relatório e os projetos menores vão em "Outros" (só no agrupamento por projeto; senão os dois lados nulos);
 *  - `fluxo`: colunas por janela, entradas e saídas (só no agrupamento por período; senão vazio), com a `janela`;
 *  - `abertas`: as quatro faixas de atraso, a receber e a pagar (só no agrupamento por atraso; senão vazio);
 *  - `comparativo`: série por janela com entradas, saídas e resultado (só no agrupamento por período; senão vazio).
 */
export const miniaturaDoRelatorioSchema = z.discriminatedUnion("modelo", [
  z.object({ modelo: z.literal("categorias"), entradas: ladoDaMiniaturaSchema.nullable(), saidas: ladoDaMiniaturaSchema.nullable() }),
  z.object({ modelo: z.literal("impostos"), lado: ladoDaMiniaturaSchema.nullable() }),
  z.object({ modelo: z.literal("fornecedor"), lado: ladoDaMiniaturaSchema.nullable() }),
  z.object({ modelo: z.literal("cliente"), lado: ladoDaMiniaturaSchema.nullable() }),
  z.object({ modelo: z.literal("projeto"), entradas: ladoDaMiniaturaSchema.nullable(), saidas: ladoDaMiniaturaSchema.nullable() }),
  z.object({ modelo: z.literal("fluxo"), janela: janelaDoRelatorioSchema.nullable(), pontos: z.array(pontoDaMiniaturaSchema) }),
  z.object({
    modelo: z.literal("abertas"),
    faixas: z.array(z.object({ faixa: faixaDeAtrasoSchema, aReceber: decimalString.nullable(), aPagar: decimalString.nullable() })),
  }),
  z.object({
    modelo: z.literal("comparativo"),
    janela: janelaDoRelatorioSchema.nullable(),
    pontos: z.array(pontoDaMiniaturaSchema.extend({ resultado: decimalComSinal.nullable() })),
  }),
]);
export type MiniaturaDoRelatorio = z.infer<typeof miniaturaDoRelatorioSchema>;

/** O que o card e a linha da lista mostram: o período resolvido, os totais de cada lado, o saldo, a maior categoria e a miniatura do modelo. */
export const resumoDoRelatorioSchema = z.object({
  periodo: diasDoPeriodoSchema,
  base: baseDoRelatorioSchema,
  tipo: tipoDeLancamentoSchema.nullable(),
  entradas: ladoDoResumoSchema.nullable(),
  saidas: ladoDoResumoSchema.nullable(),
  /** Nulo quando o relatório é de um lado só. */
  saldo: decimalComSinal.nullable(),
  /** O gráfico do card (07A), do modelo do relatório. */
  miniatura: miniaturaDoRelatorioSchema,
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
  // O modelo da equipe é só um ponto de partida do seletor: não tem resumo e não tem erro de resumo.
  if (item.relatorio.especie === "modelo") {
    if (item.resumo !== null || item.erro !== undefined) ctx.addIssue({ code: "custom", path: ["resumo"], message: "O modelo da equipe não tem resumo." });
    return;
  }
  if ((item.resumo === null) !== (item.erro !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["erro"], message: "O erro vem junto com o resumo nulo, e só nesse caso." });
  }
});
export type RelatorioSalvoComResumo = z.infer<typeof relatorioSalvoComResumoSchema>;

/**
 * `GET /financeiro/relatorios/salvos?especie=relatorio|modelo`. Cada espécie tem o próprio teto (`total` conta só a espécie):
 * os relatórios (200) vêm com o resumo; os modelos (200) vêm sem. Sem `especie`, a lista mistura as duas (200, os mais
 * recentes), e o modelo sem resumo.
 */
export const listarRelatoriosSalvosQuerySchema = z.object({ especie: especieDeRelatorioSchema.optional() }).strict();
export type ListarRelatoriosSalvosQuery = z.infer<typeof listarRelatoriosSalvosQuerySchema>;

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
/** O dia de referência da leitura (`hoje`), que a rota lê à parte: nunca é filtro do relatório. */
const CHAVE_DO_HOJE = "hoje";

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
    if (chave === "modelo" || chave === CHAVE_DO_HOJE || reservadas.includes(chave)) continue;
    if ((CAMPOS_DO_PERIODO as readonly string[]).includes(chave)) periodo[chave] = valor;
    else filtros[chave] = FILTROS_EM_LISTA.has(chave) ? emLista(valor) : valor;
  }
  return { modelo: query.modelo, filtros, periodo };
}

/**
 * O `hoje` que a ficha aberta leva nas expansões e na exportação (`?hoje=AAAA-MM-DD`): o dia que o resultado devolveu,
 * para a situação e o atraso não mudarem na virada da meia-noite com a ficha aberta. Opcional; a API só o aceita se for o
 * hoje ou o dia anterior em Manaus.
 */
export const hojeDaLeituraSchema = diaDoCalendario.optional();

/** `GET /financeiro/relatorios/resultado`: a definição do relatório na query, validada como a do relatório salvo. */
export const resultadoDoRelatorioQuerySchema = z.preprocess((bruto) => definicaoDaQuery(bruto), definicaoDoRelatorioSchema);
export type ResultadoDoRelatorioQuery = DefinicaoDoRelatorio;

/**
 * `GET /financeiro/relatorios/resultado/lancamentos`: a definição do relatório, o lado e as chaves (opacas) do grupo e
 * da linha que o resultado devolveu. O servidor refaz a chave no banco, sem interpretá-la.
 *
 * Sem `chaveDaLinha`, vêm os lançamentos do GRUPO inteiro (todas as linhas dele), do mais recente para o mais antigo
 * (a abertura do grupo nas abas Entradas e Saídas, 07E e 07F); com ela, os da linha, do mais antigo para o mais novo, como
 * sempre. `limite` (1 a 500, padrão 500) corta a lista; `total` e `soma` seguem sendo de todos.
 */
export const lancamentosDaLinhaQuerySchema = z.preprocess(
  (bruto) => {
    const definicao = definicaoDaQuery(bruto, ["lado", "chaveDoGrupo", "chaveDaLinha", "limite"]);
    if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return definicao;
    const { lado, chaveDoGrupo, chaveDaLinha, limite } = bruto as Record<string, unknown>;
    return { definicao, lado, chaveDoGrupo, ...(chaveDaLinha === undefined ? {} : { chaveDaLinha }), ...(limite === undefined ? {} : { limite }) };
  },
  z.object({
    definicao: definicaoDoRelatorioSchema,
    lado: tipoDeLancamentoSchema,
    chaveDoGrupo: z.string().min(1).max(300),
    chaveDaLinha: z.string().min(1).max(300).optional(),
    limite: z.coerce.number().int().min(1).max(LIMITE_DOS_LANCAMENTOS_DO_RELATORIO).optional(),
  }).strict(),
);
export type LancamentosDaLinhaQuery = z.infer<typeof lancamentosDaLinhaQuerySchema>;

/**
 * `GET /financeiro/relatorios/opcoes`: as empresas estreitam o plano, os projetos e as contas; a busca olha o nome nas quatro
 * listas. Com `ids` (até 200), a resposta traz só os itens desses ids (nome e empresa, sem o plano e sem o teto de 500):
 * é como o modal de edição conhece o projeto, a conta, o cliente ou o fornecedor que o relatório salvo guarda e que ficou
 * fora do lote.
 */
export const opcoesDosRelatoriosQuerySchema = z.preprocess(
  (bruto) => {
    if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return bruto;
    const lido = bruto as Record<string, unknown>;
    return { ...lido, ..."empresa" in lido ? { empresa: emLista(lido.empresa) } : {}, ..."ids" in lido ? { ids: emLista(lido.ids) } : {} };
  },
  z.object({
    empresa: z.array(companyKeySchema).max(2).optional(),
    busca: z.string().trim().max(100).optional(),
    ids: z.array(uuid).max(200).optional(),
  }).strict(),
);
export type OpcoesDosRelatoriosQuery = z.infer<typeof opcoesDosRelatoriosQuerySchema>;
