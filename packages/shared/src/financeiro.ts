import { z } from "zod";

import { diaDoCalendario } from "./compras.js";
import { chaveDeAcessoSchema, modeloDaNotaSchema, numeroDaNotaSchema, serieDaNotaSchema } from "./notas-fiscais-campos.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, isoDate, uuid } from "./primitivas.js";

/**
 * Financeiro (PLU-336), em `/financeiro`: os lançamentos da Plugga e da Waze
 * numa tela só, no lugar das tarefas soltas do projeto Gestão Financeira do
 * Bitrix. Um lançamento é uma saída (conta a pagar) ou uma entrada (cobrança de
 * um cliente numa competência), com etapas no mesmo registro.
 *
 * ```
 * saída:   aberta → aprovada → paga → conciliada
 * entrada: gerada → nf_emitida → boleto_gerado → enviada → recebida → conciliada
 * ```
 *
 * "Em cobrança" não é etapa: é a entrada enviada e vencida. Cancelar vale antes
 * de pagar ou receber, com motivo, e o lançamento guarda a etapa em que parou.
 *
 * Acesso pelas telas que já existem (decisão do Coordenador em 23/11/2026): as
 * saídas exigem `financeiro.pagar`, as entradas `financeiro.receber`. Aprovar é
 * do Gerente do Financeiro (F2: toda conta avulsa passa por ela); pagar e
 * receber, de qualquer membro do Financeiro. Admin e Desenvolvedor contam como
 * gerente. A empresa é campo obrigatório e filtro, não fronteira de acesso.
 */

export const FINANCEIRO_FUSO_HORARIO = "America/Manaus";

// ---------------------------------------------------------------- tipos e etapas

export const tiposDeLancamento = ["saida", "entrada"] as const;
export const tipoDeLancamentoSchema = z.enum(tiposDeLancamento);
export type TipoDeLancamento = z.infer<typeof tipoDeLancamentoSchema>;

export const etapasDeSaida = ["aberta", "aprovada", "paga", "conciliada"] as const;
export const etapasDeEntrada = ["gerada", "nf_emitida", "boleto_gerado", "enviada", "recebida", "conciliada"] as const;
export const etapasDeLancamento = ["aberta", "aprovada", "paga", "gerada", "nf_emitida", "boleto_gerado", "enviada", "recebida", "conciliada"] as const;
export const etapaDeLancamentoSchema = z.enum(etapasDeLancamento);
export type EtapaDeLancamento = z.infer<typeof etapaDeLancamentoSchema>;

export const etapasDoTipo: Readonly<Record<TipoDeLancamento, readonly EtapaDeLancamento[]>> = {
  saida: etapasDeSaida,
  entrada: etapasDeEntrada,
};

export const rotulosDaEtapaDeLancamento: Readonly<Record<EtapaDeLancamento, string>> = {
  aberta: "Aberta",
  aprovada: "Aprovada",
  paga: "Paga",
  gerada: "Gerada",
  nf_emitida: "NF emitida",
  boleto_gerado: "Boleto gerado",
  enviada: "Enviada",
  recebida: "Recebida",
  conciliada: "Conciliada",
};

/** As quatro colunas do quadro, comuns aos dois tipos. */
export const colunasDoQuadroFinanceiro = ["preparo", "aberto", "liquidado", "conciliado"] as const;
export const colunaDoQuadroFinanceiroSchema = z.enum(colunasDoQuadroFinanceiro);
export type ColunaDoQuadroFinanceiro = z.infer<typeof colunaDoQuadroFinanceiroSchema>;

export const colunaDaEtapa: Readonly<Record<EtapaDeLancamento, ColunaDoQuadroFinanceiro>> = {
  aberta: "preparo",
  gerada: "preparo",
  nf_emitida: "preparo",
  boleto_gerado: "preparo",
  aprovada: "aberto",
  enviada: "aberto",
  paga: "liquidado",
  recebida: "liquidado",
  conciliada: "conciliado",
};

/** Pago, recebido ou conciliado: o dinheiro já se moveu, então não vence nem se cancela. */
export const etapasLiquidadas: readonly EtapaDeLancamento[] = ["paga", "recebida", "conciliada"];

// ---------------------------------------------------------------- cadastros por empresa

/** Formas de pagamento do lançamento. As do fornecedor mais o débito automático. */
export const formasDoLancamento = ["pix", "boleto", "cartao_credito", "transferencia", "debito_automatico"] as const;
export const formaDoLancamentoSchema = z.enum(formasDoLancamento);
export type FormaDoLancamento = z.infer<typeof formaDoLancamentoSchema>;


/** Tipo da categoria. */
export const tiposDeCategoria = ["receita", "despesa"] as const;
export const tipoDeCategoriaSchema = z.enum(tiposDeCategoria);
export type TipoDeCategoria = z.infer<typeof tipoDeCategoriaSchema>;

/**
 * Natureza da categoria, que dá o ícone do card. O Financeiro escolhe nas Configurações.
 * Categoria nova sem palpite fica `outros` (despesa) ou `receita`.
 */
export const naturezasDeCategoria = [
  "receita",
  "material",
  "servico",
  "telecom",
  "aluguel",
  "locacao",
  "imposto",
  "pessoal",
  "tarifa",
  "outros",
] as const;
export const naturezaDeCategoriaSchema = z.enum(naturezasDeCategoria);
export type NaturezaDeCategoria = z.infer<typeof naturezaDeCategoriaSchema>;

/** A categoria do plano de contas de uma empresa (código como "2.01.01"). */
export const categoriaFinanceiraSchema = z.object({
  id: uuid,
  empresa: companyKeySchema,
  codigo: z.string(),
  nome: z.string(),
  tipo: tipoDeCategoriaSchema,
  natureza: naturezaDeCategoriaSchema,
  /** Os dois primeiros níveis do código ("2.01") e o nome do grupo. */
  grupo: z.object({ codigo: z.string(), nome: z.string() }),
  ativa: z.boolean(),
  /** A categoria do "Criar tarifa" da Conciliação (PLU-339, C5): no máximo uma por empresa, de despesa ativa. Opcional até a web ler. */
  tarifaBancaria: z.boolean().optional(),
});
export type CategoriaFinanceira = z.infer<typeof categoriaFinanceiraSchema>;

/** A resposta do `POST financeiro/categorias` e do `PATCH financeiro/categorias/:id`: com a categoria que perdeu a marca de tarifas, quando a troca a tirou de outra. */
export const categoriaEditadaSchema = categoriaFinanceiraSchema.extend({
  desmarcada: z.object({ id: uuid, codigo: z.string(), nome: z.string() }).optional(),
});
export type CategoriaEditada = z.infer<typeof categoriaEditadaSchema>;

/** Um grupo do plano de contas: o prefixo de dois níveis ("2.01"), com a ordem na tela (Configurações, 08J). */
export const grupoDeCategoriaSchema = z.object({
  id: uuid,
  empresa: companyKeySchema,
  tipo: tipoDeCategoriaSchema,
  codigo: z.string(),
  nome: z.string(),
  ordem: z.number().int(),
});
export type GrupoDeCategoria = z.infer<typeof grupoDeCategoriaSchema>;

export const nomeDoGrupoSchema = z.string().trim().min(2, "Nome do grupo com ao menos 2 letras.").max(80);

/**
 * `PUT financeiro/grupos`: o "Salvar alterações" dos grupos de uma empresa e um tipo. A ordem da lista é a ordem na tela;
 * sem `id`, o grupo é novo e ganha o próximo código; `excluir` só leva grupo vazio. Os códigos nunca mudam.
 */
export const salvarGruposSchema = z.object({
  empresa: companyKeySchema,
  tipo: tipoDeCategoriaSchema,
  grupos: z.array(z.object({ id: uuid.optional(), nome: nomeDoGrupoSchema }).strict()).max(200),
  excluir: z.array(uuid).max(200),
}).strict();
export type SalvarGrupos = z.infer<typeof salvarGruposSchema>;

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** O número seguinte ao maior usado; com o 99 já usado, o primeiro livre. `null` quando os 99 estão tomados. */
function proximoNumero(usados: readonly number[]): number | null {
  const maior = Math.max(0, ...usados);
  if (maior < 99) return maior + 1;
  const tomados = new Set(usados);
  return Array.from({ length: 99 }, (_, i) => i + 1).find((n) => !tomados.has(n)) ?? null;
}

/**
 * O código do grupo novo: segue o primeiro nível que o tipo já usa na empresa (sem nenhum, 1 para receita e 2 para despesa)
 * e toma o número seguinte ao maior dali, em qualquer tipo. `null` quando o nível está cheio.
 */
export function proximoCodigoDeGrupo(gruposDaEmpresa: readonly { tipo: TipoDeCategoria; codigo: string }[], tipo: TipoDeCategoria): string | null {
  const usos = new Map<string, number>();
  for (const g of gruposDaEmpresa) if (g.tipo === tipo) usos.set(g.codigo.split(".")[0]!, (usos.get(g.codigo.split(".")[0]!) ?? 0) + 1);
  const nivel = [...usos].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? (tipo === "receita" ? "1" : "2");
  const numero = proximoNumero(gruposDaEmpresa.filter((g) => g.codigo.split(".")[0] === nivel).map((g) => Number(g.codigo.split(".")[1])));
  return numero === null ? null : `${nivel}.${doisDigitos(numero)}`;
}

/** O código da categoria nova no grupo: o número seguinte ao maior do prefixo na empresa. `null` quando o grupo está cheio. */
export function proximoCodigoDeCategoria(codigosDaEmpresa: readonly string[], grupoCodigo: string): string | null {
  const numero = proximoNumero(codigosDaEmpresa.filter((c) => c.startsWith(`${grupoCodigo}.`)).map((c) => Number(c.split(".")[2])));
  return numero === null ? null : `${grupoCodigo}.${doisDigitos(numero)}`;
}

// ---------------------------------------------------------------- importação de categorias (08H, 08I)

export const LIMITE_DO_ARQUIVO_DA_IMPORTACAO = 5 * 1024 * 1024;
export const LIMITE_DE_LINHAS_DA_IMPORTACAO = 1000;

/** Uma linha da planilha conferida: nova, já existe (o código está na empresa) ou com erro (não entra). */
export const linhaDaImportacaoSchema = z.object({
  linha: z.number().int(),
  codigo: z.string(),
  nome: z.string(),
  grupo: z.string(),
  grupoNovo: z.boolean(),
  situacao: z.enum(["nova", "existe", "erro"]),
  problema: z.string().optional(),
});
export type LinhaDaImportacao = z.infer<typeof linhaDaImportacaoSchema>;
/** `POST financeiro/categorias/importacao/conferencia` (multipart: `arquivo` e `empresa`). Nada é gravado. */
export type ConferenciaDaImportacao = { linhas: LinhaDaImportacao[] };
/** `POST financeiro/categorias/importacao`: o mesmo envio, conferido de novo no servidor; grava as novas numa transação. */
export type CategoriasImportadas = { criadas: number };

