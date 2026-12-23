import { z } from "zod";

import { vazioViraNulo } from "./clients.js";
import { somenteDigitos } from "./documento.js";

/**
 * Perfil da própria pessoa (Configurações → Perfil). O e-mail não entra: é o login e
 * não se troca aqui. A função é um texto livre e não muda acesso nenhum.
 */

/** Fusos que a pessoa pode escolher. Nulo é "o do navegador". */
export const fusosDoPerfil = ["America/Noronha", "America/Sao_Paulo", "America/Manaus", "America/Rio_Branco"] as const;
export const fusoDoPerfilSchema = z.enum(fusosDoPerfil);
export type FusoDoPerfil = (typeof fusosDoPerfil)[number];

/** A foto chega já recortada e reduzida pelo navegador. */
export const FOTO_DO_PERFIL_MAX_BYTES = 512 * 1024;
export const tiposDaFotoDoPerfil = ["image/jpeg", "image/png", "image/webp"] as const;
export type TipoDaFotoDoPerfil = (typeof tiposDaFotoDoPerfil)[number];

export const perfilSchema = z
  .object({
    name: z.string(),
    email: z.string().email(),
    /** Só dígitos, com DDD. */
    celular: z.string().nullable(),
    cargo: z.string().nullable(),
    fusoHorario: fusoDoPerfilSchema.nullable(),
    /** Quando a foto foi enviada; nulo sem foto. Serve de versão para o endereço da imagem. */
    fotoEm: z.iso.datetime().nullable(),
  })
  .strict();

export const edicaoDoPerfilSchema = z
  .object({
    name: z.string().trim().min(1, "Informe o seu nome.").max(150),
    celular: z.preprocess(
      vazioViraNulo,
      z.string().transform(somenteDigitos).refine((d) => d.length === 10 || d.length === 11, "Informe o DDD e o número.").nullable(),
    ),
    cargo: z.preprocess(vazioViraNulo, z.string().trim().max(80).nullable()),
    fusoHorario: fusoDoPerfilSchema.nullable(),
  })
  .strict();

export type Perfil = z.infer<typeof perfilSchema>;
export type EdicaoDoPerfil = z.infer<typeof edicaoDoPerfilSchema>;
