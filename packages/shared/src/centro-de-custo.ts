import { z } from "zod";

import { diaDoCalendario, etapaDeCompraSchema } from "./compras.js";
import type { NaturezaDeCategoria } from "./financeiro.js";
import type { TipoDeObra } from "./obras.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, uuid } from "./primitivas.js";

/**
 * Centro de custo por projeto (PLU-362), em `/financeiro/centro-de-custo`: o que
 * cada projeto (a obra, na tabela `obras`) recebeu, gastou e ainda vai receber e
 * pagar, juntando o que já está vinculado a ele nas origens (o lançamento, a
 * saída de estoque, o pedido de compra). A tela só lê.
 *
 * Os campos são os do tipo `Projeto` e de `resumoDoProjeto` da tela aprovada; a
 * diferença é que o dinheiro vem como string decimal ("1234.50"), não em
 * centavos, e que a lista manda o RESUMO pronto de cada projeto, com as linhas
 * só no detalhe.
 *
 * Regras (as D1 a D8 do plano):
 * - cancelado nunca entra em nenhuma soma;
 * - recebido = o valor recebido; a pagar inclui a conta aberta, ainda não aprovada;
 * - material = o que saiu do estoque para o projeto, por item, menos o que voltou por devolução ao estoque (a entrada de origem
 *   devolução ligada ao projeto): quantidade líquida × custo médio do que saiu (sem custo, 0); o item totalmente devolvido some;
 * - o pedido de compra não soma de novo: o custo dele já está na conta a pagar ou na saída do estoque;
 * - quem tem a tela vê entradas e saídas do projeto, mesmo sem Contas a pagar/receber (B1):
 *   não há lado sem acesso.
 */

// ---------------------------------------------------------------- classe, tipo e situação

/** D1: nenhum marco feito (ou sem marcos) → não iniciado; todos feitos → concluído; senão em andamento. */
export const situacoesDoProjeto = ["nao_iniciado", "em_andamento", "concluido"] as const;
export const situacaoDoProjetoSchema = z.enum(situacoesDoProjeto);
export type SituacaoDoProjeto = z.infer<typeof situacaoDoProjetoSchema>;

export const rotulosDaSituacaoDoProjeto: Readonly<Record<SituacaoDoProjeto, string>> = {
  nao_iniciado: "Não iniciado",
  em_andamento: "Em andamento",
  concluido: "Concluído",
};

export const classesDoProjeto = ["fisico", "servico"] as const;
export const classeDoProjetoSchema = z.enum(classesDoProjeto);
export type ClasseDoProjeto = z.infer<typeof classeDoProjetoSchema>;

export const rotulosDaClasseDoProjeto: Readonly<Record<ClasseDoProjeto, string>> = { fisico: "Projeto físico", servico: "Serviço" };

/** D2: a classe e o nome do tipo de cada `TipoDeObra`. `interno` não tem cliente. */
export const classeETipoDoProjeto: Readonly<Record<TipoDeObra, { classe: ClasseDoProjeto; tipo: string }>> = {
  obra_solar: { classe: "fisico", tipo: "Energia solar" },
  projeto: { classe: "fisico", tipo: "Projeto" },
  manutencao: { classe: "servico", tipo: "Operação e manutenção" },
  gestao_de_energia: { classe: "servico", tipo: "Gestão de energia" },
  interno: { classe: "servico", tipo: "Interno" },
};

// ---------------------------------------------------------------- grupos das saídas

/**
 * D3: o grupo da saída vem da natureza da categoria. Sem categoria, "a classificar";
 * natureza que não é de nenhum grupo (telecom, outros, receita) cai em "outras".
 * Na ordem em que a tela mostra.
 */
export const gruposDaSaida = ["material", "mao_de_obra", "servicos", "locacao", "impostos", "outras", "a_classificar"] as const;
export const grupoDaSaidaSchema = z.enum(gruposDaSaida);
export type GrupoDaSaida = z.infer<typeof grupoDaSaidaSchema>;