/** A conta corrente de uma empresa, cadastrada no Plugga OS. */
export const contaCorrenteSchema = z.object({
  id: uuid,
  empresa: companyKeySchema,
  nome: z.string(),
  banco: z.string().nullable(),
  agencia: z.string().nullable(),
  numero: z.string().nullable(),
  /**
   * O saldo informado pela gerência e o dia a que ele se refere: o ponto de partida do
   * saldo da conta no Plugga OS (a conciliação pelo extrato calcula daí em diante).
   * Os dois juntos, ou nenhum. Opcional no contrato até a web ler.
   */
  saldoInicial: z.string().nullable().optional(),
  saldoInicialEm: diaDoCalendario.nullable().optional(),
  /**
   * Nas opções (PLU-339, C4): o saldo inicial (o fim do dia dele) mais todo o liquidado depois
   * (pago, recebido e conciliado); nulo sem saldo inicial ou para quem não alcança os dois tipos.
   */
  saldoCalculado: z.string().nullable().optional(),
  /** Só o conferido com o extrato: o saldo inicial mais o conciliado depois. A diferença para o `saldoCalculado` é o que falta conciliar. */
  saldoConciliado: z.string().nullable().optional(),
  ativa: z.boolean(),
});
export type ContaCorrente = z.infer<typeof contaCorrenteSchema>;

// ---------------------------------------------------------------- cadastro (S3b)
// O plano de contas e as contas correntes são do Plugga OS (decisão de 24/11/2026).
// Só a gerência do Financeiro grava; quem lê é quem já lê as opções. Nada se apaga:
// o cadastro sai dos menus com `ativa: false`, e o lançamento que já o usa continua.

/** O código hierárquico próprio do Plugga OS: grupo, subgrupo e item ("2.01.01"). */
export const codigoDaCategoriaSchema = z.string().trim().regex(/^\d\.\d{2}\.\d{2}$/, "Use o formato 2.01.01.");
const nomeDoCadastro = z.string().trim().min(2, "Nome com ao menos 2 letras.").max(120);
const campoDoBanco = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable();

/** `POST financeiro/categorias`. A empresa é obrigatória; código e tipo não mudam depois. */
export const criarCategoriaFinanceiraSchema = z.object({
  empresa: companyKeySchema,
  codigo: codigoDaCategoriaSchema,
  nome: nomeDoCadastro,
  tipo: tipoDeCategoriaSchema,
  natureza: naturezaDeCategoriaSchema,
  grupoNome: z.string().trim().min(2).max(80),
  /** Já nasce como a categoria de tarifas da empresa (só despesa); a anterior perde a marca, como na edição. */
  tarifaBancaria: z.boolean().optional(),
}).strict();
export type CriarCategoriaFinanceira = z.infer<typeof criarCategoriaFinanceiraSchema>;

/**
 * `PATCH financeiro/categorias/:id`: só nome, natureza, grupo, ativa e a marca de tarifas.
 * Marcar outra categoria da empresa desmarca a anterior (a resposta diz qual); inativar a
 * marcada a desmarca; desmarcar sem pôr outra no lugar vale.
 */
export const editarCategoriaFinanceiraSchema = z.object({
  nome: nomeDoCadastro,
  natureza: naturezaDeCategoriaSchema,
  grupoNome: z.string().trim().min(2).max(80),
  ativa: z.boolean(),
  tarifaBancaria: z.boolean(),
}).partial().strict().refine((v) => Object.keys(v).length > 0, "Nada para alterar.");
export type EditarCategoriaFinanceira = z.infer<typeof editarCategoriaFinanceiraSchema>;

/** O saldo informado pode ser negativo (o cheque especial). */
const saldoInformado = z.string().trim().regex(/^-?\d{1,12}(\.\d{1,2})?$/, "Use um valor como 1500.00 ou -200.00.");
/** O saldo e o dia dele vão juntos: os dois, ou nenhum. */
const saldoComDia = (v: { saldoInicial?: string | null; saldoInicialEm?: string | null }) =>
  (v.saldoInicial === undefined) === (v.saldoInicialEm === undefined) && (v.saldoInicial === null) === (v.saldoInicialEm === null);
const SALDO_COM_DIA = { message: "Informe o saldo inicial junto com o dia dele.", path: ["saldoInicialEm"] };

/** `POST financeiro/contas-correntes`. Banco, agência e número são opcionais (o caixa não tem). */
export const criarContaCorrenteSchema = z.object({
  empresa: companyKeySchema,
  nome: nomeDoCadastro,
  banco: campoDoBanco(80).optional(),
  agencia: campoDoBanco(20).optional(),
  numero: campoDoBanco(30).optional(),
  saldoInicial: saldoInformado.optional(),
  saldoInicialEm: diaDoCalendario.optional(),
}).strict().refine(saldoComDia, SALDO_COM_DIA);
export type CriarContaCorrente = z.infer<typeof criarContaCorrenteSchema>;

/** `PATCH financeiro/contas-correntes/:id`. A empresa não muda; o saldo inicial sai com os dois nulos. */
export const editarContaCorrenteSchema = z.object({
  nome: nomeDoCadastro,
  banco: campoDoBanco(80),
  agencia: campoDoBanco(20),
  numero: campoDoBanco(30),
  saldoInicial: saldoInformado.nullable(),
  saldoInicialEm: diaDoCalendario.nullable(),
  ativa: z.boolean(),
}).partial().strict()
  .refine((v) => Object.keys(v).length > 0, "Nada para alterar.")
  .refine(saldoComDia, SALDO_COM_DIA);
export type EditarContaCorrente = z.infer<typeof editarContaCorrenteSchema>;

/**
 * `GET financeiro/opcoes`: os menus dos formulários e dos filtros. Categorias e
 * contas das duas empresas, ativas e inativas (a tela filtra pela empresa e
 * esconde as inativas nos menus de escolha); fornecedores ativos. Clientes entram
 * por busca, com a cobrança (PLU-337): o cadastro do CRM é grande demais para um menu.
 */
export const opcoesDoFinanceiroSchema = z.object({
  categorias: z.array(categoriaFinanceiraSchema),
  /** Os grupos das duas empresas, na ordem da tela. */
  grupos: z.array(grupoDeCategoriaSchema).optional(),
  contasCorrentes: z.array(contaCorrenteSchema),
  fornecedores: z.array(z.object({ id: uuid, nome: z.string() })),
  formasDePagamento: z.array(formaDoLancamentoSchema),
  /** Os projetos ativos das duas empresas, para o campo Projeto (PLU-362). Opcional até a web ler. */
  projetos: z.array(z.object({ id: uuid, nome: z.string(), empresa: companyKeySchema })).optional(),
  /** As pessoas ativas do Financeiro, para o campo Responsável. Opcional até a web ler. */
  responsaveis: z.array(z.object({ id: uuid, nome: z.string() })).optional(),
  /**
   * Os motivos já usados ao recusar uma despesa (do mais recente ao mais antigo, até 30, sem repetir), para a lista do "Recusar despesa".
   * Nada vem de fábrica: a equipe cria o motivo digitando e ele passa a existir quando uma recusa o usa. Opcional até a web ler.
   */
  motivosDeRecusa: z.array(z.string()).optional(),
});
export type OpcoesDoFinanceiro = z.infer<typeof opcoesDoFinanceiroSchema>;

// ---------------------------------------------------------------- entrada

/** Teto de numeric(14,2): acima disso o banco recusaria com erro interno. */
export const VALOR_MAXIMO_DO_LANCAMENTO = "999999999999.99";
const valorPositivo = decimalString
  .refine((v) => Number(v) > 0, "valor deve ser maior que zero")
  .refine((v) => v.split(".")[0]!.replace(/^0+(?=\d)/, "").length <= 12, "valor acima do máximo de R$ 999.999.999.999,99");
const textoObrigatorio = (max: number) => z.string().trim().min(1).max(max);
const textoOpcional = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();

/** Como um lançamento novo nasce na janela "Novo lançamento": pendente (padrão) ou já pago. O atraso é calculado pelo vencimento. */
export const statusDeCriacao = z.enum(["pendente", "pago"]);
export type StatusDeCriacao = z.infer<typeof statusDeCriacao>;

/** O corpo do envio com arquivo (multipart) leva o JSON em texto no campo `dados`; sem arquivo, é o JSON de sempre. */
function comDadosEmTexto<T extends z.ZodType>(schema: T) {
  return z.preprocess((corpo) => {
    if (corpo && typeof corpo === "object" && "dados" in corpo && typeof (corpo as { dados: unknown }).dados === "string") {
      try {
        return JSON.parse((corpo as { dados: string }).dados) as unknown;
      } catch {
        return null;
      }
    }
    return corpo;
  }, schema);
}

/** Competência "aaaa-mm" da cobrança. */
export const competencia = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "competência deve ser aaaa-mm");

/**
 * Nova conta a pagar avulsa. Nasce `aberta` e espera a aprovação da Gerente do
 * Financeiro. Categoria (de despesa) e conta corrente têm de ser da empresa.
 */
export const criarContaAPagarSchema = z
  .object({
    empresa: companyKeySchema,
    fornecedorId: uuid,
    /** Opcional (CC14): a conta pode nascer sem categoria e ser classificada depois. */
    categoriaId: uuid.optional(),
    contaCorrenteId: uuid,
    descricao: textoObrigatorio(200),
    valor: valorPositivo,
    vencimento: diaDoCalendario,
    forma: formaDoLancamentoSchema,
    observacao: textoOpcional(2000),
    /** O projeto (centro de custo) a que a conta pertence; ativo e da mesma empresa (PLU-362). */
    projetoId: uuid.nullable().optional(),
    /** Quem responde pelo lançamento; sem ele, vale quem cria. Outra pessoa tem de ser do Financeiro. */
    responsavelId: uuid.optional(),
    /**
     * Como o lançamento nasce. `pago` cria e já registra o pagamento de hoje, com o comprovante no mesmo envio (sem ele, recusa);
     * só a Gerente do Financeiro. "Em atraso" não se escolhe: é o vencimento que passou sem pagamento.
     */
    status: statusDeCriacao.optional(),
  })
  .strict();
export type CriarContaAPagar = z.infer<typeof criarContaAPagarSchema>;

/** `POST financeiro/lancamentos`: o JSON, ou, no multipart com o comprovante (campo `arquivo`), o JSON em texto no campo `dados`. */
export const criarContaAPagarCorpoSchema = comDadosEmTexto(criarContaAPagarSchema);

