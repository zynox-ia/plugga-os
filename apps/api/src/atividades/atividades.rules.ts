import { createHash } from "node:crypto";
import { EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";

export function exigeRodadaAberta(version: number, expectedVersion: number, endedAt: Date | null): void {
  if (version !== expectedVersion || endedAt !== null) throw new EstadoInvalido("A atividade mudou ou foi encerrada. Recarregue antes de continuar.");
}

/** Tarefa do processo Solar é conduzida pelo processo (move o card ao concluir): não se cancela por fora dele. */
export function exigeAtividadeCancelavel(origin: string): void {
  if (origin === "process") throw new RequisicaoInvalida("Esta atividade é do processo e não pode ser cancelada.");
}

/** Local vazio vira ausência: o banco só aceita texto com conteúdo. */
export function normalizarLocal(local: string | null | undefined): string | null {
  const texto = local?.trim();
  return texto ? texto : null;
}

const DIA_EM_MS = 86_400_000;

/**
 * "Parado há mais de N dias" conta dias inteiros (a tela mostra "parado há 8 dias"): o último
 * movimento tem de ser de até (N + 1) dias atrás. Devolve esse instante-limite, inclusive.
 */
export function limiarDeNegocioParado(agora: Date, dias: number): Date {
  return new Date(agora.getTime() - (dias + 1) * DIA_EM_MS);
}

/**
 * Último movimento do negócio: o mais recente entre a criação e as atividades não canceladas
 * (conclusão, ou o prazo se ainda aberta). Dias inteiros desde então.
 */
export function diasParado(criadoEm: Date, momentosDasAtividades: readonly Date[], agora: Date): { ultimoMovimento: Date; dias: number } {
  const ultimoMovimento = new Date(Math.max(criadoEm.getTime(), ...momentosDasAtividades.map((momento) => momento.getTime())));
  return { ultimoMovimento, dias: Math.max(0, Math.floor((agora.getTime() - ultimoMovimento.getTime()) / DIA_EM_MS)) };
}

/** Sem prazo (`dueAt` nulo) só o início precisa ser um instante válido. */
export function validarAgenda(startsAt: Date, dueAt: Date | null): void {
  if (!Number.isFinite(startsAt.getTime()) || (dueAt !== null && (!Number.isFinite(dueAt.getTime()) || dueAt < startsAt))) {
    throw new RequisicaoInvalida("Confira o horário da atividade.", [{ campo: "dueAt", problema: "o fim não pode ser anterior ao início" }]);
  }
}

/** Só janelas de consulta: não calcula SLA nem feriados. Manaus usa UTC-4. */
export function janelaManaus(now: Date): { today: Date; tomorrow: Date; afterNext7: Date } {
  const civil = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const today = new Date(`${civil}T00:00:00-04:00`);
  return { today, tomorrow: new Date(today.getTime() + 86_400_000), afterNext7: new Date(today.getTime() + 8 * 86_400_000) };
}

/** Chave de criação de cada item do lote: a mesma a cada repetição do mesmo pedido, para não duplicar. */
export function idDoItemDoLote(requestId: string, dealId: string): string {
  const hex = createHash("sha256").update(`${requestId}:${dealId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