export const rotulosDoGrupoDaSaida: Readonly<Record<GrupoDaSaida, string>> = {
  material: "Material e equipamentos",
  mao_de_obra: "Mão de obra",
  servicos: "Serviços de terceiros",
  locacao: "Locação de equipamentos",
  impostos: "Impostos e taxas",
  outras: "Outras despesas",
  a_classificar: "A classificar",
};

const grupoDaNaturezaTabela: Readonly<Record<NaturezaDeCategoria, GrupoDaSaida>> = {
  receita: "outras",
  material: "material",
  servico: "servicos",
  telecom: "outras",
  aluguel: "locacao",
  locacao: "locacao",
  imposto: "impostos",
  pessoal: "mao_de_obra",
  tarifa: "impostos",
  outros: "outras",
};

/** O grupo de uma saída pela natureza da categoria; `null` (sem categoria) vira "a classificar". */
export function grupoDaSaidaPelaNatureza(natureza: NaturezaDeCategoria | null): GrupoDaSaida {
  return natureza === null ? "a_classificar" : grupoDaNaturezaTabela[natureza];
}

// ---------------------------------------------------------------- lista

/** Teto da lista, como em Lançamentos (D8); `total` diz quantos são no filtro. */
export const LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO = 300;

/**
 * `GET /financeiro/centro-de-custo`. A busca olha o nome do projeto, o
 * cliente, o tipo e os códigos das origens (CR-, CP-, PC-, EST-). Os projetos
 * inativos ficam fora.
 */
export const listarProjetosDoCentroQuerySchema = z
  .object({
    empresa: companyKeySchema.optional(),
    clienteId: uuid.optional(),
    situacao: situacaoDoProjetoSchema.optional(),
    busca: z.string().trim().max(120).optional(),
  })
  .strict();
export type ListarProjetosDoCentroQuery = z.infer<typeof listarProjetosDoCentroQuerySchema>;

/** Resultado e resultado previsto podem ser negativos. */
const decimalComSinal = z.string().regex(/^-?\d+\.\d{2}$/, "valor deve ser um decimal com sinal e 2 casas");

const contagem = z.number().int().nonnegative();
const pessoa = z.object({ id: uuid, nome: z.string() });

/** Os números do projeto, só da soma das linhas (o mesmo que `resumoDoProjeto` da tela). */
export const resumoDoProjetoSchema = z.object({
  recebido: decimalString,
  aReceber: decimalString,
  pago: decimalString,
  aPagar: decimalString,
  /** O material que saiu do estoque para o projeto. */
  material: decimalString,
  /** O que já saiu: pago mais o material. */
  gasto: decimalString,
  /** Recebido menos gasto. */
  resultado: decimalComSinal,
  /** Contando o que falta receber e pagar. */
  resultadoPrevisto: decimalComSinal,
  /** Pago, a pagar e material: o que o projeto já comprometeu do orçamento. */
  comprometido: decimalString,
  /** Nulo sem orçamento. `percentual`: o comprometido em % do orçamento, inteiro (passa de 100 no estouro). */
  orcamentoConsumido: z.object({ percentual: contagem, estourou: z.boolean() }).nullable(),
});
export type ResumoDoProjeto = z.infer<typeof resumoDoProjetoSchema>;

/** Quantas linhas há em cada aba do projeto (as canceladas não contam em nenhuma). */
export const contagensDoProjetoSchema = z.object({ entradas: contagem, saidas: contagem, material: contagem, compras: contagem });
export type ContagensDoProjeto = z.infer<typeof contagensDoProjetoSchema>;

/**
 * O projeto na lista: o cabeçalho, o resumo e as contagens. `cliente` é nulo no
 * projeto `interno`. `orcamento` é nulo sem orçamento definido.
 */
