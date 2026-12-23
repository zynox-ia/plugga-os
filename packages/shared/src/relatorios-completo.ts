import { z } from "zod";

import { diaDoCalendario } from "./compras.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, isoDate } from "./primitivas.js";
import { tipoDeLancamentoSchema } from "./financeiro.js";
import { formatoDaPaginaSchema } from "./relatorios-exportacao.js";
import { fluxoDoRelatorioSchema, parteDoFluxoSchema } from "./relatorios-graficos.js";
import {
  agrupamentoDoRelatorioSchema,
  baseDoRelatorioSchema,
  diasDoPeriodoSchema,
  janelaDaSerieSchema,
  pontoDaSerieSchema,
  resultadoDoRelatorioQuerySchema,
  situacaoDoRelatorioSchema,
} from "./relatorios-do-financeiro.js";

/**
 * O relatório completo para folhear (Entrega 7, 07O) e para o PDF (07P e 07Q): o relatório inteiro em páginas, como dados.
 * É o MESMO que o PDF desenha: a tela de folhear e o arquivo mostram os mesmos números, na mesma ordem e com a mesma quantidade
 * de páginas (a numeração "1 de 11" vale para o formato escolhido). Só leitura, gerado a partir do resultado, da série e dos
 * lançamentos do relatório.
 *
 * Ordem das páginas: capa; resumo (com o fluxo "de onde veio, para onde foi" quando há os dois lados); entradas; saídas
 * (cada lado só se o relatório o lê); o que falta receber e pagar (só se algo ficou em aberto); e os lançamentos, do mais
 * recente ao mais antigo, em quantas páginas couberem (`LINHAS_DOS_LANCAMENTOS_POR_PAGINA`).
 */

/** Quantas linhas de lançamento cabem numa página de cada formato (o PDF e a tela dividem assim). */
export const LINHAS_DOS_LANCAMENTOS_POR_PAGINA = { apresentacao: 14, a4: 22 } as const;
/** Quantos lançamentos o relatório completo leva no máximo (os mais recentes); o resto fica no CSV. */
export const LIMITE_DE_LANCAMENTOS_DO_COMPLETO = 500;
/** Quantos lançamentos "Maiores entradas/saídas" e quantos itens "A receber/A pagar" cada página mostra. */
export const LIMITE_DOS_MAIORES_DO_COMPLETO = 5;
export const LIMITE_DOS_PENDENTES_DO_COMPLETO = 4;
/** Quantas fatias a lista "Por categoria" mostra antes de "Outros". */
export const LIMITE_DE_PARTES_DA_LISTA_DO_COMPLETO = 6;

const decimalComSinal = z.string().regex(/^-?\d+\.\d{2}$/);
const contagem = z.number().int().nonnegative();
const margem = z.string().regex(/^-?\d{1,3}\.\d$/).nullable();

/** Um lançamento nas listas do relatório; o `valor` é o que soma na base (o pago ou recebido, se baixado). */
export const lancamentoDoCompletoSchema = z.object({
  codigo: z.string(),
  tipo: tipoDeLancamentoSchema,
  empresa: companyKeySchema,
  descricao: z.string(),
  /** O cliente (entrada) ou o fornecedor (saída). */
  favorecido: z.string().nullable(),
  /** O nome da categoria do lançamento (do cadastro); nulo = sem categoria. */
  categoria: z.string().nullable(),
  situacao: situacaoDoRelatorioSchema,
  /** O dia que enquadra o lançamento na base do relatório. */
  dia: diaDoCalendario,
  /** O vencimento, quando a base o dá (Vencimento); nulo nas outras bases. */
  vencimento: diaDoCalendario.nullable(),
  valor: decimalString,
});
export type LancamentoDoCompleto = z.infer<typeof lancamentoDoCompletoSchema>;

const parteDaListaSchema = parteDoFluxoSchema;

export const paginaDaCapaSchema = z.object({
  tipo: z.literal("capa"),
  titulo: z.string(),
  /** O nome do modelo ("Entradas e saídas por categoria"). */
  subtitulo: z.string(),
  periodo: diasDoPeriodoSchema,
  /** "Plugga e Waze", "Plugga" ou "Waze". */
  empresas: z.string(),
  base: baseDoRelatorioSchema,
  /** Quem criou o relatório salvo; nulo no relatório ainda não salvo. */
  autor: z.string().nullable(),
  geradoEm: isoDate,
  resultado: decimalComSinal.nullable(),
  entradas: decimalString.nullable(),
  saidas: decimalString.nullable(),
  margem,
});
export type PaginaDaCapa = z.infer<typeof paginaDaCapaSchema>;

export const paginaDoResumoSchema = z.object({
  tipo: z.literal("resumo"),
  periodo: diasDoPeriodoSchema,
  base: baseDoRelatorioSchema,
  hoje: diaDoCalendario,
  agrupamento: agrupamentoDoRelatorioSchema,
  resultado: decimalComSinal.nullable(),
  entradas: decimalString.nullable(),
  saidas: decimalString.nullable(),
  margem,
  /** Só com os dois lados. */
  fluxo: fluxoDoRelatorioSchema.nullable(),
  /** Com um lado só, as fatias dele (no lugar do fluxo). */
  partes: z.array(parteDaListaSchema),
});
export type PaginaDoResumo = z.infer<typeof paginaDoResumoSchema>;

