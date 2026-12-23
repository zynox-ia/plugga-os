import { z } from "zod";
import { leadProposalSchema } from "./lead-proposals.js";
import { dealSolarProjectSchema, leadSolarProjectSchema } from "./solar.js";
import { customFieldValuesSchema } from "./custom-fields.js";

import {
  cepOpcional,
  clientContactInputSchema,
  clientContactSchema,
  clientPersonTypeSchema,
  emailOpcional,
  documentoOpcional,
  origemOpcional,
  problemasDoCadastro,
  telefoneOpcional,
  textoOpcional,
  ufOpcional,
  type ClientContactInput,
} from "./clients.js";
import { companyKeySchema } from "./organization.js";
import { decimalString, isoDate, uuid } from "./primitivas.js";

/**
 * Negócios no quadro do pipeline (PLU-271). O negócio herda a empresa do
 * pipeline em que está; Ganho e Perdido são desfechos que o encerram, não
 * etapas. Datas de calendário (previsão, revisita) são texto AAAA-MM-DD.
 *
 * Desde a PLU-271/Fatia 1, o lead tem dados próprios (não um Client): só vira
 * cliente por conversão, explícita ou automática por documento. `clientId` é
 * opcional em todo o ciclo de vida do negócio aberto.
 */

export const dealStatuses = ["open", "won", "lost"] as const;
export const dealStatusSchema = z.enum(dealStatuses);
export type DealStatus = z.infer<typeof dealStatusSchema>;
export const dealPriorities = ["urgente", "medio", "normal"] as const;
export const dealPrioritySchema = z.enum(dealPriorities);
export type DealPriority = z.infer<typeof dealPrioritySchema>;
export const setDealPriorityRequestSchema = z.object({ priority: dealPrioritySchema.nullable() }).strict();
export type SetDealPriorityRequest = z.infer<typeof setDealPriorityRequestSchema>;

const vazioViraNulo = (valor: unknown) => (typeof valor === "string" && valor.trim() === "" ? null : valor);

const dataDoCalendario = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use o formato AAAA-MM-DD")
  .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()) && new Date(`${v}T12:00:00Z`).toISOString().startsWith(v), "data inválida");
