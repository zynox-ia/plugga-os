import { z } from "zod";

import { diaDoCalendario } from "./compras.js";
import { chaveDeAcessoSchema, modeloDaNotaSchema, normalizarNumeroDaNota, numeroDaNotaSchema, serieDaNotaSchema, type ModeloDaNota, modelosDeNota } from "./notas-fiscais-campos.js";
import { VALOR_MAXIMO_DO_LANCAMENTO, etapaDeLancamentoSchema, tipoDeLancamentoSchema } from "./financeiro.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, uuid } from "./primitivas.js";

/**
 * Notas fiscais do Financeiro (PLU-361), em `/financeiro/notas-fiscais`: a lista das notas da
 * empresa, em dois lados. Entradas são as notas de receita, emitidas pela empresa para um
 * cliente do CRM; saídas são as notas de despesa, recebidas de um fornecedor de Suprimentos.
 * É o mesmo sentido de Lançamentos.
 *
 * Uma nota é registrada à mão (com o arquivo PDF ou XML, se houver) e pode acompanhar um
 * lançamento da mesma empresa e do mesmo sentido; a ficha da cobrança e esta lista são o
 * mesmo registro. Nota não se apaga: corrige-se com histórico (antes e depois), cancela-se
 * com motivo (continua na lista, fora dos totais e sem vínculo) ou, só se foi registrada por
 * engano, "exclui-se" com motivo (some da lista e fica no histórico). Quem tem a tela Fiscal
 * vê as duas listas e registra; corrigir, cancelar e excluir são da gerência do Financeiro.
 *
 * Dinheiro como texto decimal ("1500.00"), como no resto do módulo. Dia como "AAAA-MM-DD".
 */

export { chaveDeAcessoSchema, modeloDaNotaSchema, modelosDeNota, normalizarNumeroDaNota, numeroDaNotaSchema, serieDaNotaSchema };
export type { ModeloDaNota };

export const estadosDaNota = ["viva", "cancelada"] as const;
export const estadoDaNotaSchema = z.enum(estadosDaNota);
export type EstadoDaNota = z.infer<typeof estadoDaNotaSchema>;

export const ARQUIVO_DA_NOTA_MAX_BYTES = 25 * 1024 * 1024;
export const MOTIVO_DA_NOTA_MAX = 500;
/** O corpo multipart de um envio de nota: o arquivo mais o JSON `dados` e a moldura do multipart (1 MiB de folga). A web recusa o que passa disto antes de ler. */
export const CORPO_MAXIMO_DO_ENVIO_DA_NOTA_BYTES = ARQUIVO_DA_NOTA_MAX_BYTES + 1024 * 1024;
export const LIMITE_PADRAO_DA_LISTA_DE_NOTAS = 200;
export const LIMITE_MAXIMO_DA_LISTA_DE_NOTAS = 500;

// ---------------------------------------------------------------- campos

const valorDaNota = decimalString
  .refine((v) => Number(v) > 0, "O valor da nota precisa ser maior que zero.")
  .refine((v) => v.split(".")[0]!.replace(/^0+(?=\d)/, "").length <= VALOR_MAXIMO_DO_LANCAMENTO.split(".")[0]!.length, "Valor acima do máximo de R$ 999.999.999.999,99.");

const motivo = z.string().trim().min(1, "Informe o motivo.").max(MOTIVO_DA_NOTA_MAX, `O motivo tem até ${MOTIVO_DA_NOTA_MAX} caracteres.`);

// ---------------------------------------------------------------- entrada

/** O campo `dados` do multipart: um JSON em texto. */
const jsonEmTexto = z.string().transform((texto, ctx) => {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: "O campo dados não é um JSON válido." });
    return z.NEVER;
  }
});

/**
 * `POST financeiro/notas-fiscais` (multipart: `dados` em JSON e, se houver, `arquivo`). Quem
 * registra e quando vêm da sessão. O cliente (entrada) ou o fornecedor (saída) vai em
 * `contraparteId`. O lançamento é opcional, da mesma empresa e do mesmo sentido.
 */
export const criarNotaSchema = z.object({
  tipo: tipoDeLancamentoSchema,
  empresa: companyKeySchema,
  modelo: modeloDaNotaSchema,
  numero: numeroDaNotaSchema,
  serie: serieDaNotaSchema.nullable().optional(),
  chaveDeAcesso: chaveDeAcessoSchema.nullable().optional(),
  emitidaEm: diaDoCalendario,
  valor: valorDaNota,
  contraparteId: uuid,
  lancamentoId: uuid.nullable().optional(),
}).strict();
export type CriarNota = z.infer<typeof criarNotaSchema>;

