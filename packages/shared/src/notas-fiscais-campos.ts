import { z } from "zod";

/**
 * Os campos de uma nota fiscal que o Financeiro (a ação "registrar NF" da cobrança) e as notas compartilham. Fica num módulo
 * sem dependência de um nem de outro, para os dois o importarem sem ciclo.
 */

export const modelosDeNota = ["nfe", "nfse", "outra"] as const;
export const modeloDaNotaSchema = z.enum(modelosDeNota);
export type ModeloDaNota = z.infer<typeof modeloDaNotaSchema>;

/** "000.001.287" vira "1287": o número só tem algarismos, sem zeros à esquerda. */
export const normalizarNumeroDaNota = (texto: string): string => texto.replace(/\D/g, "").replace(/^0+/, "");

export const numeroDaNotaSchema = z
  .string()
  .trim()
  .min(1, "Informe o número da nota.")
  .refine((v) => !/[^\d.\s]/.test(v), "Use só algarismos no número, como 1287.")
  .transform(normalizarNumeroDaNota)
  .refine((v) => v !== "", "O número da nota começa em 1.")
  .refine((v) => v.length <= 9, "O número da nota tem até 9 algarismos.");

/** De 1 a 5 letras ou algarismos, em maiúsculas; a série numérica sai sem zeros à esquerda ("001" é "1", "0" fica "0"). */
export const serieDaNotaSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{1,5}$/, "A série tem de 1 a 5 letras ou algarismos.")
  .transform((v) => (/^\d+$/.test(v) ? v.replace(/^0+(?=\d)/, "") : v.toUpperCase()));

/** A chave de acesso da NF-e e da NFC-e: 44 algarismos (espaços e pontos são ignorados). */
export const chaveDeAcessoSchema = z
  .string()
  .trim()
  .refine((v) => !/[^\d.\s]/.test(v), "A chave de acesso tem só algarismos.")
  .transform((v) => v.replace(/\D/g, ""))
  .refine((v) => v.length === 44, "A chave de acesso tem 44 algarismos.");

