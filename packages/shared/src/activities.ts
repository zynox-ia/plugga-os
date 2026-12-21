import { z } from "zod";
import { isoDate, uuid } from "./primitivas.js";

export const activityTypeSchema = z.enum(["task", "call", "meeting", "visit", "email", "whatsapp", "internal_task"]);
export type ActivityType = z.infer<typeof activityTypeSchema>;
export const activityStatusSchema = z.enum(["todo", "doing", "done", "cancelled"]);
export type ActivityStatus = z.infer<typeof activityStatusSchema>;
export const activityPrioritySchema = z.enum(["normal", "medio", "urgente"]);
export const activityTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("deal"), dealId: uuid }).strict(),
  z.object({ kind: z.literal("client"), clientId: uuid }).strict(),
]);
export type ActivityTarget = z.infer<typeof activityTargetSchema>;
export const activityActorSchema = z.object({ type: z.enum(["user", "agent", "system"]), id: uuid.nullable() });
export type ActivityActor = z.infer<typeof activityActorSchema>;

const title = z.string().trim().min(1, "informe o título").max(120);
const notes = z.string().trim().max(2000);
const location = z.string().trim().max(200);
const instant = z.string().datetime({ offset: true }).transform((value) => new Date(value).toISOString());
/** Prazo opcional: sem `dueAt` a atividade não tem prazo e nunca fica atrasada. */
const schedule = { ownerId: uuid, startsAt: instant, dueAt: instant.nullish().transform((value) => value ?? null) };
const content = { type: activityTypeSchema, title, notes: notes.default(""), priority: activityPrioritySchema.default("normal") };
const ordered = (value: { startsAt: string; dueAt?: string | null }) => !value.dueAt || value.dueAt >= value.startsAt;
const orderError = { message: "o fim não pode ser anterior ao início", path: ["dueAt"] };

export const createActivityRequestSchema = z.object({ requestId: uuid, target: activityTargetSchema, ...content, location: location.optional(), ...schedule }).strict().refine(ordered, orderError);
export type CreateActivityRequest = z.infer<typeof createActivityRequestSchema>;
export const updateActivityRequestSchema = z.object({
  version: z.number().int().positive(), title: title.optional(), notes: notes.optional(), location: location.nullable().optional(), priority: activityPrioritySchema.optional(),
  ownerId: uuid.optional(), startsAt: instant.optional(), dueAt: instant.nullable().optional(), status: z.enum(["todo", "doing"]).optional(),
}).strict().refine((value) => Object.entries(value).some(([key, entry]) => key !== "version" && entry !== undefined), "informe uma alteração")
  .refine((value) => !value.startsAt || !value.dueAt || ordered({ startsAt: value.startsAt, dueAt: value.dueAt }), orderError);
export type UpdateActivityRequest = z.infer<typeof updateActivityRequestSchema>;
export const activityOutcomeSchema = z.object({
  /** Opcional (10G): em branco vira "", e a atividade concluída fica sem relato. */
  summary: z.string().trim().max(2000).default(""),
  documentIds: z.array(uuid).max(50).default([]).refine((ids) => new Set(ids).size === ids.length, "documento repetido"),
}).strict();
/** Cancelar encerra a rodada vigente sem resultado; o motivo é opcional (10H) e, quando vem, fica no histórico. */
export const cancelActivityRequestSchema = z.object({
  version: z.number().int().positive(), roundId: uuid,
  reason: z.string().trim().max(500)
    .refine((value) => value.length === 0 || value.length >= 3, "o motivo do cancelamento tem ao menos 3 caracteres")
    .transform((value) => value || undefined)
    .optional(),
}).strict();
export type CancelActivityRequest = z.infer<typeof cancelActivityRequestSchema>;
export const completeActivityRequestSchema = z.object({
  version: z.number().int().positive(), roundId: uuid, outcome: activityOutcomeSchema,
  nextAction: z.object({ ...content, location: location.optional(), ...schedule }).strict().refine(ordered, orderError).optional(),
}).strict();
export type CompleteActivityRequest = z.infer<typeof completeActivityRequestSchema>;

