import { z } from "zod";
import { diaDoCalendario } from "./compras.js";
import { horarioDoDia } from "./engenharia.js";
import { uuid } from "./primitivas.js";

/** Solicitação de visita do CRM, vinculada a uma proposta e a um projeto do mesmo negócio. */
export const criarVisitaSolarSchema = z.object({
  requestId: uuid,
  version: z.number().int().positive(),
  proposalId: uuid,
  projectId: uuid,
  tecnicoId: uuid,
  data: diaDoCalendario,
  horario: horarioDoDia,
  local: z.string().trim().min(1).max(300),
  contato: z.string().trim().max(200).optional(),
}).strict();
export type CriarVisitaSolar = z.infer<typeof criarVisitaSolarSchema>;

export const visitaSolarCriadaSchema = z.object({ id: uuid, codigo: z.string(), dealId: uuid });
export type VisitaSolarCriada = z.infer<typeof visitaSolarCriadaSchema>;

export const tecnicosVisitaSolarSchema = z.object({ tecnicos: z.array(z.object({ id: uuid, nome: z.string() })) });

\n