/** Editar antes de pagar. A empresa não muda; `valor` muda pela ação `corrigir_valor`, com motivo. */
export const editarLancamentoSchema = z
  .object({
    fornecedorId: uuid.optional(),
    categoriaId: uuid.optional(),
    contaCorrenteId: uuid.optional(),
    descricao: textoObrigatorio(200).optional(),
    vencimento: diaDoCalendario.optional(),
    forma: formaDoLancamentoSchema.optional(),
    observacao: textoOpcional(2000),
    /** Vincula ao projeto; `null` tira o vínculo. Vale em qualquer etapa menos cancelado, e nunca na conta da compra (PLU-362). */
    projetoId: uuid.nullable().optional(),
    /** Quem responde pelo lançamento; `null` tira o responsável. */
    responsavelId: uuid.nullable().optional(),
  })
  .strict();
export type EditarLancamento = z.infer<typeof editarLancamentoSchema>;

// ---------------------------------------------------------------- ações

const motivo = textoObrigatorio(500);

// ---------------------------------------------------------------- baixas da cobrança (recebimento menor que o saldo)

/** Cada recebimento, desconto ou imposto retido de uma cobrança é uma baixa. O saldo é o cobrado menos as baixas não estornadas. */
export const tiposDeBaixa = ["recebimento", "desconto", "imposto_retido"] as const;
export const tipoDeBaixaSchema = z.enum(tiposDeBaixa);
export type TipoDeBaixa = z.infer<typeof tipoDeBaixaSchema>;
export const rotulosDaBaixa: Readonly<Record<TipoDeBaixa, string>> = { recebimento: "Recebimento", desconto: "Desconto", imposto_retido: "Imposto retido" };

/**
 * O que é a diferença quando o recebido é MENOR que o saldo (decisão do André, 23/12/2026): `falta_receber` deixa o restante em
 * aberto; `desconto` e `imposto_retido` quitam a cobrança e registram a diferença, com o motivo. Sem ela, o valor menor é
 * recusado (400 no campo `valor`). Com o valor igual ou maior que o saldo, não se envia.
 */
export const diferencaDoRecebimentoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("falta_receber") }).strict(),
  z.object({ tipo: z.literal("desconto"), motivo }).strict(),
  z.object({ tipo: z.literal("imposto_retido"), motivo }).strict(),
]);
export type DiferencaDoRecebimento = z.infer<typeof diferencaDoRecebimentoSchema>;

/**
 * Na correção do que foi recebido há mais duas saídas: `erro_de_digitacao`, quando o valor COBRADO é que estava errado (ele passa a
 * fechar com o recebido), e `juros`, quando o que passa do cobrado é juros ou multa.
 */
export const diferencaDaCorrecaoSchema = z.discriminatedUnion("tipo", [
  ...diferencaDoRecebimentoSchema.options,
  z.object({ tipo: z.literal("erro_de_digitacao") }).strict(),
  z.object({ tipo: z.literal("juros") }).strict(),
]);
export type DiferencaDaCorrecao = z.infer<typeof diferencaDaCorrecaoSchema>;

/**
 * Transições pelo endpoint de ações (PLU-336 e PLU-337):
 * - `registrar_pagamento` (saída aprovada) exige um comprovante atual já anexado
 *   (409 com `campo: "comprovante"` sem ele); o dia não pode ser futuro;
 * - `registrar_recebimento` (entrada com boleto ou enviada): comprovante opcional;
 * - `registrar_nf` (entrada gerada), `registrar_boleto` (com NF; exige um anexo
 *   `boleto` atual) e `registrar_envio` (com boleto);
 * - `registrar_cobranca` (entrada enviada) não muda a etapa: vai à linha do tempo;
 * - `corrigir_valor` antes de liquidar, com motivo; na saída aprovada, só a Gerente. Na cobrança já recebida (ou com `baixaId`)
 *   corrige o RECEBIDO, só a Gerente: o recebimento é estornado e registrado de novo, pela mesma regra da `diferenca`;
 * - `quitar_restante` ("Dar desconto no restante"): a cobrança que já tem recebimento e ainda tem saldo é quitada sem dinheiro
 *   novo. O saldo inteiro vira uma baixa de desconto ou de imposto retido, com o motivo, no dia de hoje em Manaus. Sem
 *   recebimento (o caminho é cancelar), quitada, cancelada ou despesa, 409. É de quem registra o recebimento;
 * - `estornar_baixa`: só a Gerente, com motivo. O desconto ou o imposto retido registrado com o recebimento é estornado junto, e
 *   o valor volta ao saldo. O recebimento conciliado não se estorna antes de desfazer a conciliação.
 *
 * Na correção, só a diferença entre o recebimento antigo e o novo é tratada: o imposto retido nunca sai nem muda, e o desconto
 * nunca some numa queda. Numa alta, o que sobe consome primeiro o desconto criado por correção; só a sobra é juros ou muda o
 * cobrado. Na cobrança quitada, o `baixaId` é obrigatório (409 sem ele).
 *
 * `saldoEsperado`: o saldo que a pessoa viu ao registrar. Diferente do atual, 409 (outra pessoa recebeu, ou foi um clique
 * repetido). É obrigatório em `quitar_restante`, com `diferenca`, na cobrança que já tem baixa e na correção de um recebimento; sem isso a API não distingue o repetido do novo.
 */
export const acaoDoLancamentoSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("aprovar") }).strict(),
  // A conta de pedido exige motivo. A API verifica a origem depois de travar a conta.
  z.object({ acao: z.literal("cancelar"), motivo: motivo.optional() }).strict(),
  // `recusar` é a janela "Recusar despesa" (Lançamentos): como cancelar a despesa, mas o motivo é obrigatório (400 sem ele).
  z.object({ acao: z.literal("recusar"), motivo }).strict(),
  z.object({
    acao: z.literal("corrigir_valor"),
    valor: valorPositivo,
    motivo,
    /** O recebimento a corrigir; obrigatório na cobrança recebida. */
    baixaId: uuid.optional(),
    diferenca: diferencaDaCorrecaoSchema.optional(),
    saldoEsperado: decimalString.optional(),
  }).strict(),
  // A NF da cobrança é uma nota do cadastro de Notas fiscais (PLU-361): nasce viva e vinculada a este lançamento. Sem emissão,
  // valor e modelo informados, valem hoje (em Manaus), o valor da cobrança e NFS-e (a nota de serviço da Plugga).
  z.object({
    acao: z.literal("registrar_nf"),
    numero: numeroDaNotaSchema,
    serie: serieDaNotaSchema.nullable().optional(),
    chaveDeAcesso: chaveDeAcessoSchema.nullable().optional(),
    emitidaEm: diaDoCalendario.optional(),
    valor: valorPositivo.optional(),
    modelo: modeloDaNotaSchema.optional(),
  }).strict(),
  z.object({ acao: z.literal("registrar_boleto") }).strict(),
  z.object({ acao: z.literal("registrar_envio"), canal: textoObrigatorio(60) }).strict(),
  z.object({ acao: z.literal("registrar_cobranca"), canal: textoObrigatorio(60), nota: textoOpcional(1000) }).strict(),
  z.object({ acao: z.literal("registrar_pagamento"), forma: formaDoLancamentoSchema, contaCorrenteId: uuid, pagoEm: diaDoCalendario }).strict(),
  z.object({
    acao: z.literal("registrar_recebimento"),
    contaCorrenteId: uuid,
    recebidoEm: diaDoCalendario,
    valor: valorPositivo,
    diferenca: diferencaDoRecebimentoSchema.optional(),
    saldoEsperado: decimalString.optional(),
  }).strict(),
  z.object({
    acao: z.literal("quitar_restante"),
    diferenca: z.discriminatedUnion("tipo", [
      diferencaDoRecebimentoSchema.options[1],
      diferencaDoRecebimentoSchema.options[2],
    ]),
    saldoEsperado: decimalString,
  }).strict(),
  z.object({ acao: z.literal("estornar_pagamento"), pagamentoVisto: z.string().min(1).max(120), motivo }).strict(),
  z.object({ acao: z.literal("estornar_baixa"), baixaId: uuid, motivo }).strict(),
]);
export type AcaoDoLancamento = z.infer<typeof acaoDoLancamentoSchema>;

/**
 * O corpo de `POST financeiro/lancamentos/:id/acoes`: o JSON da ação, ou, no multipart de "Registrar NF" (que leva o PDF ou o XML da
 * nota no campo `arquivo`), o campo `dados` com esse JSON em texto. Só a NF leva arquivo; a API recusa o arquivo nas outras ações.
 */
export const acaoDoLancamentoCorpoSchema = z.preprocess((corpo) => {
  if (corpo && typeof corpo === "object" && "dados" in corpo && typeof (corpo as { dados: unknown }).dados === "string") {
    try {
      const dados: unknown = JSON.parse((corpo as { dados: string }).dados);
      return Object.keys(corpo).length === 1 && dados && typeof dados === "object" && "acao" in dados && dados.acao === "registrar_nf" ? dados : null;
    } catch {
      return null;
    }
  }
  return corpo;
}, acaoDoLancamentoSchema);
export const acoesDoLancamento = [
  "aprovar",
  "cancelar",
  "recusar",
  "corrigir_valor",
  "registrar_nf",
  "registrar_boleto",
  "registrar_envio",
  "registrar_cobranca",
  "registrar_pagamento",
  "estornar_pagamento",
  "registrar_recebimento",
  "quitar_restante",
  "estornar_baixa",
] as const satisfies readonly AcaoDoLancamento["acao"][];
export type NomeDaAcaoDoLancamento = (typeof acoesDoLancamento)[number];

// ---------------------------------------------------------------- saídas

const pessoa = z.object({ id: uuid, nome: z.string() });
const registro = z.object({ por: pessoa.nullable(), em: isoDate });

// ---------------------------------------------------------------- anexos e linha do tempo (PLU-337)

/**
 * Anexo do lançamento, no armazenamento do Plugga OS (o mesmo bucket dos documentos
 * do lead e das cotações). Nada se apaga (D9): um `comprovante`, `nf` ou `boleto`
 * novo marca o atual do mesmo tipo como substituído, e o anterior continua
 * baixável. `documento` (fatura, guia) pode haver quantos for. PDF, JPEG ou PNG,
 * conferidos pelo conteúdo, até 25 MiB.
 */
export const tiposDeAnexo = ["comprovante", "nf", "boleto", "documento"] as const;
export const tipoDeAnexoSchema = z.enum(tiposDeAnexo);
export type TipoDeAnexo = z.infer<typeof tipoDeAnexoSchema>;
export const ANEXO_DO_LANCAMENTO_MAX_BYTES = 25 * 1024 * 1024;