export const activityRoundSchema = z.object({
  id: uuid, number: z.number().int().positive(), status: activityStatusSchema, ownerId: uuid,
  startsAt: isoDate, dueAt: isoDate.nullable(), openedAt: isoDate, openedBy: activityActorSchema,
  endedAt: isoDate.nullable(), endReason: z.enum(["completed", "revised", "cancelled"]).nullable(), cancelReason: z.string().nullable().default(null),
  completedAt: isoDate.nullable(), completedBy: activityActorSchema.nullable(), outcome: activityOutcomeSchema.nullable(), nextActivityId: uuid.nullable(),
});
export type ActivityRound = z.infer<typeof activityRoundSchema>;
export const activitySchema = z.object({
  id: uuid, version: z.number().int().positive(), target: activityTargetSchema, ...content, location: z.string().nullable().default(null),
  origin: z.enum(["manual", "process", "revisit"]), ruleKey: z.string().nullable(),
  createdAt: isoDate, createdBy: activityActorSchema, currentRound: activityRoundSchema,
});
export type Activity = z.infer<typeof activitySchema>;
export const activityHistoryEntrySchema = z.object({
  id: uuid, kind: z.enum(["created", "updated", "completed", "reopened", "cancelled"]), occurredAt: isoDate, actor: activityActorSchema, snapshot: activitySchema,
});
export type ActivityHistoryEntry = z.infer<typeof activityHistoryEntrySchema>;
export const listActivityHistoryQuerySchema = z.object({ cursor: uuid.optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).strict();
export type ListActivityHistoryQuery = z.infer<typeof listActivityHistoryQuerySchema>;
export const listActivitiesQuerySchema = z.object({
  scope: z.enum(["mine", "team", "target"]).default("mine"), dealId: uuid.optional(), clientId: uuid.optional(),
  bucket: z.enum(["all", "overdue", "today", "next7", "completed", "cancelled"]).default("all"),
  cursor: uuid.optional(), limit: z.coerce.number().int().min(1).max(100).default(30),
}).strict().refine((value) => !(value.dealId && value.clientId), "escolha um único alvo")
  .refine((value) => value.scope !== "target" || !!(value.dealId || value.clientId), "informe o alvo da consulta");
export type ListActivitiesQuery = z.infer<typeof listActivitiesQuerySchema>;
export const listActivitiesResponseSchema = z.object({ activities: z.array(activitySchema), nextCursor: uuid.nullable() });
export type ListActivitiesResponse = z.infer<typeof listActivitiesResponseSchema>;
/** Negócios abertos sem atividade há mais de `days` dias (padrão 7): sem atividade por vir e o último movimento mais antigo que o limite. */
export const listStalledDealsQuerySchema = z.object({
  scope: z.enum(["mine", "team"]).default("mine"), days: z.coerce.number().int().min(1).max(365).default(7), limit: z.coerce.number().int().min(1).max(200).default(100),
}).strict();
export type ListStalledDealsQuery = z.infer<typeof listStalledDealsQuerySchema>;
export const stalledDealSchema = z.object({
  dealId: uuid, title: z.string(), stageName: z.string(), pipelineId: uuid, pipelineName: z.string(),
  ownerId: uuid, ownerName: z.string().nullable(), lastActivityAt: isoDate, daysIdle: z.number().int().nonnegative(),
});
export type StalledDeal = z.infer<typeof stalledDealSchema>;
export const listStalledDealsResponseSchema = z.object({ deals: z.array(stalledDealSchema) });
export type ListStalledDealsResponse = z.infer<typeof listStalledDealsResponseSchema>;
/**
 * "Criar atividades" (10I): uma atividade por negócio, tudo ou nada. Sem `ownerId`, cada uma fica com o
 * responsável do próprio negócio. Repetir o mesmo `requestId` devolve as já criadas.
 */
export const createActivitiesBatchRequestSchema = z.object({
  requestId: uuid,
  dealIds: z.array(uuid).min(1, "escolha ao menos um negócio").max(200).refine((ids) => new Set(ids).size === ids.length, "negócio repetido"),
  type: activityTypeSchema.default("task"), title: title.default("Próximo passo"), notes: notes.default(""), priority: activityPrioritySchema.default("normal"),
  ownerId: uuid.optional(), startsAt: instant, dueAt: schedule.dueAt,
}).strict().refine(ordered, orderError);
export type CreateActivitiesBatchRequest = z.infer<typeof createActivitiesBatchRequestSchema>;
export const createActivitiesBatchResponseSchema = z.object({ activities: z.array(activitySchema) });
export type CreateActivitiesBatchResponse = z.infer<typeof createActivitiesBatchResponseSchema>;
export const completeActivityResponseSchema = z.object({ activity: activitySchema, nextActivity: activitySchema.nullable() });
export type CompleteActivityResponse = z.infer<typeof completeActivityResponseSchema>;
export const activityHistoryResponseSchema = z.object({ entries: z.array(activityHistoryEntrySchema), nextCursor: uuid.nullable() });
export type ActivityHistoryResponse = z.infer<typeof activityHistoryResponseSchema>;
