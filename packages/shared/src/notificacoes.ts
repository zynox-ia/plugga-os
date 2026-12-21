import { z } from "zod";

import { alcancaDepartamento, alcancaPlataforma, alcancaTela, type Acesso } from "./acesso.js";

/**
 * Notificações da própria pessoa (Configurações → Notificações e o sino do topo).
 *
 * GET  /notificacoes               o que chegou no sino (→ CaixaDeNotificacoes)
 * POST /notificacoes/lidas         marca como lidas; sem ids, todas (MarcarLidas → CaixaDeNotificacoes)
 * GET  /notificacoes/preferencias  canais e escolhas (→ PreferenciasDeNotificacao)
 * PUT  /notificacoes/preferencias  grava as escolhas (EdicaoDePreferencias → PreferenciasDeNotificacao)
 */

/** Os tipos de aviso, na ordem do Figma (261:313479). */
export const categoriasDeNotificacao = ["aprovacoes", "tarefas", "ordens_de_servico", "compras", "integracoes"] as const;
export const categoriaDeNotificacaoSchema = z.enum(categoriasDeNotificacao);
export type CategoriaDeNotificacao = (typeof categoriasDeNotificacao)[number];

export const escolhaDeNotificacaoSchema = z.object({ categoria: categoriaDeNotificacaoSchema, sistema: z.boolean(), email: z.boolean() }).strict();
export type EscolhaDeNotificacao = z.infer<typeof escolhaDeNotificacaoSchema>;

/** O que vale enquanto a pessoa não escolhe. */
export const escolhaPadrao = (categoria: CategoriaDeNotificacao): EscolhaDeNotificacao => ({
  categoria,
  sistema: true,
  email: categoria !== "ordens_de_servico" && categoria !== "integracoes",
});

const OS = ["engenharia-obras.os", "engenharia-obras.instalacoes", "engenharia-obras.manutencao", "engenharia-obras.visitas"] as const;

/** Se avisos desta categoria podem chegar à pessoa: só do que ela consegue abrir. */
export function recebeCategoria(acesso: Acesso, categoria: CategoriaDeNotificacao): boolean {
  switch (categoria) {
    // Quem aprova compra e conta a pagar é o gerente do Financeiro.
    case "aprovacoes": return alcancaDepartamento(acesso, "financeiro", "gerente");
    case "tarefas": return ["financeiro", "engenharia-obras", "crm"].some((area) => alcancaDepartamento(acesso, area as "crm"));
    case "ordens_de_servico": return OS.some((tela) => alcancaTela(acesso, tela));
    case "compras": return alcancaTela(acesso, "suprimentos.compras") || alcancaDepartamento(acesso, "financeiro");
    case "integracoes": return alcancaPlataforma(acesso, "admin");
  }
}

export const preferenciasDeNotificacaoSchema = z
  .object({
    canais: z.object({
      /** `ativo`: há um provedor de e-mail configurado para enviar. */
      email: z.object({ endereco: z.string(), ativo: z.boolean() }).strict(),
      /** Só dígitos, com DDD; o envio por WhatsApp ainda não existe. */
      celular: z.string().nullable(),
    }).strict(),
    escolhas: z.array(escolhaDeNotificacaoSchema),
  })
  .strict();
export type PreferenciasDeNotificacao = z.infer<typeof preferenciasDeNotificacaoSchema>;

export const edicaoDePreferenciasSchema = z
  .object({
    escolhas: z.array(escolhaDeNotificacaoSchema).min(1).max(categoriasDeNotificacao.length)
      .refine((lista) => new Set(lista.map((item) => item.categoria)).size === lista.length, "categoria repetida"),
  })
  .strict();
export type EdicaoDePreferencias = z.infer<typeof edicaoDePreferenciasSchema>;

export const notificacaoSchema = z
  .object({
    id: z.guid(),
    categoria: categoriaDeNotificacaoSchema,
    titulo: z.string(),
    texto: z.string(),
    /** Caminho interno da ficha ou da lista. */
    link: z.string().startsWith("/"),
    em: z.iso.datetime(),
    lida: z.boolean(),
  })
  .strict();
export type NotificacaoDaPessoa = z.infer<typeof notificacaoSchema>;

export const caixaDeNotificacoesSchema = z.object({ itens: z.array(notificacaoSchema), naoLidas: z.number().int().nonnegative() }).strict();
export type CaixaDeNotificacoes = z.infer<typeof caixaDeNotificacoesSchema>;

export const marcarLidasSchema = z.object({ ids: z.array(z.guid()).min(1).max(100).optional() }).strict();
export type MarcarLidas = z.infer<typeof marcarLidasSchema>;
