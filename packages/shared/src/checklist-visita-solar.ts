import { z } from "zod";

/** Constatações da visita, registradas pela Engenharia antes do resultado. */
export const checklistVisitaSolarSchema = z.object({
  estrutura: z.string().trim().min(1).max(500),
  area: z.string().trim().min(1).max(500),
  padraoEntrada: z.string().trim().min(1).max(500),
  sombreamento: z.string().trim().min(1).max(500),
}).strict();
export type ChecklistVisitaSolar = z.infer<typeof checklistVisitaSolarSchema>;
export const tipoAssinaturaVisitaSolarSchema = z.enum(["tecnico", "representante"]);
export type TipoAssinaturaVisitaSolar = z.infer<typeof tipoAssinaturaVisitaSolarSchema>;

export const concluirVisitaSolarSchema = z.discriminatedUnion("resultado", [
  z.object({ resultado: z.literal("escopo_confirmado") }).strict(),
  z.object({ resultado: z.literal("escopo_alterado"), alteracao: z.string().trim().min(1).max(200), justificativa: z.string().trim().min(1).max(2000) }).strict(),
]);
export type ConcluirVisitaSolar = z.infer<typeof concluirVisitaSolarSchema>;