export const anexoDoLancamentoSchema = z.object({
  id: uuid,
  tipo: tipoDeAnexoSchema,
  nome: z.string(),
  /** Do comprovante: "aaaa-mm-dd · código · favorecido · valor.pdf". */
  nomePadronizado: z.string().nullable(),
  tamanhoBytes: z.number().int().positive(),
  mime: z.string(),
  /** Caminho da API para baixar, relativo (nunca a URL do armazenamento). */
  url: z.string(),
  enviado: registro,
  substituido: registro.nullable(),
});
export type AnexoDoLancamento = z.infer<typeof anexoDoLancamentoSchema>;

/**
 * `POST financeiro/lancamentos/:id/anexos` (multipart: `arquivo` e `tipo`) → Lancamento.
 * `paraBaixa`: o comprovante sobe para registrar o pagamento ou o recebimento; se a conta já foi liquidada (ou o saldo não é mais o
 * `saldoEsperado`), 409 e o comprovante dela fica como está. Sem ele é a troca feita pela ficha, que vale em conta liquidada.
 */
export const enviarAnexoSchema = z.object({ tipo: tipoDeAnexoSchema, paraBaixa: z.enum(["pagamento", "recebimento"]).optional(), saldoEsperado: decimalString.optional() }).strict();
export type EnviarAnexo = z.infer<typeof enviarAnexoSchema>;

export const tiposDeEventoDoLancamento = [
  "criado", "editado", "aprovado", "valor_corrigido", "nf_registrada", "boleto_registrado",
  "enviado", "cobranca_registrada", "pago", "recebido", "conciliado", "cancelado",
  "anexo_enviado", "anexo_substituido", "nf_desvinculada", "projeto_alterado",
  "desconto", "imposto_retido", "baixa_estornada", "pagamento_estornado",
] as const;
export const tipoDeEventoDoLancamentoSchema = z.enum(tiposDeEventoDoLancamento);

/** Um item da linha do tempo, do mais recente ao mais antigo. */
export const eventoDoLancamentoSchema = z.object({
  tipo: tipoDeEventoDoLancamentoSchema,
  em: isoDate,
  por: pessoa.nullable(),
  /** Pronto para a tela: "Valor corrigido de R$ 3.800,00 para R$ 3.950,00". */
  resumo: z.string(),
  /** Só o que a pessoa escreveu (o motivo, a nota da cobrança). */
  texto: z.string().nullable(),
});
export type EventoDoLancamento = z.infer<typeof eventoDoLancamentoSchema>;

/** O painel "O que falta", na ordem do fluxo. */
export const pendenciaDoLancamentoSchema = z.object({ texto: z.string(), feito: z.boolean(), opcional: z.boolean().optional() });
export type PendenciaDoLancamento = z.infer<typeof pendenciaDoLancamentoSchema>;

export const situacoesDoVencimento = ["no_prazo", "vence_hoje", "vencido"] as const;
export const situacaoDoVencimentoSchema = z.enum(situacoesDoVencimento);
export type SituacaoDoVencimento = z.infer<typeof situacaoDoVencimentoSchema>;

/** Dias até o vencimento em Manaus (negativo = vencido há tantos dias). */
export const prazoDoLancamentoSchema = z.object({ situacao: situacaoDoVencimentoSchema, dias: z.number().int() });

/** `conta`: a perna de uma transferência (C6); o id e o nome são os da outra conta. */
export const favorecidoSchema = z.object({
  tipo: z.enum(["fornecedor", "cliente", "conta"]),
  id: uuid,
  nome: z.string(),
});

/**
 * `tarifa_bancaria` e `conciliacao` (PLU-339, C5): o lançamento que nasce pago (ou recebido)
 * na Conciliação, a partir de uma linha do extrato. `transferencia` (C6): as duas pernas de uma
 * transferência entre contas, que não é receita nem despesa.
 */
export const origensDoLancamento = ["avulsa", "pedido_de_compra", "agente", "cobranca_manual", "tarifa_bancaria", "conciliacao", "transferencia"] as const;
export const origemDoLancamentoSchema = z.enum(origensDoLancamento);
export type OrigemDoLancamento = z.infer<typeof origemDoLancamentoSchema>;

/** Card, linha da lista e card do quadro. */
export const lancamentoResumoSchema = z.object({
  id: uuid,
  tipo: tipoDeLancamentoSchema,
  /** CP-0412 (saída) ou CR-2081 (entrada): numeração global por tipo, não por empresa. */
  codigo: z.string(),
  empresa: companyKeySchema,
  etapa: etapaDeLancamentoSchema,
  coluna: colunaDoQuadroFinanceiroSchema,
  /** Entrada enviada e vencida. */
  emCobranca: z.boolean(),
  cancelado: z.boolean(),
  favorecido: favorecidoSchema,
  /** Nula na despesa ainda não classificada (CC14); a cobrança sempre tem. */
  categoria: z.object({ id: uuid, codigo: z.string(), nome: z.string(), tipo: tipoDeCategoriaSchema, natureza: naturezaDeCategoriaSchema }).nullable(),
  contaCorrente: z.object({ id: uuid, nome: z.string() }).nullable(),
  /** O projeto (centro de custo) do lançamento, quando houver (PLU-362). Opcional até a web ler. */
  projeto: z.object({ id: uuid, nome: z.string() }).nullable().optional(),
  /** Quem responde pelo lançamento; os anteriores ao campo vêm nulos. Opcional até a web ler. */
  responsavel: z.object({ id: uuid, nome: z.string() }).nullable().optional(),
  descricao: z.string(),
  /** O valor cobrado (ou a pagar), inteiro. */
  valor: z.string(),
  /** O que falta receber ou pagar: o valor menos as baixas; "0.00" no liquidado e no cancelado. */
  saldoEmAberto: z.string().optional(),
  /** A soma dos recebimentos não estornados, também na cobrança recebida em parte; nulo sem nenhum e na saída. */
  valorRecebido: z.string().nullable().optional(),
  /**
   * O valor que a linha e os totais somam: o saldo do que está em aberto, o recebido do que quitou, o valor da saída paga e da
   * cancelada. É o mesmo número da Visão geral, do Dashboard e dos Relatórios.
   */
  valorVigente: z.string().optional(),
  vencimento: diaDoCalendario,
  /** Só na entrada. */
  competencia: competencia.nullable(),
  /** Nulo quando liquidado ou cancelado: não vence mais. */
  prazo: prazoDoLancamentoSchema.nullable(),
  /** UCs ligadas à cobrança. Na saída fica 0. O detalhe continua mandando a lista em `ucs`. */
  quantidadeDeUcs: z.number().int().nonnegative().optional(),
  /** Dia do pagamento ou do recebimento; nulo antes de liquidar. */
  liquidadoEm: diaDoCalendario.nullable(),
  anexos: z.number().int().nonnegative(),
  /** Versão para estorno. Só vem para quem pode estornar este pagamento. */
  pagamentoVisto: z.string().optional(),
  /** O pedido cancelado sem entrega não admite pagamento, nem em lote. */
  pagamentoBloqueado: z.literal(true).optional(),
  /** O comprovante atual (pagamento ou recebimento), quando houver: o "Pagar em lote" mostra o nome de cada conta. Opcional até a web ler. */
  comprovante: z.object({ nome: z.string(), tamanho: z.number().int().nonnegative() }).nullable().optional(),
  origem: z.object({
    tipo: origemDoLancamentoSchema,
    pedidoDeCompra: z.object({
      id: uuid,
      numero: z.number().int().positive(),
      /** O valor original do pedido (a cotação vencedora, que criou a conta). A correção fica só na conta. */
      valor: z.string().optional(),
    }).nullable(),
  }),
  /**
   * A saída que nasceu paga sem a aprovação F2: a tarifa e a despesa criadas na Conciliação
   * (e, depois, a "Paga" da Nova despesa, CC15). Derivada da origem. Opcional até a web ler.
   */
  pagoSemAprovacao: z.boolean().optional(),
  /**
   * A perna de uma transferência entre contas (C6): o código da transferência e o sentido. O
   * `codigo` do lançamento vem "TR-0012 · saída". Fora dos cards e sem ações.
   */
  transferencia: z.object({ id: uuid, codigo: z.string(), sentido: tipoDeLancamentoSchema }).optional(),
  createdAt: isoDate,
  /** Forma de pagamento. Opcional no resumo; o detalhe a repete como obrigatória. */
  forma: formaDoLancamentoSchema.nullable().optional(),
});
export type LancamentoResumo = z.infer<typeof lancamentoResumoSchema>;

/** Uma baixa na ficha da cobrança, ativa ou estornada. */
export const baixaDoLancamentoSchema = z.object({
  id: uuid,
  tipo: tipoDeBaixaSchema,
  valor: z.string(),
  /** O dia do recebimento, ou o da diferença. */
  dia: diaDoCalendario,
  /** Só no recebimento. */
  contaCorrente: z.object({ id: uuid, nome: z.string() }).nullable(),
  /** Só no desconto e no imposto retido. */
  motivo: z.string().nullable(),
  /** O recebimento que este corrigiu: é por ele que a tela acha o novo depois da correção. */
  corrigeId: uuid.nullable().optional(),
  registrada: registro,
  /** O recebimento já conferido com o extrato: não se estorna nem se corrige antes de desfazer a conciliação. */
  conciliada: z.boolean(),
  estornada: registro.extend({ motivo: z.string() }).nullable(),
  /** A pessoa pode estornar agora (gerência, baixa ativa e não conciliada). */
  podeEstornar: z.boolean(),
});
export type BaixaDoLancamento = z.infer<typeof baixaDoLancamentoSchema>;