/**
 * `PATCH financeiro/notas-fiscais/:id`: a correção, com motivo. Tipo e empresa não mudam (para
 * isso, exclui-se a nota registrada por engano e registra-se de novo). O que mudar fica no
 * histórico, com o antes e o depois.
 */
export const editarNotaSchema = z.object({
  modelo: modeloDaNotaSchema,
  numero: numeroDaNotaSchema,
  serie: serieDaNotaSchema.nullable(),
  chaveDeAcesso: chaveDeAcessoSchema.nullable(),
  emitidaEm: diaDoCalendario,
  valor: valorDaNota,
  contraparteId: uuid,
  lancamentoId: uuid.nullable(),
}).partial().extend({ motivo }).strict()
  .refine((v) => Object.keys(v).some((k) => k !== "motivo"), { message: "Nada para corrigir.", path: ["motivo"] });
export type EditarNota = z.infer<typeof editarNotaSchema>;

/**
 * O corpo multipart da correção: `dados` é o JSON de `editarNotaSchema`, em texto, e o `arquivo` (opcional) é o
 * PDF ou XML novo, que troca o da nota junto com a correção. Uma nota com XML de NF-e anexado só aceita número,
 * série ou chave diferentes dos do XML se vier o XML novo na mesma correção.
 */
export const editarNotaCorpoSchema = z.object({ dados: jsonEmTexto.pipe(editarNotaSchema) }).strict();
export type EditarNotaCorpo = z.infer<typeof editarNotaCorpoSchema>;

/** O corpo multipart do registro: `dados` é o JSON de `criarNotaSchema`, em texto (o arquivo vem em outro campo). */
export const registrarNotaCorpoSchema = z.object({ dados: jsonEmTexto.pipe(criarNotaSchema) }).strict();
export type RegistrarNotaCorpo = z.infer<typeof registrarNotaCorpoSchema>;

/** `POST financeiro/notas-fiscais/:id/cancelar`: a nota continua na lista, com selo, fora dos totais e sem vínculo. */
export const cancelarNotaSchema = z.object({ motivo }).strict();
export type CancelarNota = z.infer<typeof cancelarNotaSchema>;

/** `POST financeiro/notas-fiscais/:id/excluir`: só para a nota registrada por engano; some da lista e fica no histórico. */
export const MOTIVO_DA_NOTA_EXCLUIDA_SEM_MOTIVO = "Registrada por engano.";
/** O motivo é opcional na exclusão (Figma 05H não pergunta): sem ele, grava "Registrada por engano.". */
export const excluirNotaSchema = z.object({ motivo: motivo.optional() }).strict();
export type ExcluirNota = z.infer<typeof excluirNotaSchema>;

const inteiroDaQuery = (max: number) => z.coerce.number().int().min(0).max(max);

export const situacoesDaListaDeNotas = ["todas", "sem_lancamento", "sem_arquivo", "canceladas"] as const;
export const situacaoDaListaDeNotasSchema = z.enum(situacoesDaListaDeNotas);
export type SituacaoDaListaDeNotas = z.infer<typeof situacaoDaListaDeNotasSchema>;
export const colunasDaListaDeNotas = ["emissao", "numero", "valor"] as const;
export const colunaDaListaDeNotasSchema = z.enum(colunasDaListaDeNotas);
export type ColunaDaListaDeNotas = z.infer<typeof colunaDaListaDeNotasSchema>;

/** `GET financeiro/notas-fiscais`: um lado por vez; `de` e `ate` são dias de emissão (inclusive). */
export const listarNotasQuerySchema = z.object({
  lado: tipoDeLancamentoSchema,
  empresa: companyKeySchema.optional(),
  de: diaDoCalendario.optional(),
  ate: diaDoCalendario.optional(),
  /** O número da nota ou o nome do cliente ou fornecedor. */
  busca: z.string().trim().max(100).optional(),
  /** Todas, só as sem lançamento, só as sem arquivo ou só as canceladas (a viva e a cancelada ficam na lista; "todas" traz as duas). */
  situacao: situacaoDaListaDeNotasSchema.default("todas"),
  ordenar: colunaDaListaDeNotasSchema.default("emissao"),
  ordem: z.enum(["asc", "desc"]).default("desc"),
  limite: inteiroDaQuery(LIMITE_MAXIMO_DA_LISTA_DE_NOTAS).pipe(z.number().min(1)).default(LIMITE_PADRAO_DA_LISTA_DE_NOTAS),
  deslocamento: inteiroDaQuery(1_000_000).default(0),
}).strict().refine((q) => !q.de || !q.ate || q.de <= q.ate, { message: "O dia inicial não pode ser depois do final.", path: ["de"] });
export type ListarNotasQuery = z.infer<typeof listarNotasQuerySchema>;

