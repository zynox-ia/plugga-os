import { z } from "zod";

export const emailProviderSchema = z.enum(["noop", "brevo", "resend"]);

/**
 * Not backed by the `integrations` table: email delivery isn't gated by the
 * mock -> read_only -> bridge -> write cutover state machine (ADR-0005) the
 * way Bitrix/etc. are. This just reports which adapter is selected via
 * EMAIL_PROVIDER and whether it can currently deliver — never an address,
 * key, or other secret.
 */
export const emailStatusSchema = z
  .object({
    provider: emailProviderSchema,
    configured: z.boolean(),
  })
  .strict();

export type EmailProvider = z.infer<typeof emailProviderSchema>;
export type EmailStatus = z.infer<typeof emailStatusSchema>;

/** O que a tela manda para conectar um provedor de e-mail. A chave nunca sai da API. */
function entradaDoProvedor(nome: "Brevo" | "Resend") {
  return z
    .object({
      chave: z.string({ error: `informe a chave da API do ${nome}` }).trim().min(8, `informe a chave da API do ${nome}`),
      remetenteNome: z.string({ error: "informe o nome do remetente" }).trim().min(1, "informe o nome do remetente").max(80),
      remetenteEmail: z.string({ error: "informe o e-mail do remetente" }).trim().email("informe um e-mail válido").max(254),
    })
    .strict();
}

/** Brevo conectado pela tela (cofre da plataforma). */
export const entradaDoBrevoSchema = entradaDoProvedor("Brevo");
export type EntradaDoBrevo = z.infer<typeof entradaDoBrevoSchema>;

/** Resend conectado pela tela (cofre da plataforma). */
export const entradaDoResendSchema = entradaDoProvedor("Resend");
export type EntradaDoResend = z.infer<typeof entradaDoResendSchema>;

export const entradaDeTesteDeEmailSchema = z
  .object({ destinatario: z.string({ error: "informe o e-mail de destino" }).trim().email("informe um e-mail válido").max(254) })
  .strict();
export type EntradaDeTesteDeEmail = z.infer<typeof entradaDeTesteDeEmailSchema>;
export const entradaDeTesteDoBrevoSchema = entradaDeTesteDeEmailSchema;
export type EntradaDeTesteDoBrevo = EntradaDeTesteDeEmail;

export type EstadoDoProvedorDeEmail = {
  /** Se o sistema consegue enviar por este provedor agora, venha do cofre ou do ambiente. */
  conectado: boolean;
  /** O cofre tem precedência sobre o ambiente. `cofre_ilegivel`: chave-mestra mudou sem regravar. */
  origem: "cofre" | "cofre_ilegivel" | "ambiente" | "nenhuma";
  /** Só os quatro últimos caracteres da chave. */
  mascara: string | null;
  remetente: { nome: string; email: string } | null;
  atualizadoEm: string | null;
  atualizadoPor: string | null;
};

/** Resposta de `GET /email/brevo` e `GET /email/resend`: o estado mais a prontidão do cofre. */
export type EstadoDoProvedorDeEmailComCofre = EstadoDoProvedorDeEmail & { cofreConfigurado: boolean };

export type EstadoDoBrevo = EstadoDoProvedorDeEmail;
export type EstadoDoBrevoComCofre = EstadoDoProvedorDeEmailComCofre;