export const lancamentoSchema = lancamentoResumoSchema.extend({
  /** As baixas da cobrança, da mais recente à mais antiga, com as estornadas; vazia na saída. */
  baixas: z.array(baixaDoLancamentoSchema).optional(),
  /** Recebida a menor antes das baixas existirem: a diferença não tem tipo nem motivo. A correção do recebido a classifica. */
  recebidoAMenorSemMotivo: z.boolean().optional(),
  forma: formaDoLancamentoSchema.nullable(),
  observacao: z.string().nullable(),
  /** Quem fez cada marco; nulo enquanto não aconteceu. No cancelado, `etapa` guarda onde ele parou, como em Compras. */
  marcos: z.object({
    criado: registro,
    aprovado: registro.nullable(),
    pago: registro.extend({ pagoEm: diaDoCalendario }).nullable(),
    recebido: registro.extend({ recebidoEm: diaDoCalendario, valor: z.string() }).nullable(),
    conciliado: registro.nullable(),
    cancelado: registro.extend({ motivo: z.string() }).nullable(),
  }),
  /** O que a pessoa da requisição pode fazer agora, já considerando etapa e acesso. */
  acoesPermitidas: z.array(z.enum(acoesDoLancamento)),
  podeEditar: z.boolean(),
  /** O projeto muda em qualquer etapa menos cancelado, e nunca na conta da compra nem na transferência (PLU-362, B3). Opcional até a web ler. */
  podeEditarProjeto: z.boolean().optional(),
  updatedAt: isoDate,
  // PLU-337: anexos, linha do tempo, etapas da entrada e o painel "O que falta".
  /**
   * Os anexos, atuais e substituídos, do mais recente ao mais antigo. (`anexos`,
   * herdado do resumo, segue sendo a contagem dos atuais.)
   */
  arquivos: z.array(anexoDoLancamentoSchema),
  comprovanteAtual: anexoDoLancamentoSchema.nullable(),
  linhaDoTempo: z.array(eventoDoLancamentoSchema),
  /**
   * Só na entrada: a NF viva vinculada à cobrança, do cadastro de Notas fiscais (`notaId`), ou o registro anterior a esse cadastro
   * (`legado`: só o número e quem registrou, sem nota; não se edita).
   */
  nf: z.object({
    numero: z.string(),
    serie: z.string().nullable().optional(),
    notaId: uuid.nullable(),
    legado: z.boolean(),
    registrada: registro,
    /** O arquivo da nota (PDF ou XML), do cadastro de Notas fiscais; baixa-se por `financeiro/notas-fiscais/:notaId/arquivo`. */
    arquivo: z.object({ nome: z.string(), formato: z.enum(["pdf", "xml"]), tamanho: z.number().int().nonnegative() }).nullable().optional(),
  }).nullable(),
  envio: registro.extend({ canal: z.string() }).nullable(),
  cobrancas: z.array(registro.extend({ canal: z.string(), nota: z.string().nullable() })),
  ucs: z.array(z.object({ id: uuid, codigo: z.string() })),
  pendencias: z.array(pendenciaDoLancamentoSchema),
  /** No detalhe, a transferência com as duas contas e a outra perna. */
  transferencia: z.object({
    id: uuid,
    codigo: z.string(),
    sentido: tipoDeLancamentoSchema,
    contaOrigem: z.object({ id: uuid, nome: z.string() }),
    contaDestino: z.object({ id: uuid, nome: z.string() }),
    /** O `id` é nulo quando a pessoa não alcança a outra perna (só Contas a pagar, ou só a receber). */
    outraPerna: z.object({ id: uuid.nullable(), codigo: z.string() }),
  }).optional(),
});
export type Lancamento = z.infer<typeof lancamentoSchema>;

/**
 * A resposta de `POST financeiro/lancamentos/:id/acoes`: a ficha como ela está ao fim da ação e, SÓ na ação `registrar_nf`, o id da nota
 * que ESTA ação criou (o do INSERT dentro da transação). A ficha traz a nota viva ATUAL (`nf.notaId`), que pode já ser outra se a nota foi
 * trocada entre a ação e a leitura; quem precisa saber qual nota a ação criou (por exemplo, os e2e, para limpar só o que criaram) lê daqui.
 */
export const respostaDaAcaoSchema = lancamentoSchema.extend({ notaFiscalCriada: z.object({ id: uuid }).optional() });
export type RespostaDaAcao = z.infer<typeof respostaDaAcaoSchema>;

// ---------------------------------------------------------------- lista

/** Os ids do filtro único de Situação, agrupados como no protótipo aprovado. */
export const situacoesDoFiltroFinanceiro = [
  "pagar",
  "pagar-aberto",
  "pagar-aprovado",
  "pagar-vencido",
  "receber",
  "receber-gerado",
  "receber-cobranca",
  "receber-vencido",
  "concluido",
  "pago",
  "recebido",
  "conciliado",
  "vencidos",
  /** Fora do protótipo: sem ele, os cancelados não aparecem em nenhuma situação. */
  "cancelado",
  /** As pernas das transferências entre contas (C6). */
  "transferencias",
] as const;
export const situacaoDoFiltroFinanceiroSchema = z.enum(situacoesDoFiltroFinanceiro);
export type SituacaoDoFiltroFinanceiro = z.infer<typeof situacaoDoFiltroFinanceiroSchema>;

/**
 * Vencimento, só do que não foi liquidado nem cancelado: `vencidos` antes de hoje,
 * `hoje`, `7` de hoje a hoje + 7 e `mes` até o fim do mês corrente, dias de Manaus.
 */
export const filtrosDeVencimento = ["vencidos", "hoje", "7", "mes"] as const;

export const LIMITE_DA_LISTA_DE_LANCAMENTOS = 300;

const filtrosDosLancamentos = {
  tipo: z.enum(["todos", ...tiposDeLancamento]).default("todos"),
  empresa: companyKeySchema.optional(),
  vencimento: z.enum(filtrosDeVencimento).optional(),
  /** Nome do favorecido, código ("CP-0412" ou "412") e descrição. */
  busca: z.string().trim().max(120).optional(),
  /** `true`: só as saídas pagas sem a aprovação F2 (`pagoSemAprovacao`). */
  pagoSemAprovacao: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
};

/**
 * O Status da tela de Lançamentos (abas e filtro avançado): `aberto` é tudo o que ainda não foi pago nem recebido (inclui as contas para
 * aprovar e as vencidas), `para_aprovar` só as despesas esperando a Gerente, `atraso` o aberto que já venceu, `pagos` o liquidado (pago,
 * recebido ou conciliado), `cancelados` os cancelados e `todos` tudo menos os cancelados. Transferências entre contas ficam de fora de
 * todos; só `situacao=transferencias` as lista. O número do chip das Tarefas (`em aberto`) e o total de `status=aberto` são o mesmo.
 */
export const statusDosLancamentos = ["aberto", "para_aprovar", "atraso", "pagos", "cancelados", "todos"] as const;
export const statusDosLancamentosSchema = z.enum(statusDosLancamentos);
export type StatusDosLancamentos = z.infer<typeof statusDosLancamentosSchema>;

/** Por onde a lista ordena (clique no cabeçalho da coluna). Sem `ordem`, vale a ordem de sempre (em aberto por vencimento, depois o liquidado). */
export const ordensDaListaDeLancamentos = ["lancamento", "vencimento", "status", "responsavel", "valor"] as const;
export const ordemDaListaDeLancamentosSchema = z.enum(ordensDaListaDeLancamentos);
export type OrdemDaListaDeLancamentos = z.infer<typeof ordemDaListaDeLancamentosSchema>;

/** Linhas por página da lista, quando a tela pagina. */
export const TAMANHO_PADRAO_DA_PAGINA_DE_LANCAMENTOS = 10;
export const TAMANHO_MAXIMO_DA_PAGINA_DE_LANCAMENTOS = 50;

/** Os filtros avançados (Figma 02O), comuns à lista e ao quadro. */
const filtrosAvancadosDosLancamentos = {
  categoriaId: uuid.optional(),
  /** O centro de custo (projeto). */
  projetoId: uuid.optional(),
  /** O banco (conta corrente). */
  contaCorrenteId: uuid.optional(),
  responsavelId: uuid.optional(),
  /** Vence de … até …, só do que tem vencimento; as duas pontas valem inclusive. */
  venceDe: diaDoCalendario.optional(),
  venceAte: diaDoCalendario.optional(),
};

/**
 * Sem situação, vale tudo, inclusive o liquidado; os cancelados só aparecem em
 * `situacao=cancelado`. Ordem: em aberto por vencimento crescente, depois os
 * liquidados do mais recente para o mais antigo, depois os cancelados.
 */
export const listarLancamentosQuerySchema = z
  .object({
    ...filtrosDosLancamentos,
    ...filtrosAvancadosDosLancamentos,
    situacao: situacaoDoFiltroFinanceiroSchema.optional(),
    /** O Status da tela (abas e filtro avançado). Não vale junto com `situacao`. */
    status: statusDosLancamentosSchema.optional(),
    /** Só as entradas (cobranças) deste cliente; a ficha do cliente lê por aqui. */
    clientId: uuid.optional(),
    ordem: ordemDaListaDeLancamentosSchema.optional(),
    direcao: z.enum(["asc", "desc"]).default("asc"),
    /** Paginação: sem `tamanho`, a lista vem inteira até o teto de LIMITE_DA_LISTA_DE_LANCAMENTOS itens (como sempre veio). */
    pagina: z.coerce.number().int().min(1).max(10_000).default(1),
    tamanho: z.coerce.number().int().min(1).max(TAMANHO_MAXIMO_DA_PAGINA_DE_LANCAMENTOS).optional(),
  })
  .strict()
  // O vencimento só vale para o que está em aberto: com os cancelados, a lista seria sempre vazia.
  .refine((q) => !((q.situacao === "cancelado" || q.status === "cancelados") && (q.vencimento || q.venceDe || q.venceAte)), { path: ["vencimento"], message: "o vencimento não se aplica aos cancelados" })
  .refine((q) => !(q.situacao && q.status), { path: ["status"], message: "use a situação ou o status, não os dois" })
  .refine((q) => !(q.venceDe && q.venceAte && q.venceDe > q.venceAte), { path: ["venceAte"], message: "o fim do período vem depois do início" });
export type ListarLancamentosQuery = z.infer<typeof listarLancamentosQuerySchema>;

/**
 * Metric cards até `ate` (o fim do mês corrente em Manaus), em aberto. Valem a
 * empresa filtrada e ignoram tipo, situação, vencimento e busca. O que a pessoa
 * não alcança vem nulo e o card some (quem só tem `pagar` não vê o a receber nem
 * o saldo projetado).
 */
export const resumoDosLancamentosSchema = z.object({
  ate: diaDoCalendario,
  aReceber: z.object({ valor: z.string(), quantidade: z.number().int().nonnegative() }).nullable(),
  aPagar: z
    .object({ valor: z.string(), quantidade: z.number().int().nonnegative(), paraAprovar: z.number().int().nonnegative() })
    .nullable(),
  /**
   * a receber − a pagar até `ate`, mais o saldo nas contas. O saldo é o calculado no Plugga OS
   * (o saldo inicial de cada conta ativa mais o liquidado depois); sem nenhuma conta com
   * saldo inicial, `saldoNasContas` é nulo. `contasSemSaldoInicial`: as contas ativas que ficaram
   * fora da soma, para a tela pedir o saldo inicial. Nulo sem acesso aos dois tipos.
   */
  saldoProjetado: z.object({ valor: z.string(), saldoNasContas: z.string().nullable(), contasSemSaldoInicial: z.number().int().nonnegative().optional() }).nullable(),
  /** Vencidos de qualquer data, só do que a pessoa alcança; a parte que ela não alcança vem nula. */
  vencidos: z.object({
    valor: z.string(),
    aReceber: z.string().nullable(),
    aPagar: z.string().nullable(),
    /** Quantas cobranças e contas estão vencidas, e o dia do vencimento mais antigo (Visão geral). Opcionais até a web ler. */
    quantidadeAReceber: z.number().int().nonnegative().nullable().optional(),
    quantidadeAPagar: z.number().int().nonnegative().nullable().optional(),
    maisAntigo: diaDoCalendario.nullable().optional(),
  }),
});
export type ResumoDosLancamentos = z.infer<typeof resumoDosLancamentosSchema>;