export const paginaDoLadoSchema = z.object({
  tipo: z.enum(["entradas", "saidas"]),
  total: decimalString,
  quantidade: contagem,
  /** O que já foi pago ou recebido, o que está a vencer e o que está vencido; somam o `total`. */
  realizado: decimalString,
  aVencer: decimalString,
  vencido: decimalString,
  /** Só nas Entradas: o desconto e o imposto retido, fora do `total` (ver `ladoDoResultadoSchema`). */
  desconto: decimalString.optional(),
  impostoRetido: decimalString.optional(),
  agrupamento: agrupamentoDoRelatorioSchema,
  /** Quantas fatias o lado tem no total (a lista mostra as maiores e "Outros"). */
  quantidadeDePartes: contagem,
  /** "grupo" ou "categoria": a unidade das fatias (ver `unidadeDasPartes`). */
  unidade: z.enum(["grupo", "categoria"]),
  /** A lista "Por categoria": as maiores fatias e "Outros". */
  partes: z.array(parteDaListaSchema),
  /** O meio círculo das Saídas: as 4 maiores fatias e "Outros". */
  anel: z.array(parteDaListaSchema),
  /** Por semana (ou por mês): só nas Entradas; nulo nas Saídas. */
  serie: z.object({ janela: janelaDaSerieSchema, pontos: z.array(pontoDaSerieSchema) }).nullable(),
  /** "Maiores entradas" ou "Maiores saídas": os maiores valores. Vazio se o relatório passou do teto de lançamentos. */
  maiores: z.array(lancamentoDoCompletoSchema),
});
export type PaginaDoLado = z.infer<typeof paginaDoLadoSchema>;

export const itemPendenteSchema = z.object({
  codigo: z.string(),
  descricao: z.string(),
  favorecido: z.string().nullable(),
  situacao: z.enum(["aberta", "vencida"]),
  /** Só quando a base é o Vencimento; nas outras, nulo (a página diz só "em aberto" ou "vencida"). */
  vencimento: diaDoCalendario.nullable(),
  valor: decimalString,
});
export type ItemPendente = z.infer<typeof itemPendenteSchema>;

export const ladoPendenteSchema = z.object({
  total: decimalString,
  aVencer: decimalString,
  vencido: decimalString,
  itens: z.array(itemPendenteSchema),
});
export type LadoPendente = z.infer<typeof ladoPendenteSchema>;

export const paginaDasPendenciasSchema = z.object({
  tipo: z.literal("pendencias"),
  hoje: diaDoCalendario,
  aReceber: ladoPendenteSchema.nullable(),
  aPagar: ladoPendenteSchema.nullable(),
  /** "Como o período deve fechar": o já realizado, o a receber, o a pagar e o resultado previsto. Só com os dois lados. */
  fechamento: z.object({ jaRealizado: decimalComSinal, aReceber: decimalString, aPagar: decimalString, previsto: decimalComSinal }).nullable(),
});
export type PaginaDasPendencias = z.infer<typeof paginaDasPendenciasSchema>;

export const paginaDosLancamentosSchema = z.object({
  tipo: z.literal("lancamentos"),
  /** Quantos lançamentos o relatório tem (todos, mesmo os que o limite deixou fora). */
  total: contagem,
  /** A posição, 1 a 1, da primeira e da última linha desta página na lista inteira; 0 e 0 se a página não tem linhas. */
  de: contagem,
  ate: contagem,
  /** Quantos ficaram fora (acima de `LIMITE_DE_LANCAMENTOS_DO_COMPLETO`, ou todos se passou do teto da exportação). */
  omitidos: contagem,
  /** O recado do que ficou fora, na última página; nulo quando está tudo aqui. */
  aviso: z.string().nullable(),
  linhas: z.array(lancamentoDoCompletoSchema),
});
export type PaginaDosLancamentos = z.infer<typeof paginaDosLancamentosSchema>;

export const paginaDoRelatorioCompletoSchema = z.discriminatedUnion("tipo", [
  paginaDaCapaSchema,
  paginaDoResumoSchema,
  paginaDoLadoSchema.extend({ tipo: z.literal("entradas") }),
  paginaDoLadoSchema.extend({ tipo: z.literal("saidas") }),
  paginaDasPendenciasSchema,
  paginaDosLancamentosSchema,
]);
export type PaginaDoRelatorioCompleto = z.infer<typeof paginaDoRelatorioCompletoSchema>;

/** `GET /financeiro/relatorios/salvos/:id/completo?pagina=` e `GET /financeiro/relatorios/completo?pagina=&modelo=…`. */
export const relatorioCompletoSchema = z.object({
  /** O formato da página: o das linhas por página dos lançamentos e o que o PDF desenha. */
  pagina: formatoDaPaginaSchema,
  nome: z.string(),
  hoje: diaDoCalendario,
  geradoEm: isoDate,
  /** Na ordem de folhear; o total de páginas é o tamanho da lista. */
  paginas: z.array(paginaDoRelatorioCompletoSchema).min(1),
});
export type RelatorioCompleto = z.infer<typeof relatorioCompletoSchema>;

/** `GET /financeiro/relatorios/salvos/:id/completo?pagina=apresentacao|a4` (padrão `apresentacao`). */
export const completoDoRelatorioSalvoQuerySchema = z.object({ pagina: formatoDaPaginaSchema.optional() }).strict();
export type CompletoDoRelatorioSalvoQuery = z.infer<typeof completoDoRelatorioSalvoQuerySchema>;

/** `GET /financeiro/relatorios/completo?pagina=&nome=&modelo=…`: um relatório ainda não salvo (a definição é a do `/resultado`). */
export const completoDoRelatorioQuerySchema = z.preprocess(
  (bruto) => {
    if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return bruto;
    const { nome, pagina, ...definicao } = bruto as Record<string, unknown>;
    return { nome, pagina, definicao };
  },
  z.object({ nome: z.string().trim().min(1).max(100).optional(), pagina: formatoDaPaginaSchema.optional(), definicao: resultadoDoRelatorioQuerySchema }).strict(),
);
export type CompletoDoRelatorioQuery = z.infer<typeof completoDoRelatorioQuerySchema>;