const dataOpcional = z.preprocess(vazioViraNulo, dataDoCalendario.nullable()).optional();
const valorOpcional = z.preprocess(vazioViraNulo, decimalString.nullable()).optional();
const siteOpcional = z.preprocess(vazioViraNulo, z.string().trim().max(2048).url("URL inválida")
  .refine((valor) => /^https?:\/\//i.test(valor), "use uma URL http ou https").nullable()).optional();

// --------------------------------------------------------------------- lead

/** Campos próprios do lead (PF ou PJ), sem vínculo com cadastro de cliente. */
const camposDoLead = {
  personType: clientPersonTypeSchema,
  name: z.string().trim().min(1, "informe o nome").max(150),
  /** Empresa comercial do lead, independente da empresa interna do pipeline. */
  companyName: textoOpcional(200),
  landlinePhone: telefoneOpcional,
  website: siteOpcional,
  mainInterest: textoOpcional(150),
  jobTitle: textoOpcional(100),
  legalName: textoOpcional(200),
  document: documentoOpcional,
  phone: telefoneOpcional,
  email: emailOpcional,
  postalCode: cepOpcional,
  street: textoOpcional(200),
  addressComplement: textoOpcional(100),
  district: textoOpcional(100),
  city: textoOpcional(100),
  state: ufOpcional,
  origin: origemOpcional,
  notes: textoOpcional(2000),
};

export const leadProfileInputSchema = z.object(camposDoLead).strict();
export type LeadProfileInput = z.infer<typeof leadProfileInputSchema>;

/** Edição parcial: `undefined` mantém, `null` apaga. As regras cruzadas rodam na API depois de mesclar. */
export const updateLeadProfileRequestSchema = z
  .object({ ...camposDoLead, personType: clientPersonTypeSchema.optional(), name: camposDoLead.name.optional() })
  .strict();
export type UpdateLeadProfileRequest = z.infer<typeof updateLeadProfileRequestSchema>;

export const leadProfileSchema = z.object({
  personType: clientPersonTypeSchema,
  name: z.string(),
  companyName: z.string().nullable(),
  landlinePhone: z.string().nullable(),
  website: z.string().nullable(),
  mainInterest: z.string().nullable(),
  jobTitle: z.string().nullable(),
  legalName: z.string().nullable(),
  document: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  postalCode: z.string().nullable(),
  street: z.string().nullable(),
  addressComplement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  origin: z.string().nullable(),
  notes: z.string().nullable(),
});
export type LeadProfile = z.infer<typeof leadProfileSchema>;

/** Contato do próprio lead: mesmo formato do contato de cliente (PLU-271). */
export const leadContactInputSchema = clientContactInputSchema;
export type LeadContactInput = ClientContactInput;
export const leadContactSchema = clientContactSchema;
export type LeadContact = z.infer<typeof leadContactSchema>;

// -------------------------------------------------------------- negócio

export const createDealRequestSchema = z
  .object({
    solarProject: dealSolarProjectSchema.optional(),
    customFields: customFieldValuesSchema.optional(),
    pipelineId: uuid,
    stageId: uuid,
    title: z.string().trim().min(1, "informe o título").max(120),
    priority: dealPrioritySchema.nullable().optional(),
    value: valorOpcional,
    expectedCloseDate: dataOpcional,
    ownerId: uuid,
    tagIds: z.array(uuid).max(20).default([]),
    /** Vincula a um cliente já cadastrado; sem isto, o negócio nasce só com o lead. */
    clientId: z.preprocess(vazioViraNulo, uuid.nullable()).optional(),
    lead: leadProfileInputSchema,
    /** Contato opcional do próprio lead; se informado, nasce já selecionado. */
    contact: clientContactInputSchema.nullable().optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const problemas = problemasDoCadastro({ ...input.lead, temContatos: !!input.contact });
    for (const { campo, problema } of problemas) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lead", campo], message: problema });
  });
export type CreateDealRequest = z.infer<typeof createDealRequestSchema>;

/** Edita dados do lead e, opcionalmente, substitui o contato selecionado. `undefined` mantém cada campo. */
export const updateLeadRequestSchema = z
  .object({
    solarProject: dealSolarProjectSchema.optional(),
    customFields: customFieldValuesSchema.optional(),
    /** Clientes legados podem omitir; o modal sempre envia a versão lida. */
    version: z.number().int().positive().optional(),
    lead: updateLeadProfileRequestSchema.optional(),
    contact: clientContactInputSchema.nullable().optional(),
    title: z.string().trim().min(1, "informe o título").max(120).optional(),
    value: z.preprocess(vazioViraNulo, decimalString.refine((v) => Number(v) < 1_000_000_000_000, "valor excede o limite de 12 dígitos inteiros").nullable()).optional(),
    expectedCloseDate: dataOpcional,
    ownerId: uuid.optional(),
    tagIds: z.array(uuid).max(20).transform((ids) => [...new Set(ids)]).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.version === undefined && [input.title, input.value, input.expectedCloseDate, input.ownerId, input.tagIds, input.customFields, input.solarProject].some((v) => v !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["version"], message: "recarregue o negócio e informe a versão antes de editar dados comerciais" });
    }
  });
export type UpdateLeadRequest = z.infer<typeof updateLeadRequestSchema>;

export const dealTransitionOriginSchema = z.enum(["quadro", "ficha", "api"]);
export type DealTransitionOrigin = z.infer<typeof dealTransitionOriginSchema>;
const transitionContext = { version: z.number().int().positive().optional(), origin: dealTransitionOriginSchema.optional() };
/**
 * Motivo de uma volta de etapa. Mover para uma etapa anterior exige o motivo (a API recusa sem ele);
 * nas demais movimentações é opcional. Fica no histórico do negócio.
 */
const motivoDoRetorno = z.preprocess(vazioViraNulo, z.string().trim().max(2000).nullable()).optional();
export const moveDealStageRequestSchema = z.object({ stageId: uuid, beforeDealId: uuid.nullable().optional(), note: motivoDoRetorno, ...transitionContext }).strict();
export type MoveDealStageRequest = z.infer<typeof moveDealStageRequestSchema>;

/** Ganhar sempre pode converter o lead em cliente na mesma transação. */
export const winDealRequestSchema = z.object({ convertToClient: z.boolean().default(false), ...transitionContext }).strict();
export type WinDealRequest = z.infer<typeof winDealRequestSchema>;