export const listarLancamentosRespostaSchema = z.object({
  itens: z.array(lancamentoResumoSchema),
  /** Total do filtro, que pode passar do teto de itens. */
  total: z.number().int().nonnegative(),
  /** A página devolvida, o tamanho dela e quantas há (sem `tamanho` na consulta: 1, o total de itens e 1). Opcionais até a web ler. */
  pagina: z.number().int().positive().optional(),
  tamanho: z.number().int().positive().optional(),
  paginas: z.number().int().positive().optional(),
  /** A soma do filtro inteiro (não só da página): o que entra e o que sai. Opcional até a web ler. */
  totais: z.object({ entradas: z.string(), saidas: z.string() }).optional(),
  resumo: resumoDosLancamentosSchema,
  /** Que tipos a pessoa alcança, para a tela esconder o filtro e os grupos que não valem. */
  alcance: z.object({ saidas: z.boolean(), entradas: z.boolean() }),
});
export type ListarLancamentosResposta = z.infer<typeof listarLancamentosRespostaSchema>;

// ---------------------------------------------------------------- quadro

/**
 * As quatro colunas do Quadro de Lançamentos (Figma 02C): as despesas esperando a Gerente, o que está em aberto (despesas aprovadas e
 * todas as receitas antes do recebimento), o que foi pago ou recebido e ainda não foi conciliado, e o conciliado do mês.
 */
export const colunasDoQuadroDeLancamentos = ["para_aprovar", "em_aberto", "pago", "conciliado"] as const;
export const colunaDoQuadroDeLancamentosSchema = z.enum(colunasDoQuadroDeLancamentos);
export type ColunaDoQuadroDeLancamentos = z.infer<typeof colunaDoQuadroDeLancamentosSchema>;

/** Situação não se aplica ao quadro: as colunas já são a situação. */
export const quadroFinanceiroQuerySchema = z.object({ ...filtrosDosLancamentos, ...filtrosAvancadosDosLancamentos }).strict();
export type QuadroFinanceiroQuery = z.infer<typeof quadroFinanceiroQuerySchema>;

/**
 * As quatro colunas, na ordem de `colunasDoQuadroDeLancamentos`. Cancelados ficam
 * fora. `conciliado` traz só os conciliados no mês corrente de Manaus. Os totais
 * somam o conjunto inteiro da coluna, mesmo quando os itens passam do teto.
 */
export const quadroFinanceiroSchema = z.object({
  colunas: z.array(
    z.object({
      id: colunaDoQuadroDeLancamentosSchema,
      quantidade: z.number().int().nonnegative(),
      totalEntradas: z.string(),
      totalSaidas: z.string(),
      itens: z.array(lancamentoResumoSchema),
    }),
  ),
  alcance: z.object({ saidas: z.boolean(), entradas: z.boolean() }),
});
export type QuadroFinanceiro = z.infer<typeof quadroFinanceiroSchema>;

/** Teto de cards por coluna do quadro. */
export const LIMITE_DE_CARDS_POR_COLUNA = 100;

// ---------------------------------------------------------------- só os metric cards

/** `GET financeiro/lancamentos/resumo`: os metric cards sem a lista (o quadro usa). Só a empresa recorta. */
export const resumoDosLancamentosQuerySchema = z.object({ empresa: companyKeySchema.optional() }).strict();
export type ResumoDosLancamentosQuery = z.infer<typeof resumoDosLancamentosQuerySchema>;

export const resumoDosLancamentosRespostaSchema = z.object({
  resumo: resumoDosLancamentosSchema,
  alcance: z.object({ saidas: z.boolean(), entradas: z.boolean() }),
});
export type ResumoDosLancamentosResposta = z.infer<typeof resumoDosLancamentosRespostaSchema>;

// ---------------------------------------------------------------- caixa dia a dia (Visão geral)

/** `GET financeiro/caixa-dia-a-dia`: só a empresa recorta, como o resumo. */
export const caixaDiaADiaQuerySchema = resumoDosLancamentosQuerySchema;
export type CaixaDiaADiaQuery = ResumoDosLancamentosQuery;

/**
 * O gráfico "Caixa dia a dia": o que vence em aberto, dia a dia, de hoje até o fim do mês corrente em Manaus, mais o balde
 * dos vencidos (`dia` nulo, tudo o que venceu antes de hoje). O saldo de cada ponto é o saldo nas contas de hoje mais as
 * entradas menos as saídas até aquele ponto, os vencidos já dentro do primeiro; o último ponto fecha igual ao saldo
 * projetado do resumo. O que a pessoa não alcança vem nulo; sem acesso aos dois tipos não há saldo.
 */
export const caixaDiaADiaSchema = z.object({
  hoje: diaDoCalendario,
  ate: diaDoCalendario,
  dias: z.array(z.object({
    dia: diaDoCalendario.nullable(),
    entradas: z.string().nullable(),
    saidas: z.string().nullable(),
    saldo: z.string().nullable(),
  })),
  alcance: z.object({ saidas: z.boolean(), entradas: z.boolean() }),
});
export type CaixaDiaADia = z.infer<typeof caixaDiaADiaSchema>;

// ---------------------------------------------------------------- cobrança manual (PLU-337, A7)

/**
 * `POST financeiro/cobrancas` → Lancamento (entrada `gerada`, origem `cobranca_manual`).
 * Uma por cliente, empresa e competência (F3): a repetida é 409 com
 * `existente: { codigo, id }` da existente. Categoria de receita da empresa; as UCs
 * são do cliente e ficam listadas dentro da cobrança.
 */
export const criarCobrancaSchema = z
  .object({
    empresa: companyKeySchema,
    clientId: uuid,
    competencia,
    categoriaId: uuid,
    contaCorrenteId: uuid.nullable().optional(),
    descricao: textoObrigatorio(200),
    valor: valorPositivo,
    vencimento: diaDoCalendario,
    ucIds: z.array(uuid).max(100).default([]),
    observacao: textoOpcional(2000),
    /** O projeto (centro de custo) a que a cobrança pertence; ativo e da mesma empresa (PLU-362). */
    projetoId: uuid.nullable().optional(),
    /** Quem responde pelo lançamento; sem ele, vale quem cria. Outra pessoa tem de ser do Financeiro. */
    responsavelId: uuid.optional(),
    /** `pago` cria a cobrança já recebida hoje (exige a conta onde entrou); o comprovante é opcional. */
    status: statusDeCriacao.optional(),
    /** Só com `pago`: quanto entrou, quando não foi o valor inteiro. Menor que o valor pede a `diferenca`. */
    valorRecebido: valorPositivo.optional(),
    diferenca: diferencaDoRecebimentoSchema.optional(),
  })
  .strict();
export type CriarCobranca = z.infer<typeof criarCobrancaSchema>;

/** `POST financeiro/cobrancas`: o JSON, ou, no multipart com o comprovante, o JSON em texto no campo `dados`. */
export const criarCobrancaCorpoSchema = comDadosEmTexto(criarCobrancaSchema);

/** `GET financeiro/clientes?busca=` (2+ letras): só id, nome e as UCs. */
export const buscarClientesDoFinanceiroQuerySchema = z.object({ busca: z.string().trim().min(2).max(120) }).strict();
export type BuscarClientesDoFinanceiroQuery = z.infer<typeof buscarClientesDoFinanceiroQuerySchema>;
export const clientesDoFinanceiroRespostaSchema = z.object({
  itens: z.array(z.object({ id: uuid, nome: z.string(), ucs: z.array(z.object({ id: uuid, codigo: z.string() })) })),
});
export type ClientesDoFinanceiroResposta = z.infer<typeof clientesDoFinanceiroRespostaSchema>;

/**
 * `GET financeiro/clientes/:id/cobrancas`: as cobranças (entradas) do cliente que ainda não foram
 * recebidas nem canceladas, para a ficha do cliente. `emAberto` soma tudo o que está em aberto,
 * já com as vencidas; `vencidas` é a parte cujo vencimento ficou antes de hoje (dia de Manaus).
 * Valores em string com 2 casas; cliente sem cobrança volta zerado.
 */
export const cobrancasDoClienteSchema = z.object({
  emAberto: z.object({ valor: z.string(), quantidade: z.number().int().nonnegative() }),
  vencidas: z.object({ valor: z.string(), quantidade: z.number().int().nonnegative() }),
});
export type CobrancasDoCliente = z.infer<typeof cobrancasDoClienteSchema>;

/**
 * `GET financeiro/cobrancas/sugestao?empresa=&clientId=&competencia=` (F4): o valor
 * da cobrança do mesmo cliente e empresa na competência anterior mais recente.
 */
export const sugestaoDeCobrancaQuerySchema = z.object({ empresa: companyKeySchema, clientId: uuid, competencia }).strict();
export type SugestaoDeCobrancaQuery = z.infer<typeof sugestaoDeCobrancaQuerySchema>;
export const sugestaoDeCobrancaRespostaSchema = z.object({
  valor: z.string().nullable(),
  competencia: competencia.nullable(),
  codigo: z.string().nullable(),
});
export type SugestaoDeCobrancaResposta = z.infer<typeof sugestaoDeCobrancaRespostaSchema>;

// ---------------------------------------------------------------- baixar comprovantes (PLU-337)

/**
 * `GET financeiro/comprovantes.zip?empresa=&de=&ate=&tipo=` → application/zip com os
 * comprovantes ATUAIS dos lançamentos pagos ou recebidos no período (pelo dia do
 * pagamento ou do recebimento), com o nome padronizado. Só os tipos que a pessoa
 * alcança. Até 500 arquivos; acima disso, 422 pedindo período menor.
 */
export const LIMITE_DE_COMPROVANTES_NO_ZIP = 500;

/** `GET financeiro/comprovantes.zip?ids=a,b,c`: os comprovantes atuais dos lançamentos escolhidos na lista (o "Baixar comprovantes" do lote). */
export const baixarComprovantesDosIdsQuerySchema = z
  .object({ ids: z.preprocess((v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : v), z.array(uuid).min(1).max(100)) })
  .strict();
