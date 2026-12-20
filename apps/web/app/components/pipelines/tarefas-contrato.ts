import type { ActivityType } from "@plugga/shared";

/**
 * O que a aba Tarefas manda à API para cada opção do Figma. Único lugar para trocar quando o contrato
 * compartilhado ganhar os tipos novos e a tarefa sem prazo (pedido ao agente da API).
 *
 * PENDENTE DE API: `whatsapp` e `email` ainda não existem em `activityTypeSchema` (hoje task/call/meeting/visit);
 * os valores abaixo são a proposta. Até a API aceitar, escolhê-los devolve o erro de validação no formulário.
 */
export const TIPO_NA_API: Record<string, ActivityType> = {
  visit: "visit",
  call: "call",
  meeting: "meeting",
  whatsapp: "whatsapp" as ActivityType,
  email: "email" as ActivityType,
  task: "task",
};

/**
 * PENDENTE DE API: prazo nulo (Figma 212:60044, "Sem prazo"). Hoje `dueAt` é obrigatório; a proposta é `null`.
 */
export const PRAZO_SEM_DATA = null;

/** Horário do prazo quando só a data é escolhida (o Figma só tem a data). Fica interno, não aparece na tela. */
export const HORARIO_PADRAO_DO_PRAZO = "18:00";