/** Arquivar e restaurar não pedem nada além da versão lida (opcional) e de onde veio o pedido. */
export const archiveDealRequestSchema = z.object({ ...transitionContext }).strict();
export type ArchiveDealRequest = z.infer<typeof archiveDealRequestSchema>;
export const restoreDealRequestSchema = archiveDealRequestSchema;
export type RestoreDealRequest = ArchiveDealRequest;
/**
 * Reabrir devolve um negócio ganho ou perdido ao quadro. Sem `stageId` volta à etapa em que foi
 * encerrado (a última etapa aberta) e sem `ownerId` mantém o responsável. `note` é o motivo, opcional.
 * A perda é desfeita: motivo, nota e data de revisita saem do negócio (ficam só no histórico).
 */
export const reopenDealRequestSchema = z
  .object({ stageId: uuid.optional(), ownerId: uuid.optional(), note: z.preprocess(vazioViraNulo, z.string().trim().max(500).nullable()).optional(), ...transitionContext })
  .strict();
export type ReopenDealRequest = z.infer<typeof reopenDealRequestSchema>;

/** Duplicar copia os dados do negócio (sem atividades, documentos nem histórico). Corpo vazio. */
export const duplicateDealRequestSchema = z.object({}).strict();
export type DuplicateDealRequest = z.infer<typeof duplicateDealRequestSchema>;

/** Perder exige o motivo; a data de revisita é exigida pela API quando o motivo pede. */
export const loseDealRequestSchema = z
  .object({
    lossReasonId: uuid,
    ...transitionContext,
    revisitOn: dataOpcional,
    note: z.preprocess(vazioViraNulo, z.string().trim().max(500).nullable()).optional(),
  })
  .strict();
export type LoseDealRequest = z.infer<typeof loseDealRequestSchema>;

/** Mover para outro pipeline. O responsável só é pedido se o atual não estiver na equipe do destino. */
export const transferDealRequestSchema = z
  .object({ pipelineId: uuid, stageId: uuid, ownerId: uuid.optional(), convertToClient: z.boolean().default(false), version: transitionContext.version })
  .strict();
export type TransferDealRequest = z.infer<typeof transferDealRequestSchema>;

export const bulkDealsActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("owner"), ownerId: uuid }).strict(),
  z.object({ type: z.literal("tag"), tagId: uuid }).strict(),
  /** Tira a etiqueta dos negócios que a têm; quem não a tem fica como está. */
  z.object({ type: z.literal("untag"), tagId: uuid }).strict(),
  z.object({ type: z.literal("stage"), stageId: uuid, note: motivoDoRetorno }).strict(),
  z.object({ type: z.literal("priority"), priority: dealPrioritySchema.nullable() }).strict(),
]);
export type BulkDealsAction = z.infer<typeof bulkDealsActionSchema>;

const dealVersions = z.record(uuid, z.number().int().positive())
  .refine((values) => new Set(Object.keys(values).map((id) => id.toLowerCase())).size === Object.keys(values).length, "identificador repetido no mapa de versões")
  .transform((values) => Object.fromEntries(Object.entries(values).map(([id, version]) => [id.toLowerCase(), version])));
export const bulkDealsRequestSchema = z.object({ dealIds: z.array(uuid).min(1).max(200), action: bulkDealsActionSchema, versions: dealVersions.optional() }).strict().superRefine((input, ctx) => {
  if (input.versions === undefined) return;
  const ids = new Set(input.dealIds.map((id) => id.toLowerCase()));
  const versions = Object.keys(input.versions).map((id) => id.toLowerCase());
  if (versions.length !== ids.size || versions.some((id) => !ids.has(id))) ctx.addIssue({ code: "custom", path: ["versions"], message: "informe a versão de todos e somente os negócios selecionados" });
});
export type BulkDealsRequest = z.infer<typeof bulkDealsRequestSchema>;

/** Arquivados saem do quadro e das listas: `exclude` (padrão, também sem o parâmetro) os esconde, `only` lista só eles, `include` mistura. */
export const dealArchivedFilters = ["exclude", "only", "include"] as const;
export const listDealsQuerySchema = z
  .object({ pipelineId: uuid, status: z.enum(["open", "won", "lost", "all"]).default("open"), archived: z.enum(dealArchivedFilters).optional() })
  .strict();
export type ListDealsQuery = z.infer<typeof listDealsQuerySchema>;