export const projetoDoCentroResumoSchema = z.object({
  id: uuid,
  nome: z.string(),
  empresa: companyKeySchema,
  cliente: pessoa.nullable(),
  classe: classeDoProjetoSchema,
  /** O que é o projeto: "Energia solar", "Operação e manutenção"… (D2). */
  tipo: z.string(),
  situacao: situacaoDoProjetoSchema,
  responsavel: pessoa.nullable(),
  inicio: diaDoCalendario.nullable(),
  orcamento: decimalString.nullable(),
  resumo: resumoDoProjetoSchema,
  contagens: contagensDoProjetoSchema,
});
export type ProjetoDoCentroResumo = z.infer<typeof projetoDoCentroResumoSchema>;

/** Os quatro cartões do topo: a soma dos projetos do filtro, e não só dos que cabem no teto. */
export const totaisDoCentroDeCustoSchema = z.object({
  recebido: decimalString,
  aReceber: decimalString,
  gasto: decimalString,
  aPagar: decimalString,
  resultado: decimalComSinal,
  /** Quantos projetos já comprometeram mais que o orçamento. */
  acimaDoOrcamento: contagem,
});
export type TotaisDoCentroDeCusto = z.infer<typeof totaisDoCentroDeCustoSchema>;

export const listarProjetosDoCentroRespostaSchema = z.object({
  /** O dia de hoje em Manaus, para os prazos e vencimentos. */
  hoje: diaDoCalendario,
  itens: z.array(projetoDoCentroResumoSchema),
  /** Quantos são no filtro, que pode passar do teto de itens. */
  total: contagem,
  totais: totaisDoCentroDeCustoSchema,
  /** Os clientes que têm projeto (qualquer filtro à parte), para o filtro de cliente. */
  clientes: z.array(pessoa),
});
export type ListarProjetosDoCentroResposta = z.infer<typeof listarProjetosDoCentroRespostaSchema>;

// ---------------------------------------------------------------- detalhe

export const situacoesDaEntradaDoProjeto = ["recebida", "a_receber", "cancelada"] as const;
export const situacaoDaEntradaDoProjetoSchema = z.enum(situacoesDaEntradaDoProjeto);
export type SituacaoDaEntradaDoProjeto = z.infer<typeof situacaoDaEntradaDoProjetoSchema>;

export const situacoesDaSaidaDoProjeto = ["paga", "a_pagar", "cancelada"] as const;
export const situacaoDaSaidaDoProjetoSchema = z.enum(situacoesDaSaidaDoProjeto);
export type SituacaoDaSaidaDoProjeto = z.infer<typeof situacaoDaSaidaDoProjetoSchema>;

/** Uma cobrança do projeto. O valor é o que foi recebido, na recebida, e o saldo que falta, na a receber (com o já recebido em `recebido`). */
export const entradaDoProjetoSchema = z.object({
  /** O id do lançamento. */
  id: uuid,
  /** CR-0001. */
  codigo: z.string(),
  descricao: z.string(),
  vencimento: diaDoCalendario,
  recebidaEm: diaDoCalendario.nullable(),
  situacao: situacaoDaEntradaDoProjetoSchema,
  valor: decimalString,
  /** O que já entrou: na a receber, a soma dos recebimentos parciais. */
  recebido: decimalString.optional(),
  /** O cobrado do lançamento (o "Valor" e o contrato). Não se deduz das outras somas: com juros o recebido passa dele. */
  cobrado: decimalString,
  observacao: z.string().nullable(),
});
export type EntradaDoProjeto = z.infer<typeof entradaDoProjetoSchema>;

/** De onde a conta nasceu: o pedido de compra do projeto, ou lançada direto no Financeiro (qualquer outra origem). */
export const origemDaSaidaDoProjetoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("pedido_de_compra"), codigo: z.string() }),
  z.object({ tipo: z.literal("avulsa") }),
]);
export type OrigemDaSaidaDoProjeto = z.infer<typeof origemDaSaidaDoProjetoSchema>;

