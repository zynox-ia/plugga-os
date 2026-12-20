import type { ActivityStatus } from "@plugga/shared";
import { FUSO_HORARIO } from "../../lib/format.ts";

const partesDoPrazo = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_HORARIO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** `18/12 às 14:00`, no fuso de Manaus (Figma 03C). */
export function prazoDaTarefa(instante: string): string {
  const data = new Date(instante);
  if (Number.isNaN(data.getTime())) return "—";
  const partes = Object.fromEntries(partesDoPrazo.formatToParts(data).map((parte) => [parte.type, parte.value]));
  return `${partes.day}/${partes.month} às ${partes.hour}:${partes.minute}`;
}

export type TomDoPrazo = "atrasado" | "proximo" | "normal" | "concluido";

/** Concluída: verde escuro; vencida: vermelho; a menos de 48 h: verde; o resto: neutro. */
export function tomDoPrazo(status: ActivityStatus, prazo: string, agora: number): TomDoPrazo {
  if (status === "done") return "concluido";
  const alvo = new Date(prazo).getTime();
  if (alvo < agora) return "atrasado";
  return (alvo - agora) / 36e5 <= 48 ? "proximo" : "normal";
}

const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

function somarDias(dia: string, dias: number): Date {
  const [ano, mes, numero] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(ano, mes - 1, numero + dias));
}

function comoDia(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/**
 * Atalhos do calendário do prazo: hoje, amanhã e a primeira segunda-feira depois
 * de amanhã (`Seg, 21` no Figma, com hoje em 14/12, uma segunda).
 */
export function atalhosDoPrazo(hoje: string): { rotulo: string; valor: string }[] {
  const amanha = somarDias(hoje, 1);
  let segunda = somarDias(hoje, 2);
  while (segunda.getUTCDay() !== 1) segunda = somarDias(comoDia(segunda), 1);
  return [
    { rotulo: "Hoje", valor: hoje },
    { rotulo: "Amanhã", valor: comoDia(amanha) },
    { rotulo: `${DIAS_CURTOS[segunda.getUTCDay()]}, ${String(segunda.getUTCDate()).padStart(2, "0")}`, valor: comoDia(segunda) },
  ];
}

/** Máscara do horário: só dígitos, `HH:MM`. */
export function mascaraDoHorario(texto: string): string {
  const digitos = texto.replace(/\D/g, "").slice(0, 4);
  return digitos.length > 2 ? `${digitos.slice(0, 2)}:${digitos.slice(2)}` : digitos;
}

export function horarioValido(texto: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(texto);
}
