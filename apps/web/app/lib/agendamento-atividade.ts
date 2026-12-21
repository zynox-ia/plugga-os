import type { Activity, ActivityRound, CreateActivityRequest, UpdateActivityRequest } from "@plugga/shared";
import { parseDate } from "../components/ui/date-value.ts";
import { instanteNoFuso, relogioNoFuso } from "./fuso.ts";

type DadosComuns = Omit<CreateActivityRequest, "requestId" | "target" | "dueAt">;
/** Valores do formulário: `dueAt` vazio é "sem prazo". */
export type DadosDoFormulario = DadosComuns & { dueAt: string };
/** O que vai à API: sem prazo, `dueAt` é omitido na criação e vira `null` no PATCH. */
export type DadosAgendamento = DadosComuns & { dueAt?: string | null };

/** O agendamento é digitado e mostrado no relógio da pessoa (`fuso.ts`). */
export function instanteDaPessoa(valor: string): string | null {
  const partes = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(valor);
  if (!partes || !parseDate(partes[1]!)) return null;
  return instanteNoFuso(valor).toISOString();
}

export function horarioDaPessoa(instante: string): string {
  const data = new Date(instante);
  return Number.isNaN(data.getTime()) ? "" : relogioNoFuso(data);
}

export function validarHorarioDaAtividade(inicio: string, fim: string): Partial<Record<"startsAt" | "dueAt", string>> {
  const erros: Partial<Record<"startsAt" | "dueAt", string>> = {};
  const startsAt = instanteDaPessoa(inicio);
  const dueAt = fim ? instanteDaPessoa(fim) : startsAt;
  if (!startsAt) erros.startsAt = "Informe uma data e hora válidas.";
  if (fim && !dueAt) erros.dueAt = "Informe um prazo válido.";
  else if (startsAt && dueAt && dueAt < startsAt) erros.dueAt = "O prazo não pode ser anterior ao início.";
  return erros;
}

export function alteracoesDoAgendamento(atividade: Pick<Activity, "title" | "notes" | "priority" | "origin"> & {
  currentRound: Pick<ActivityRound, "ownerId" | "startsAt" | "dueAt">;
}, dados: DadosAgendamento): Omit<UpdateActivityRequest, "version"> {
  const patch: Omit<UpdateActivityRequest, "version"> = {};
  for (const campo of ["title", "notes", "priority"] as const) {
    if (dados[campo] !== atividade[campo]) Object.assign(patch, { [campo]: dados[campo] });
  }
  if (atividade.origin !== "process") {
    if (dados.ownerId !== atividade.currentRound.ownerId) patch.ownerId = dados.ownerId;
    if (horarioDaPessoa(dados.startsAt) !== horarioDaPessoa(atividade.currentRound.startsAt)) patch.startsAt = dados.startsAt;
    const antes = atividade.currentRound.dueAt ? horarioDaPessoa(atividade.currentRound.dueAt) : null;
    const depois = dados.dueAt ? horarioDaPessoa(dados.dueAt) : null;
    if (antes !== depois) patch.dueAt = dados.dueAt || null;
  }
  return patch;
}