export const dealSchema = z.object({
  /** A produção sempre envia a versão persistida; opcional apenas para consumidores legados. */
  version: z.number().int().positive().optional(),
  customFields: customFieldValuesSchema.optional(),
  id: uuid,
  number: z.number().int().positive(),
  pipelineId: uuid,
  companyId: companyKeySchema,
  stageId: uuid,
  status: dealStatusSchema,
  priority: dealPrioritySchema.nullable(),
  title: z.string(),
  value: decimalString.nullable(),
  expectedCloseDate: z.string().nullable(),
  lead: leadProfileSchema,
  contact: leadContactSchema.nullable(),
  /** Só existe depois de uma conversão (manual, ao ganhar ou ao mudar de etapa/pipeline). */
  client: z.object({ id: uuid, name: z.string() }).nullable(),
  /** Estado do lead; não concede leitura do cadastro de cliente vinculado. */
  converted: z.boolean().optional(),
  owner: z.object({ id: uuid, name: z.string() }),
  tags: z.array(z.object({ id: uuid, name: z.string(), color: z.string() })),
  /** Quando entrou na etapa atual: base dos "dias na etapa" e do alerta de parado. */
  stageEnteredAt: isoDate,
  closedAt: isoDate.nullable(),
  /** Quando foi arquivado; nulo se está no quadro. Arquivado não aceita mudanças até ser restaurado. */
  archivedAt: isoDate.nullable().optional(),
  lossReason: z.string().nullable(),
  revisitOn: z.string().nullable(),
  createdAt: isoDate,
});
export type Deal = z.infer<typeof dealSchema>;

/** Detalhe relido do servidor; a versão também cobre perfil e contato próprios. */
export const dealDetailSchema = dealSchema.extend({ version: z.number().int().positive(), lossNote: z.string().nullable(), solarProject: dealSolarProjectSchema.nullable().optional() });
export type DealDetail = z.infer<typeof dealDetailSchema>;
export const dealDetailsSchema = dealDetailSchema;
export type DealDetails = DealDetail;

const historyReferenceSchema = z.object({ id: uuid, name: z.string() });
export const dealHistoryValueSchema = z.union([
  z.string(), z.boolean(), z.null(), historyReferenceSchema, z.array(historyReferenceSchema),
]);
export type DealHistoryValue = z.infer<typeof dealHistoryValueSchema>;
export const dealHistoryEntrySchema = z.object({
  id: uuid,
  kind: z.enum(["created", "stage_changed", "priority_changed", "document_added", "document_archived", "client_converted", "won", "lost", "transferred", "field_changed", "archived", "restored", "reopened"]),
  occurredAt: isoDate,
  actor: historyReferenceSchema.nullable(),
  field: z.string().nullable(),
  before: dealHistoryValueSchema,
  after: dealHistoryValueSchema,
  fromStageName: z.string().nullable(),
  toStageName: z.string().nullable(),
  fromPipelineName: z.string().nullable(),
  toPipelineName: z.string().nullable(),
  fromPriority: dealPrioritySchema.nullable(),
  toPriority: dealPrioritySchema.nullable(),
});
export type DealHistoryEntry = z.infer<typeof dealHistoryEntrySchema>;
export const listDealHistoryQuerySchema = z.object({
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
}).strict();
export type ListDealHistoryQuery = z.infer<typeof listDealHistoryQuerySchema>;
export const listDealHistoryResponseSchema = z.object({ entries: z.array(dealHistoryEntrySchema), nextCursor: uuid.nullable() });
export type ListDealHistoryResponse = z.infer<typeof listDealHistoryResponseSchema>;

/**
 * Negócio de um cliente (aba Projetos/Propostas da ficha): só o que identifica o negócio e o funil,
 * sem valor, perfil do lead nem contato. `solar` diz se o funil é do processo Solar, o único que guarda projetos solares.
 */
export const clientDealSchema = z.object({
  id: uuid,
  number: z.number().int().positive(),
  title: z.string(),
  status: dealStatusSchema,
  pipelineId: uuid,
  pipelineName: z.string(),
  stageId: uuid,
  stageName: z.string(),
  solar: z.boolean(),
  createdAt: isoDate,
  /** O lead está arquivado: a ficha mostra o histórico dele, mas não grava nele. */
  archived: z.boolean(),
});
export type ClientDeal = z.infer<typeof clientDealSchema>;
/**
 * Tudo que as abas Projetos e Propostas da ficha do cliente mostram, numa resposta só. `failures` conta os negócios cujos
 * projetos ou propostas não puderam ser lidos (sem acesso a Pipelines, são todos).
 */
