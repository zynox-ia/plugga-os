import { z } from "zod";

import { acessoSchema, departamentoSchema, telaSchema, type Acesso, type NivelDeDepartamento } from "./acesso.js";
import { emailSchema, userStatusSchema } from "./auth.js";

/**
 * Equipe e acessos no modelo de 4 papéis (`acesso.ts`).
 *
 * Quem dá cada papel segue a escada:
 * - desenvolvedor dá qualquer papel e vê todo mundo;
 * - admin dá admin, gerente e membro, e não vê nem edita desenvolvedores;
 * - gerente dá só membro, e só nos departamentos que gere;
 * - membro não gere equipe.
 */

/** Os papéis como a tela os mostra: dois de plataforma, três por departamento. */
export const papeisDaEquipe = ["desenvolvedor", "admin", "gerente", "membro", "leitura"] as const;

export const papelDaEquipeSchema = z.enum(papeisDaEquipe);

export type PapelDaEquipe = (typeof papeisDaEquipe)[number];

/** O degrau mais alto do acesso: plataforma, senão o maior nível entre os departamentos. */
export function papelDoAcesso(acesso: Acesso): PapelDaEquipe {
  if (acesso.plataforma !== null) return acesso.plataforma;
  const tem = (nivel: NivelDeDepartamento) => acesso.departamentos.some((entrada) => entrada.nivel === nivel);
  if (tem("gerente")) return "gerente";
  return acesso.departamentos.length > 0 && !tem("membro") ? "leitura" : "membro";
}

/**
 * Acesso que está sendo **concedido**: sem papel de plataforma e sem
 * departamento a pessoa entraria e não alcançaria nada.
 */
export const acessoConcedidoSchema = acessoSchema.superRefine((value, ctx) => {
  if (value.plataforma === null && value.departamentos.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["departamentos"],
      message: "access must include a platform role or at least one department",
    });
  }
});

export const membroDaEquipeSchema = z
  .object({
    id: z.guid(),
    email: z.string().email(),
    name: z.string(),
    status: userStatusSchema,
    tipo: z.enum(["pessoa", "agente_ia"]).optional(),
    acesso: acessoSchema,
    createdAt: z.string().datetime(),
    /** Quando a foto mudou (versão do endereço); nulo sem foto. */
    fotoEm: z.string().datetime().nullable(),
    /** Última vez que a pessoa usou o sistema, mesmo que a sessão já tenha acabado. */
    ultimoAcessoEm: z.string().datetime().nullable(),
    /** Navegador e sistema do último acesso, já em texto ("Chrome · Windows"). */
    dispositivo: z.string().nullable(),
    duasEtapas: z.boolean(),
    /** Convite pendente: quando saiu e até quando o link vale. */
    convite: z.object({ enviadoEm: z.string().datetime(), expiraEm: z.string().datetime() }).strict().nullable(),
    /** Conta inativa: desde quando e por quem. */
    inativo: z.object({ desde: z.string().datetime(), por: z.string().nullable() }).strict().nullable(),
    /** Se quem pediu a lista pode editar o acesso desta pessoa (a API decide). */
    podeEditar: z.boolean(),
    /** Desativar é de admin e desenvolvedor, nunca de gerente, nunca de si mesmo. */
    podeDesativar: z.boolean(),
    podeRemover: z.boolean().optional(),
    podeReativar: z.boolean(),
    podeCancelarConvite: z.boolean(),
    /** Reenviar convite: quem pode editar, enquanto o convite estiver pendente. */
    podeReenviarConvite: z.boolean(),
  })
  .strict();

/**
 * O alcance de quem pede, para o formulário desenhar só o que a API aceita:
 * que papéis pode dar e em quais departamentos.
 */
export const escopoDaEquipeSchema = z
  .object({
    telasConcediveis: z.array(telaSchema).optional(),
    /** O papel de quem pede, no degrau mais alto que tem. */
    papel: papelDaEquipeSchema,
    podeConvidar: z.boolean(),
    papeisConcediveis: z.array(papelDaEquipeSchema),
    departamentos: z.array(departamentoSchema),
  })
  .strict();

export const listaDaEquipeSchema = z
  .object({
    membros: z.array(membroDaEquipeSchema),
    escopo: escopoDaEquipeSchema,
  })
  .strict();

export const consultaDaEquipeSchema = z
  .object({
    departamento: departamentoSchema.optional(),
    status: userStatusSchema.optional(),
  })
  .strict();

export const conviteDaEquipeSchema = z
  .object({
    email: emailSchema,
    name: z.string().trim().min(1).max(150),
    acesso: acessoConcedidoSchema,
  })
  .strict();

export const edicaoDeAcessoSchema = z
  .object({
    acesso: acessoConcedidoSchema,
  })
  .strict();

/** Edição da pessoa pela gestão. O e-mail é a identidade e não muda por aqui. */
export const edicaoDeMembroSchema = z
  .object({ name: z.string().trim().min(1).max(150), acesso: acessoConcedidoSchema.optional() })
  .strict();

/** Reativar com o acesso que a pessoa tinha, ou com outro. */
export const reativacaoDeMembroSchema = z.object({ acesso: acessoConcedidoSchema.optional() }).strict();

export type EdicaoDeMembro = z.infer<typeof edicaoDeMembroSchema>;
export type ReativacaoDeMembro = z.infer<typeof reativacaoDeMembroSchema>;
export type MembroDaEquipe = z.infer<typeof membroDaEquipeSchema>;
export type EscopoDaEquipe = z.infer<typeof escopoDaEquipeSchema>;
export type ListaDaEquipe = z.infer<typeof listaDaEquipeSchema>;
export type ConsultaDaEquipe = z.infer<typeof consultaDaEquipeSchema>;
export type ConviteDaEquipe = z.infer<typeof conviteDaEquipeSchema>;
export type EdicaoDeAcesso = z.infer<typeof edicaoDeAcessoSchema>;