/** Uma conta a pagar do projeto, já no grupo pela natureza da categoria (D3). */
export const saidaDoProjetoSchema = z.object({
  /** O id do lançamento. */
  id: uuid,
  /** CP-0001. */
  codigo: z.string(),
  descricao: z.string(),
  /** O fornecedor. */
  favorecido: z.string(),
  grupo: grupoDaSaidaSchema,
  /** A categoria do plano de contas; nula na conta ainda não classificada (grupo "a classificar"). */
  categoria: z.object({ id: uuid, codigo: z.string(), nome: z.string() }).nullable(),
  vencimento: diaDoCalendario,
  pagaEm: diaDoCalendario.nullable(),
  situacao: situacaoDaSaidaDoProjetoSchema,
  valor: decimalString,
  origem: origemDaSaidaDoProjetoSchema,
  observacao: z.string().nullable(),
  /** A nota fiscal viva ligada à conta (para "Ver nota fiscal"); nulo quando a conta não tem nota. */
  notaId: uuid.nullable(),
});
export type SaidaDoProjeto = z.infer<typeof saidaDoProjetoSchema>;

/**
 * O material de um item no projeto (D5): uma linha por item, com o que saiu do estoque para o projeto menos o que voltou por devolução. A
 * quantidade e o valor são os líquidos; o item totalmente devolvido não aparece.
 */
export const materialDoProjetoSchema = z.object({
  /** O id da movimentação de saída mais recente do item para o projeto (identifica a linha). */
  id: uuid,
  /** O código do item (EST-0001). */
  item: z.string(),
  nome: z.string(),
  /** Até 3 casas. */
  quantidade: z.string().regex(/^\d+(\.\d{1,3})?$/, "quantidade deve ser um decimal com até 3 casas"),
  unidade: z.string(),
  /** O custo médio do que saiu do estoque para o projeto, até 4 casas (o valor líquido ÷ a quantidade líquida); 0 quando o item não tinha custo. */
  custoUnitario: z.string().regex(/^\d+(\.\d{1,4})?$/, "custo deve ser um decimal com até 4 casas"),
  /** O custo líquido do item no projeto, ao centavo: é o que soma no resumo. */
  valor: decimalString,
  /** O dia da saída mais recente. */
  data: diaDoCalendario,
  /** Quem registrou a saída mais recente no Estoque. */
  registradaPor: z.string().nullable(),
  /** O item do Estoque (para devolver, pedir compra e abrir o estoque). */
  itemId: uuid,
  /** A categoria do item ("Material elétrico"); nula se não tem. */
  categoria: z.string().nullable(),
  /** O saldo do item no estoque agora, até 3 casas (Disponível). */
  disponivel: z.string().regex(/^-?\d+(\.\d{1,3})?$/),
  /** O estoque mínimo do item; nulo se não definido. */
  minimo: z.string().regex(/^\d+(\.\d{1,3})?$/).nullable(),
  /** "Normal", "Abaixo do mínimo" (saldo abaixo do mínimo) ou "Zerado" (saldo 0). */
  situacaoDoEstoque: z.enum(["normal", "abaixo_do_minimo", "zerado"]),
  /** O custo médio do item agora (até 4 casas); nulo se o item nunca teve custo. A devolução volta por ele; sem custo, a janela o pede. */
  custoMedioDoItem: z.string().regex(/^\d+(\.\d{1,4})?$/).nullable(),
});
export type MaterialDoProjeto = z.infer<typeof materialDoProjetoSchema>;

/**
 * Onde o custo do pedido aparece neste centro de custo, para não contar duas
 * vezes: na conta a pagar (`conta`), na saída do estoque (`estoque`, o pedido foi
 * atendido pelo estoque) ou em lugar nenhum ainda (`ainda_sem_conta`).
 */
export const custoDaCompraDoProjetoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("conta"), codigo: z.string() }),
  z.object({ tipo: z.literal("estoque") }),
  z.object({ tipo: z.literal("ainda_sem_conta") }),
]);
export type CustoDaCompraDoProjeto = z.infer<typeof custoDaCompraDoProjetoSchema>;

