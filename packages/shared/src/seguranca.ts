import { z } from "zod";

import { alcancaDepartamento, type Acesso } from "./acesso.js";

/**
 * Política de duas etapas da equipe (Configurações → Segurança): quem é obrigado a usar o
 * aplicativo autenticador. Começa opcional para todos.
 */
export const politicaDeDuasEtapasSchema = z
  .object({
    /** Admin e desenvolvedor. */
    administradores: z.boolean(),
    /** Quem é do CRM, membro ou gerente. */
    comercial: z.boolean(),
  })
  .strict();

export type PoliticaDeDuasEtapas = z.infer<typeof politicaDeDuasEtapasSchema>;
export type GrupoDaPolitica = keyof PoliticaDeDuasEtapas;

/** Os grupos da política em que o acesso se encaixa. Admin conta só como administrador. */
export function gruposDaPolitica(acesso: Acesso): GrupoDaPolitica[] {
  if (acesso.plataforma !== null) return ["administradores"];
  return alcancaDepartamento(acesso, "crm") ? ["comercial"] : [];
}

export const segurancaDaContaSchema = z
  .object({
    /** Nulo quando a conta entra só pelo Google e não tem senha. */
    senhaAlteradaEm: z.iso.datetime().nullable(),
    politica: politicaDeDuasEtapasSchema,
    podeEditarPolitica: z.boolean(),
    /** A política obriga esta pessoa: ela não pode desativar as duas etapas. */
    exigida: z.boolean(),
  })
  .strict();

export type SegurancaDaConta = z.infer<typeof segurancaDaContaSchema>;

/** Ligar as duas etapas pede uma prova recente: login de até cinco minutos ou, passado isso, a senha. */
export const iniciarDuasEtapasSchema = z.object({ currentPassword: z.string().min(1).max(200).optional() }).strict();
export type IniciarDuasEtapas = z.infer<typeof iniciarDuasEtapasSchema>;

/** Desativar pede a senha de quem tem senha; quem entra só pelo Google confirma pelo código. */
export const desativarDuasEtapasSchema = z.object({ currentPassword: z.string().min(1).max(200).optional() }).strict();
export type DesativarDuasEtapas = z.infer<typeof desativarDuasEtapasSchema>;
