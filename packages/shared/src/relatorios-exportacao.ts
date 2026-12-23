import { z } from "zod";

import { resultadoDoRelatorioQuerySchema } from "./relatorios-do-financeiro.js";

/**
 * Exportação dos Relatórios do Financeiro (PLU-360, R5): PDF (o resumo: totais e a árvore de grupos e categorias por
 * lado), Excel e CSV (todos os lançamentos do relatório, linha a linha).
 */

export const formatosDeExportacao = ["pdf", "xlsx", "csv"] as const;
export const formatoDeExportacaoSchema = z.enum(formatosDeExportacao, { error: "Escolha pdf, xlsx ou csv." });
export type FormatoDeExportacao = z.infer<typeof formatoDeExportacaoSchema>;

/** O formato da página do PDF (07I): Apresentação, A4 deitado (07P), ou A4 em pé (07Q). Só vale no PDF; padrão `apresentacao`. */
export const formatosDaPagina = ["apresentacao", "a4"] as const;
export const formatoDaPaginaSchema = z.enum(formatosDaPagina, { error: "Escolha apresentacao ou a4." });
export type FormatoDaPagina = z.infer<typeof formatoDaPaginaSchema>;
export const FORMATO_DA_PAGINA_PADRAO: FormatoDaPagina = "apresentacao";
export const rotulosDosFormatosDaPagina: Readonly<Record<FormatoDaPagina, string>> = { apresentacao: "Apresentação", a4: "A4 em pé" };

/** O teto de lançamentos de um Excel ou CSV; acima disso, "reduza o período". */
export const LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO = 20_000;

/** `GET /financeiro/relatorios/salvos/:id/exportar?formato=&pagina=`: a definição é a do relatório salvo; `pagina` só vale no PDF. */
export const exportarRelatorioSalvoQuerySchema = z.object({ formato: formatoDeExportacaoSchema, pagina: formatoDaPaginaSchema.optional() }).strict();
export type ExportarRelatorioSalvoQuery = z.infer<typeof exportarRelatorioSalvoQuerySchema>;

/**
 * `GET /financeiro/relatorios/exportar?formato=&pagina=&modelo=…`: um relatório ainda não salvo; a definição vai na query, a
 * mesma do `/resultado`. `nome` (opcional) é o título do arquivo: a ficha aberta exporta a definição que mostra, com o período
 * já resolvido, e leva o nome do relatório.
 */
export const exportarRelatorioQuerySchema = z.preprocess(
  (bruto) => {
    if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) return bruto;
    const { formato, nome, pagina, ...definicao } = bruto as Record<string, unknown>;
    return { formato, nome, pagina, definicao };
  },
  z.object({
    formato: formatoDeExportacaoSchema,
    nome: z.string().trim().min(1).max(100).optional(),
    pagina: formatoDaPaginaSchema.optional(),
    definicao: resultadoDoRelatorioQuerySchema,
  }).strict(),
);
export type ExportarRelatorioQuery = z.infer<typeof exportarRelatorioQuerySchema>;