export const clientDealsResponseSchema = z.object({
  deals: z.array(clientDealSchema),
  projects: z.array(z.object({ dealId: uuid, project: leadSolarProjectSchema })),
  proposals: z.array(leadProposalSchema),
  failures: z.number().int().nonnegative(),
});
export type ClientDealsResponse = z.infer<typeof clientDealsResponseSchema>;

/**
 * Possível duplicidade ao criar lead: negócios (fora do arquivo) cujo lead ou contatos têm o mesmo
 * e-mail, telefone ou CPF/CNPJ. Só avisa, nunca bloqueia. Os valores chegam como o usuário digitou:
 * a API tira máscara e maiúsculas, e ignora o que estiver incompleto. `excludeDealId` tira o próprio
 * negócio quando a consulta vem da edição.
 */
export const duplicateLeadQuerySchema = z
  .object({
    email: z.string().trim().max(254).optional(),
    phone: z.string().trim().max(40).optional(),
    document: z.string().trim().max(30).optional(),
    excludeDealId: uuid.optional(),
  })
  .strict();
export type DuplicateLeadQuery = z.infer<typeof duplicateLeadQuerySchema>;

export const duplicateLeadMatchSchema = z.object({
  id: uuid,
  number: z.number().int().positive(),
  title: z.string(),
  leadName: z.string(),
  status: dealStatusSchema,
  pipeline: z.object({ id: uuid, name: z.string() }),
  stage: z.object({ id: uuid, name: z.string(), color: z.string() }),
  owner: z.object({ id: uuid, name: z.string() }),
  /** Base do "Atualizado hoje" do aviso. */
  updatedAt: isoDate,
  matchedOn: z.array(z.enum(["email", "phone", "document"])).min(1),
});
export type DuplicateLeadMatch = z.infer<typeof duplicateLeadMatchSchema>;
export const duplicateLeadResponseSchema = z.object({ matches: z.array(duplicateLeadMatchSchema) });
export type DuplicateLeadResponse = z.infer<typeof duplicateLeadResponseSchema>;

/**
 * Catálogo de segmentos do lead. A equipe cadastra (não há lista padrão) e o lead grava o NOME escolhido em
 * `mainInterest`, como texto: segmento que sair do catálogo continua no lead. `canConfigure` diz se quem
 * pediu pode cadastrar (gestão do CRM).
 */
export const leadSegmentSchema = z.object({ id: uuid, name: z.string() });
export type LeadSegment = z.infer<typeof leadSegmentSchema>;
export const listLeadSegmentsResponseSchema = z.object({ segments: z.array(leadSegmentSchema), canConfigure: z.boolean() });
export type ListLeadSegmentsResponse = z.infer<typeof listLeadSegmentsResponseSchema>;
export const createLeadSegmentRequestSchema = z.object({ name: z.string().trim().min(1, "informe o nome do segmento").max(150) }).strict();
export type CreateLeadSegmentRequest = z.infer<typeof createLeadSegmentRequestSchema>;

export const listDealsResponseSchema = z.object({ deals: z.array(dealSchema) });
export type ListDealsResponse = z.infer<typeof listDealsResponseSchema>;

/** O que a conversão oferece pra API decidir entre ambíguos, quando o lead não tem documento. */
export const convertLeadRequestSchema = z
  .object({
    ...transitionContext,
    resolution: z
      .discriminatedUnion("type", [
        z.object({ type: z.literal("link"), clientId: uuid }).strict(),
        z.object({ type: z.literal("create") }).strict(),
      ])
      .optional(),
  })
  .strict();
export type ConvertLeadRequest = z.infer<typeof convertLeadRequestSchema>;

export const convertLeadResponseSchema = z.object({
  lead: dealSchema,
  client: z.object({ id: uuid, name: z.string() }).nullable(),
  /** `false` ao vincular cadastro existente; nulo quando Clientes não está autorizado. */
  created: z.boolean().nullable(),
});
export type ConvertLeadResponse = z.infer<typeof convertLeadResponseSchema>;

/** O que o formulário do negócio oferece quando o lead já foi vinculado a um cliente: os contatos dele. */
export const dealClientOptionsResponseSchema = z.object({
  contacts: z.array(z.object({ id: uuid, name: z.string(), isPrimary: z.boolean() })),
});
export type DealClientOptionsResponse = z.infer<typeof dealClientOptionsResponseSchema>;