export type BaixarComprovantesDosIdsQuery = z.infer<typeof baixarComprovantesDosIdsQuerySchema>;

// ---------------------------------------------------------------- ações em lote (Figma 02P e 02Q)

/**
 * `POST financeiro/lancamentos/lote`: a mesma ação em vários lançamentos da lista. Cada um é conferido e gravado à parte (o que falha não
 * desfaz o que passou) e a resposta diz, um a um, o que aconteceu. As regras são as da ação feita num só lançamento:
 * - `aprovar`: despesas para aprovar, só a Gerente;
 * - `registrar_pagamento`: despesas aprovadas; o dia não é futuro; usa a forma e a conta corrente do próprio lançamento (sem elas, a
 *   linha falha pedindo para completar) e o comprovante atual já anexado (sem ele, a linha falha);
 * - `mudar_responsavel`: quem pode editar o lançamento; a pessoa é do Financeiro.
 */
export const acaoEmLoteSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("aprovar"), ids: z.array(uuid).min(1).max(100) }).strict(),
  z.object({ acao: z.literal("registrar_pagamento"), ids: z.array(uuid).min(1).max(100), pagoEm: diaDoCalendario }).strict(),
  z.object({ acao: z.literal("mudar_responsavel"), ids: z.array(uuid).min(1).max(100), responsavelId: uuid }).strict(),
]);
export type AcaoEmLote = z.infer<typeof acaoEmLoteSchema>;

export const resultadoDoLoteSchema = z.object({
  resultados: z.array(z.discriminatedUnion("ok", [
    z.object({ id: uuid, codigo: z.string(), ok: z.literal(true) }),
    z.object({ id: uuid, codigo: z.string(), ok: z.literal(false), erro: z.string() }),
  ])),
  passaram: z.number().int().nonnegative(),
  falharam: z.number().int().nonnegative(),
});
export type ResultadoDoLote = z.infer<typeof resultadoDoLoteSchema>;
export const baixarComprovantesQuerySchema = z
  .object({
    empresa: companyKeySchema.optional(),
    de: diaDoCalendario,
    ate: diaDoCalendario,
    tipo: z.enum(["todos", ...tiposDeLancamento]).default("todos"),
  })
  .strict()
  .refine((q) => q.de <= q.ate, { path: ["ate"], message: "o fim do período vem depois do início" });
export type BaixarComprovantesQuery = z.infer<typeof baixarComprovantesQuerySchema>;

// ---------------------------------------------------------------- conciliação (PLU-339)
// O extrato vem do banco, por arquivo (OFX; CSV depois). A descrição dos movimentos é dado bancário: só aparece nesta tela.

export const origensDoExtrato = ["ofx", "csv"] as const;
export const estadosDoMovimentoDoExtrato = ["pendente", "conciliado", "marcado"] as const;

/** Uma linha do extrato bancário: o valor com sinal (+ crédito, − débito). */
export const movimentoDoExtratoSchema = z.object({
  id: uuid,
  contaCorrenteId: uuid,
  dia: diaDoCalendario,
  valor: z.string(),
  descricao: z.string(),
  estado: z.enum(estadosDoMovimentoDoExtrato),
  /**
   * A linha parece tarifa bancária (C5): débito com o tipo FEE ou SRVCHG no OFX, ou com
   * tarifa, TAR, cesta ou manutenção de conta na descrição. A tela põe o "Criar tarifa" à frente.
   */
  pareceTarifa: z.boolean().optional(),
});
export type MovimentoDoExtrato = z.infer<typeof movimentoDoExtratoSchema>;

/** Um arquivo de extrato importado. `repetidos`: os movimentos que já tinham entrado por outro arquivo. */
export const extratoImportadoSchema = z.object({
  id: uuid,
  contaCorrenteId: uuid,
  origem: z.enum(origensDoExtrato),
  arquivoNome: z.string(),
  periodo: z.object({ de: diaDoCalendario, ate: diaDoCalendario }),
  /** O saldo que o banco informa no arquivo, só para conferência. */
  saldoInformado: z.object({ valor: z.string(), em: diaDoCalendario }).nullable(),
  movimentos: z.number().int().nonnegative(),
  novos: z.number().int().nonnegative(),
  repetidos: z.number().int().nonnegative(),
  importadoEm: isoDate,
  /**
   * Só na resposta da importação: deu para conferir se o arquivo é da conta? Falso quando
   * falta o número da conta no cadastro ou no arquivo; a tela avisa para a pessoa conferir.
   */
  contaConferida: z.boolean().optional(),
});
export type ExtratoImportado = z.infer<typeof extratoImportadoSchema>;

/** `GET financeiro/conciliacao/movimentos`: uma conta e um período de até um ano. */
export const listarMovimentosDoExtratoQuerySchema = z
  .object({ contaCorrenteId: uuid, de: diaDoCalendario, ate: diaDoCalendario })
  .strict()
  .refine((q) => q.de <= q.ate, { message: "O fim do período vem depois do início.", path: ["ate"] })
  .refine((q) => (Date.parse(q.ate) - Date.parse(q.de)) / 86_400_000 <= 366, { message: "O período vai até um ano.", path: ["ate"] });
export type ListarMovimentosDoExtratoQuery = z.infer<typeof listarMovimentosDoExtratoQuerySchema>;

export const movimentosDoExtratoRespostaSchema = z.object({
  itens: z.array(movimentoDoExtratoSchema),
  /** Os arquivos com movimento no período, do mais recente para o mais antigo. */
  extratos: z.array(extratoImportadoSchema),
});
export type MovimentosDoExtratoResposta = z.infer<typeof movimentosDoExtratoRespostaSchema>;

// ---------------------------------------------------------------- conciliar (PLU-339, C3)

/** O lado do Plugga OS no par: o lançamento pago ou recebido, com o valor liquidado sem sinal. */
export const lancamentoNaConciliacaoSchema = z.object({
  id: uuid,
  /** Na entrada, o recebimento deste par: a cobrança com vários recebimentos aparece uma vez por recebimento. Nulo na saída. */
  baixaId: uuid.nullable().optional(),
  /**
   * Na entrada, quanto a cobrança espera deste recebimento (o cobrado menos as outras baixas). Corrigir para menos do que isso pede
   * a `diferenca`. Nulo na saída.
   */
  esperado: z.string().nullable().optional(),
  /** A cobrança tem imposto retido ou desconto que a correção mantém: o que passa do recebido atual é juros ou valor cobrado errado. */
  comAbatimento: z.boolean().optional(),
  /** Até este valor, o que passa do recebido só consome o desconto de uma correção anterior: não são juros. Nulo na saída. */
  jurosAcimaDe: z.string().nullable().optional(),
  /** Quanto a cobrança ainda tem a receber. Com saldo, corrigir o recebimento muda só ele: o resto continua a receber. "0.00" na quitada e na saída. */
  saldoEmAberto: z.string().optional(),
  tipo: tipoDeLancamentoSchema,
  codigo: z.string(),
  empresa: companyKeySchema,
  contaCorrenteId: uuid,
  /** O fornecedor (saída) ou o cliente (entrada), pronto para a linha. */
  favorecido: z.string(),
  descricao: z.string(),
  valor: z.string(),
  liquidadoEm: diaDoCalendario,
  /** "Marcar pendente" do lado do lançamento: o pago que ainda não apareceu no extrato. */
  marcado: z.boolean(),
  /** A perna de uma transferência entre contas (C6): `favorecido` vem "Transferência para/de <conta>". */
  transferencia: z.boolean().optional(),
});
export type LancamentoNaConciliacao = z.infer<typeof lancamentoNaConciliacaoSchema>;

const parDaConciliacaoSchema = z.object({ movimento: movimentoDoExtratoSchema, lancamento: lancamentoNaConciliacaoSchema });

const camposDoEscopoDaConciliacao = { contaCorrenteId: uuid.optional(), empresa: companyKeySchema.optional(), de: diaDoCalendario, ate: diaDoCalendario };
const inicioAntesDoFim = (q: { de: string; ate: string }): boolean => q.de <= q.ate;
const ateUmAno = (q: { de: string; ate: string }): boolean => (Date.parse(q.ate) - Date.parse(q.de)) / 86_400_000 <= 366;
const FIM_ANTES = { message: "O fim do período vem depois do início.", path: ["ate"] };
const MAIS_DE_UM_ANO = { message: "O período vai até um ano.", path: ["ate"] };

/** Uma conta, ou todas as que a pessoa alcança (filtradas pela empresa, se vier), num período de até um ano. */
export const escopoDaConciliacaoSchema = z.object(camposDoEscopoDaConciliacao).strict()
  .refine(inicioAntesDoFim, FIM_ANTES)
  .refine(ateUmAno, MAIS_DE_UM_ANO);
export type EscopoDaConciliacao = z.infer<typeof escopoDaConciliacaoSchema>;

/**
 * `GET financeiro/conciliacao`. Sugerido: mesma conta, mesmo sentido (saída = débito), mesmo
 * valor e data a ±3 dias, par único dos dois lados. Valor diferente: idem, com outro valor.
 * `faltaConciliar`: os movimentos não conciliados (em módulo) mais o liquidado dos sem extrato.
 */
export const painelDaConciliacaoSchema = z.object({
  escopo: z.object({ contaCorrenteId: uuid.nullable(), empresa: companyKeySchema.nullable(), de: diaDoCalendario, ate: diaDoCalendario }),
  resumo: z.object({
    movimentos: z.number().int().nonnegative(),
    conciliados: z.number().int().nonnegative(),
    sugeridos: z.number().int().nonnegative(),
    valorDiferente: z.number().int().nonnegative(),
    semLancamento: z.number().int().nonnegative(),
    semExtrato: z.number().int().nonnegative(),
    faltaConciliar: z.string(),
  }),
  sugeridos: z.array(parDaConciliacaoSchema),
  /** `diferenca`: o lançamento menos o extrato, com sinal. */
  valorDiferente: z.array(parDaConciliacaoSchema.extend({ diferenca: z.string() })),
  /**
   * Os pendentes e os marcados. `candidatos`: os possíveis pela mesma regra do sugerido (mesma
   * conta, sentido e valor, a ±3 dias, sem par e não marcados), cada um pelo `baixaId` (na entrada,
   * o recebimento) ou pelo `id` (na saída): é a chave do lado do Plugga OS, também em `deOutroValor`. Com 2 ou
   * mais, a linha é ambígua e a pessoa escolhe o par. `deOutroValor`: sem nenhum deles, os de
   * valor diferente que a pessoa pode ligar à mão (e então corrigir o valor).
   */
  semLancamento: z.array(movimentoDoExtratoSchema.extend({ candidatos: z.array(uuid).optional(), deOutroValor: z.array(uuid).optional() })),
  /** `candidatos`: os ids das linhas do extrato possíveis, pelo mesmo critério. */
  semExtrato: z.array(lancamentoNaConciliacaoSchema.extend({ candidatos: z.array(uuid).optional() })),
  /**
   * Os lançamentos candidatos de uma linha sem par que não estão em `semExtrato`: os liquidados
   * logo antes ou logo depois do período (a janela de ±3 dias), para a tela mostrar o par.
   */
  lancamentosCandidatos: z.array(lancamentoNaConciliacaoSchema).optional(),
  /** `valorCorrigido`: o lançamento teve o valor corrigido; desfazer a conciliação não devolve o anterior. */
  conciliados: z.array(parDaConciliacaoSchema.extend({ conciliadoEm: isoDate, conciliadoPor: z.object({ id: uuid, nome: z.string() }).nullable(), valorCorrigido: z.boolean().optional() })),
  /** Os arquivos de extrato do escopo que tocam o período. */
  extratos: z.array(extratoImportadoSchema),
});
export type PainelDaConciliacao = z.infer<typeof painelDaConciliacaoSchema>;