/** `GET financeiro/notas-fiscais/opcoes`: o cliente ou fornecedor e os lançamentos que o formulário oferece. */
export const opcoesDasNotasQuerySchema = z.object({
  tipo: tipoDeLancamentoSchema,
  empresa: companyKeySchema.optional(),
  /** Nome do cliente ou fornecedor; o cadastro de clientes é grande demais para um menu inteiro. */
  busca: z.string().trim().max(100).optional(),
  /** Os lançamentos oferecidos: só os desse cliente ou fornecedor, quando já escolhido. */
  contraparteId: uuid.optional(),
}).strict();
export type OpcoesDasNotasQuery = z.infer<typeof opcoesDasNotasQuerySchema>;

// ---------------------------------------------------------------- resposta

const pessoa = z.object({ id: uuid, nome: z.string() });

export const contraparteDaNotaSchema = z.object({
  id: uuid,
  nome: z.string(),
  papel: z.enum(["cliente", "fornecedor"]),
  cidade: z.string().nullable(),
  uf: z.string().nullable(),
});
export type ContraparteDaNota = z.infer<typeof contraparteDaNotaSchema>;

/** O lançamento que a nota acompanha: a cobrança (CR) de uma entrada ou a conta a pagar (CP) de uma saída. */
export const lancamentoDaNotaSchema = z.object({
  id: uuid,
  codigo: z.string(),
  descricao: z.string(),
  valor: z.string(),
  vencimento: diaDoCalendario,
  etapa: etapaDeLancamentoSchema,
  cancelado: z.boolean(),
  /** O nome da categoria do lançamento (a ficha da nota mostra); nulo se ele não tem. */
  categoria: z.string().nullable(),
});
export type LancamentoDaNota = z.infer<typeof lancamentoDaNotaSchema>;

export const arquivoDaNotaSchema = z.object({ nome: z.string(), formato: z.enum(["pdf", "xml"]), tamanho: z.number().int().nonnegative() });
export type ArquivoDaNota = z.infer<typeof arquivoDaNotaSchema>;

export const notaFiscalSchema = z.object({
  id: uuid,
  tipo: tipoDeLancamentoSchema,
  empresa: companyKeySchema,
  modelo: modeloDaNotaSchema,
  numero: z.string(),
  serie: z.string().nullable(),
  chaveDeAcesso: z.string().nullable(),
  emitidaEm: diaDoCalendario,
  valor: z.string(),
  contraparte: contraparteDaNotaSchema,
  lancamento: lancamentoDaNotaSchema.nullable(),
  arquivo: arquivoDaNotaSchema.nullable(),
  estado: estadoDaNotaSchema,
  registrada: z.object({ em: z.string().datetime(), por: pessoa.nullable() }),
  /** Presente quando `estado` é `cancelada`. */
  cancelada: z.object({ em: z.string().datetime(), por: pessoa.nullable(), motivo: z.string() }).nullable(),
  /** O que a pessoa pode fazer com esta nota, para a tela mostrar só o que vale. */
  pode: z.object({ corrigir: z.boolean(), cancelar: z.boolean(), excluir: z.boolean() }),
});
export type NotaFiscal = z.infer<typeof notaFiscalSchema>;

/** Um item do histórico: o que mudou e quando. `campos` traz o antes e o depois de cada campo da correção. */
export const itemDoHistoricoDaNotaSchema = z.object({
  id: uuid,
  tipo: z.enum(["registrada", "corrigida", "arquivo_substituido", "vinculada", "desvinculada", "cancelada", "excluida"]),
  em: z.string().datetime(),
  por: pessoa.nullable(),
  texto: z.string().nullable(),
  /** O que o arquivo disse e a tela vale conferir (CNPJ do XML diferente do da empresa, por exemplo); nunca recusa. */
  avisos: z.array(z.string()),
  campos: z.record(z.string(), z.object({ de: z.string().nullable(), para: z.string().nullable() })),
});
export type ItemDoHistoricoDaNota = z.infer<typeof itemDoHistoricoDaNotaSchema>;

export const notaFiscalDetalhadaSchema = notaFiscalSchema.extend({ historico: z.array(itemDoHistoricoDaNotaSchema) });
export type NotaFiscalDetalhada = z.infer<typeof notaFiscalDetalhadaSchema>;

