import type { ActivityType } from "@plugga/shared";

/**
 * O que a aba Tarefas manda à API para cada opção do Figma. Único lugar para trocar quando o contrato mudar.
 * "Tarefa interna" é `internal_task`; `task` só sobrevive nas tarefas antigas (aparece como Tarefa interna na edição).
 */
export const TIPO_NA_API: Record<string, ActivityType> = {
  visit: "visit",
  call: "call",
  meeting: "meeting",
  whatsapp: "whatsapp",
  email: "email",
  internal_task: "internal_task",
  task: "task",
};

/**
 * Sem prazo (Figma 212:60044): na criação (e na próxima tarefa da conclusão) `dueAt` é omitido; no PATCH vai `null` para remover
 * (ver `alteracoesDoAgendamento`). O início continua o instante de abrir o formulário.
 */

/** Horário do prazo quando só a data é escolhida (o Figma só tem a data). Fica interno, não aparece na tela. */
export const HORARIO_PADRAO_DO_PRAZO = "18:00";