/** `POST financeiro/conciliacao/conciliar`: sempre o mesmo valor; senão, 409 com a mensagem pronta. */
export const conciliarSchema = z.object({
  movimentoId: uuid,
  lancamentoId: uuid,
  /** O recebimento a conciliar; sem ele, o da cobrança que casa com a linha (o dia mais próximo). */
  baixaId: uuid.optional(),
}).strict();
export type Conciliar = z.infer<typeof conciliarSchema>;

/** Quantos pares da tela o "Conciliar os N" leva por vez (o corpo cabe no limite do servidor). */
export const LIMITE_DE_PARES_VISTOS = 500;

/**
 * `POST financeiro/conciliacao/conciliar-sugeridos`: o escopo e, em `vistos`, os pares que a tela mostrava como sugeridos (já com a
 * busca). A API recalcula os sugeridos e concilia só os que também estão em `vistos`, dizendo quais não foram e por quê.
 */
export const conciliarSugeridosSchema = z.object({ ...camposDoEscopoDaConciliacao, vistos: z.array(conciliarSchema).max(LIMITE_DE_PARES_VISTOS).optional() }).strict()
  .refine(inicioAntesDoFim, FIM_ANTES)
  .refine(ateUmAno, MAIS_DE_UM_ANO);
export type ConciliarSugeridos = z.infer<typeof conciliarSugeridosSchema>;

/**
 * Por que um par que a tela mostrava não foi conciliado: o lançamento ou o recebimento mudou (estornado, cancelado, outro valor ou
 * conta), alguém já o conciliou, ou ele deixou de ser sugestão (marcado para ver depois, ou agora há mais de um candidato).
 */
export const motivosDeForaDoLote = ["lancamento_mudou", "ja_conciliado", "deixou_de_ser_sugerido"] as const;
export type MotivoDeForaDoLote = (typeof motivosDeForaDoLote)[number];
export const sugeridosConciliadosSchema = z.object({
  conciliados: z.number().int().nonnegative(),
  deFora: z.array(z.object({ movimentoId: uuid, lancamentoId: uuid, motivo: z.enum(motivosDeForaDoLote) })),
});
export type SugeridosConciliados = z.infer<typeof sugeridosConciliadosSchema>;

/** `POST financeiro/conciliacao/desfazer`: só a gerência. O motivo é opcional (decisão do André, 21/12/2026: desfazer sem motivo); sem ele a API guarda um texto padrão. */
export const desfazerConciliacaoSchema = z.object({ movimentoId: uuid, motivo: z.string().trim().max(500).optional() }).strict();
export type DesfazerConciliacao = z.infer<typeof desfazerConciliacaoSchema>;

/** `POST financeiro/conciliacao/marcar`: "Marcar pendente" e "Retomar", da linha do extrato ou do lançamento. */
export const marcarNaConciliacaoSchema = z.union([
  z.object({ movimentoId: uuid, marcado: z.boolean() }).strict(),
  // Na entrada, `baixaId` marca um recebimento; sem ele, todos os da cobrança ainda não conciliados.
  z.object({ lancamentoId: uuid, baixaId: uuid.optional(), marcado: z.boolean() }).strict(),
]);
export type MarcarNaConciliacao = z.infer<typeof marcarNaConciliacaoSchema>;

// ---------------------------------------------------------------- criar na conciliação (PLU-339, C5)
// O lançamento que nasce de uma linha do extrato sem par: pago (ou recebido) no dia da linha,
// na conta dela, e conciliado com ela quando o valor é o mesmo.

const LIMITE_DO_LOTE_DE_TARIFAS = 200;

/** `GET financeiro/conciliacao/movimentos/:id/tarifa`: o que o diálogo "Criar tarifa" já traz preenchido. */
export const sugestaoDaTarifaSchema = z.object({
  movimento: movimentoDoExtratoSchema,
  /** A categoria de tarifas da empresa da conta; nula, o diálogo pede uma categoria de despesa. */
  categoria: z.object({ id: uuid, codigo: z.string(), nome: z.string() }).nullable(),
  /** O fornecedor da última tarifa da mesma conta, se ainda ativo. */
  fornecedor: z.object({ id: uuid, nome: z.string() }).nullable(),
});
export type SugestaoDaTarifa = z.infer<typeof sugestaoDaTarifaSchema>;

/**
 * `POST financeiro/conciliacao/tarifa`: de quem tem a tela Conciliação. O valor e o dia são os da
 * linha (débito pendente ou marcado); a tarifa nasce paga e conciliada. Com a categoria de tarifas
 * marcada na empresa, `categoriaId` pode faltar (outro é 400); sem ela, é obrigatório.
 */
export const criarTarifaSchema = z.object({
  movimentoId: uuid,
  fornecedorId: uuid,
  categoriaId: uuid.optional(),
  descricao: textoObrigatorio(200).optional(),
}).strict();
export type CriarTarifa = z.infer<typeof criarTarifaSchema>;

/**
 * `POST financeiro/conciliacao/tarifas`: "Criar as N tarifas". Cada linha usa a categoria marcada
 * e o fornecedor da última tarifa da conta dela; `fornecedorId` e `categoriaId` só entram onde
 * falta a sugestão. Uma transação por linha: a que falha vai em `recusadas`, e as outras ficam.
 */
export const criarTarifasSchema = z.object({
  movimentoIds: z.array(uuid).min(1).max(LIMITE_DO_LOTE_DE_TARIFAS).refine((ids) => new Set(ids).size === ids.length, "Linhas repetidas."),
  fornecedorId: uuid.optional(),
  categoriaId: uuid.optional(),
}).strict();
export type CriarTarifas = z.infer<typeof criarTarifasSchema>;

export const tarifasCriadasSchema = z.object({
  criadas: z.number().int().nonnegative(),
  recusadas: z.array(z.object({ movimentoId: uuid, mensagem: z.string() })),
});
export type TarifasCriadas = z.infer<typeof tarifasCriadasSchema>;

const doExtrato = {
  movimentoId: uuid,
  descricao: textoObrigatorio(200),
  /** Padrão: o valor da linha. Outro valor só com `conciliar: false` ("Criar sem conciliar"). */
  valor: valorPositivo.optional(),
  /** Padrão true: concilia com a linha. Falso: nasce pago (ou recebido) e a linha fica sem par. */
  conciliar: z.boolean().default(true),
  /** Quem responde pelo lançamento (padrão: quem criou), o centro de custo e a observação: os campos da janela Novo lançamento (Figma 04D). */
  responsavelId: uuid.nullable().optional(),
  projetoId: uuid.nullable().optional(),
  observacao: textoOpcional(2000),
};

/**
 * `POST financeiro/conciliacao/lancamento`: a criação guiada de uma linha sem par, no dia e na
 * conta dela. A saída (débito) é só da gerência e nasce paga sem a aprovação F2; a entrada
 * (crédito), de quem tem a tela Conciliação, nasce recebida, na competência do mês do crédito
 * se não vier outra.
 */
export const criarLancamentoDoExtratoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("saida"), ...doExtrato, fornecedorId: uuid, categoriaId: uuid.optional(), forma: formaDoLancamentoSchema.optional() }).strict(),
  z.object({ tipo: z.literal("entrada"), ...doExtrato, clienteId: uuid, categoriaId: uuid, competencia: competencia.optional(),
    // `valor` é o cobrado e o recebido é o da linha: cobrado maior que a linha pede a `diferenca`, e pode conciliar.
    diferenca: diferencaDoRecebimentoSchema.optional() }).strict(),
]);
export type CriarLancamentoDoExtrato = z.infer<typeof criarLancamentoDoExtratoSchema>;

/** A resposta do "Criar tarifa" e da criação guiada. */
export const lancamentoCriadoNaConciliacaoSchema = z.object({
  lancamento: z.object({ id: uuid, codigo: z.string() }),
  conciliado: z.boolean(),
});
export type LancamentoCriadoNaConciliacao = z.infer<typeof lancamentoCriadoNaConciliacaoSchema>;

// ---------------------------------------------------------------- transferência entre contas (PLU-339, C6)
// Duas contas da mesma empresa, com número próprio (TR-0001): a saída na origem, já paga, e a
// entrada no destino, já recebida, com o mesmo valor e dia. Só a gerência do Financeiro cria.

/** `POST financeiro/transferencias`. O dia não pode ser futuro. */
export const criarTransferenciaSchema = z.object({
  contaOrigemId: uuid,
  contaDestinoId: uuid,
  valor: valorPositivo,
  dia: diaDoCalendario,
  descricao: textoObrigatorio(200).optional(),
}).strict().refine((t) => t.contaOrigemId !== t.contaDestinoId, { message: "Escolha duas contas diferentes.", path: ["contaDestinoId"] });
export type CriarTransferencia = z.infer<typeof criarTransferenciaSchema>;

/**
 * `POST financeiro/conciliacao/transferencia`: de uma linha sem par. Débito: a conta da linha é
 * a origem; crédito: o destino. O valor e o dia são os da linha, e a perna dela nasce conciliada.
 */
export const transferenciaDoExtratoSchema = z.object({
  movimentoId: uuid,
  outraContaId: uuid,
  descricao: textoObrigatorio(200).optional(),
}).strict();
export type TransferenciaDoExtrato = z.infer<typeof transferenciaDoExtratoSchema>;

export const transferenciaCriadaSchema = z.object({
  transferencia: z.object({ id: uuid, codigo: z.string() }),
  saida: z.object({ id: uuid, codigo: z.string() }),
  entrada: z.object({ id: uuid, codigo: z.string() }),
  conciliado: z.boolean(),
});
export type TransferenciaCriada = z.infer<typeof transferenciaCriadaSchema>;