/** Um pedido de compra do projeto (cancelado fora); o valor é o faturado, senão o cotado, senão o orçado (D6). */
export const compraDoProjetoSchema = z.object({
  id: uuid,
  /** PC-0001. */
  codigo: z.string(),
  titulo: z.string(),
  fornecedor: z.string().nullable(),
  /** Uma das 7 etapas do pedido (Pedido gerado → Concluído). */
  etapa: etapaDeCompraSchema,
  valor: decimalString.nullable(),
  custo: custoDaCompraDoProjetoSchema,
});
export type CompraDoProjeto = z.infer<typeof compraDoProjetoSchema>;

/** O projeto inteiro: o resumo da lista mais as linhas das quatro abas. */
export const projetoDoCentroSchema = projetoDoCentroResumoSchema.extend({
  /** O projeto está ativo. O detalhe lê o inativo também (a lista não), e a API só cria entrada ou saída em projeto ativo. */
  ativo: z.boolean(),
  entradas: z.array(entradaDoProjetoSchema),
  saidas: z.array(saidaDoProjetoSchema),
  material: z.array(materialDoProjetoSchema),
  compras: z.array(compraDoProjetoSchema),
});
export type ProjetoDoCentro = z.infer<typeof projetoDoCentroSchema>;

/** `GET /financeiro/centro-de-custo/:projetoId`. */
export const projetoDoCentroRespostaSchema = z.object({
  /** O dia de hoje em Manaus, para os vencimentos da ficha. */
  hoje: diaDoCalendario,
  projeto: projetoDoCentroSchema,
});
export type ProjetoDoCentroResposta = z.infer<typeof projetoDoCentroRespostaSchema>;

// ---------------------------------------------------------------- por cliente, exportação

/** `GET /financeiro/centro-de-custo/clientes/:clienteId/vencimentos`: os próximos vencimentos (a receber e a pagar) dos projetos do cliente, do mais próximo ao mais distante (até 4). */
export const vencimentoDoClienteSchema = z.object({
  projetoId: uuid,
  projetoNome: z.string(),
  tipo: z.enum(["entrada", "saida"]),
  /** O id do lançamento. */
  id: uuid,
  descricao: z.string(),
  vencimento: diaDoCalendario,
  valor: decimalString,
});
export type VencimentoDoCliente = z.infer<typeof vencimentoDoClienteSchema>;
export const vencimentosDoClienteRespostaSchema = z.object({ itens: z.array(vencimentoDoClienteSchema) });
export type VencimentosDoClienteResposta = z.infer<typeof vencimentosDoClienteRespostaSchema>;
export const LIMITE_DE_VENCIMENTOS_DO_CLIENTE = 4;

export const formatosDeExportacaoDoCentro = ["pdf", "csv"] as const;
export const formatoDeExportacaoDoCentroSchema = z.enum(formatosDeExportacaoDoCentro);
export type FormatoDeExportacaoDoCentro = z.infer<typeof formatoDeExportacaoDoCentroSchema>;

/** `POST /financeiro/centro-de-custo/exportar`: o resumo dos projetos escolhidos (PDF ou CSV), na ordem em que vieram. */
export const exportarResumoDosProjetosSchema = z.object({
  ids: z.array(uuid).min(1).max(LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO),
  formato: formatoDeExportacaoDoCentroSchema.default("pdf"),
}).strict();
export type ExportarResumoDosProjetos = z.infer<typeof exportarResumoDosProjetosSchema>;

/** `POST /financeiro/centro-de-custo/:projetoId/exportar-contas`: as entradas ou as saídas escolhidas do projeto. */
export const exportarContasDoProjetoSchema = z.object({
  aba: z.enum(["entradas", "saidas"]),
  ids: z.array(uuid).min(1).max(500),
  formato: formatoDeExportacaoDoCentroSchema.default("pdf"),
}).strict();
export type ExportarContasDoProjeto = z.infer<typeof exportarContasDoProjetoSchema>;