const resumoDoLado = z.object({ quantidade: z.number().int().nonnegative(), total: z.string(), semLancamento: z.number().int().nonnegative(), semArquivo: z.number().int().nonnegative() });
export type ResumoDoLadoDasNotas = z.infer<typeof resumoDoLado>;

/**
 * A lista de um lado e o resumo dos dois, no recorte de empresa e período (a busca não entra
 * no resumo: ela acha uma nota, não muda o recorte). Cancelada fica na lista e fora dos
 * totais. O lado que a pessoa não alcança vem nulo, e sem os dois lados o saldo também.
 */
export const listaDasNotasSchema = z.object({
  itens: z.array(notaFiscalSchema),
  /** As notas do lado que casam com os filtros, antes do limite. */
  total: z.number().int().nonnegative(),
  resumo: z.object({ entradas: resumoDoLado.nullable(), saidas: resumoDoLado.nullable(), saldo: z.string().nullable() }),
});
export type ListaDasNotas = z.infer<typeof listaDasNotasSchema>;

export const opcoesDasNotasSchema = z.object({
  /** Os motivos de cancelamento já usados (do mais recente ao mais antigo, sem repetição): nada vem de fábrica, a equipe cria digitando. */
  motivosDeCancelamento: z.array(z.string()),
  /** O que a busca (ou, nas saídas, a lista dos ativos) oferece para ESCOLHER: só o que casa com ela. */
  contrapartes: z.array(contraparteDaNotaSchema),
  /** O cliente ou fornecedor dos lançamentos oferecidos, só para a tela mostrar o nome ao partir do lançamento; não é resultado de busca. */
  referenciadas: z.array(contraparteDaNotaSchema),
  /** Os lançamentos que a nota pode acompanhar; `notaNumero` é o da nota que já o acompanha (desligado na tela). */
  lancamentos: z.array(z.object({
    id: uuid,
    codigo: z.string(),
    empresa: companyKeySchema,
    contraparteId: uuid.nullable(),
    descricao: z.string(),
    valor: z.string(),
    vencimento: diaDoCalendario,
    etapa: etapaDeLancamentoSchema,
    notaNumero: z.string().nullable(),
    /** O dia em que foi pago ou recebido (a janela Vincular diz "recebido em 16 dez"); nulo se ainda não foi. */
    liquidadoEm: diaDoCalendario.nullable(),
  })),
});
export type OpcoesDasNotas = z.infer<typeof opcoesDasNotasSchema>;

/** `POST financeiro/notas-fiscais/arquivos`: o zip dos arquivos das notas escolhidas (as sem arquivo ficam de fora). */
export const baixarArquivosDasNotasSchema = z.object({
  ids: z.array(uuid).min(1).max(200),
  formato: z.enum(["todos", "pdf", "xml"]).default("todos"),
}).strict();
export type BaixarArquivosDasNotas = z.infer<typeof baixarArquivosDasNotasSchema>;

// ---------------------------------------------------------------- arquivo

export type FormatoDoArquivoDaNota = "pdf" | "xml";

/**
 * Quantos bytes do começo do arquivo decidem o formato (`formatoDoArquivoDaNota`): a API e o navegador leem o mesmo trecho, de modo que
 * um XML com prólogo longo (BOM, espaços, comentários) não é aceito por um e recusado pelo outro.
 */
export const INICIO_DO_ARQUIVO_DA_NOTA_BYTES = 64 * 1024;

/**
 * O formato pelo conteúdo, nunca pelo nome: PDF começa com "%PDF-" (depois do BOM); XML começa, depois do BOM e de espaços, por `<`
 * seguido de letra, de `?` (declaração ou instrução de processamento) ou de `!--` (comentário). Só a triagem: quem decide se é
 * um XML bem formado, e de que tipo, é o leitor (`lerXmlDaNota`). `<!DOCTYPE` e `<![CDATA[` no início não são XML de nota.
 */
export function formatoDoArquivoDaNota(inicio: Uint8Array): FormatoDoArquivoDaNota | null {
  let i = inicio[0] === 0xef && inicio[1] === 0xbb && inicio[2] === 0xbf ? 3 : 0;
  const texto = (de: number, n: number) => String.fromCharCode(...inicio.slice(de, de + n));
  if (texto(i, 5) === "%PDF-") return "pdf";
  while (i < inicio.length && [0x20, 0x09, 0x0a, 0x0d].includes(inicio[i]!)) i++;
  if (inicio[i] !== 0x3c) return null;
  if (inicio[i + 1] === 0x3f || texto(i, 4) === "<!--") return "xml";
  return /[A-Za-z]/.test(texto(i + 1, 1)) ? "xml" : null;
}
