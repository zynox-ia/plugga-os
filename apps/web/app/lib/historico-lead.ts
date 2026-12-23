import type { DealHistoryEntry } from "@plugga/shared";
import { formatadorNoFuso } from "./fuso.ts";

const diaMes = formatadorNoFuso("pt-BR", { day: "numeric", month: "long" });
const diaCompleto = formatadorNoFuso("pt-BR", { day: "numeric", month: "long", year: "numeric" });
/** O dia do grupo é o mesmo relógio da hora que aparece ao lado. */
const diaDoGrupo = formatadorNoFuso("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const hora = formatadorNoFuso("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function formatarHoraHistorico(data: string): string {
  return hora.format(new Date(data));
}

export function agruparHistoricoPorDia(entradas: DealHistoryEntry[], agora = new Date()) {
  const hoje = diaDoGrupo.format(agora);
  const ontem = diaDoGrupo.format(new Date(agora.getTime() - 86_400_000));
  const grupos = new Map<string, { data: string; rotulo: string; entradas: DealHistoryEntry[] }>();
  for (const entrada of [...entradas].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))) {
    const data = diaDoGrupo.format(new Date(entrada.occurredAt));
    let grupo = grupos.get(data);
    if (!grupo) {
      const instante = new Date(entrada.occurredAt);
      const rotulo = data === hoje ? `Hoje · ${diaMes.format(instante)}` : data === ontem ? `Ontem · ${diaMes.format(instante)}` : diaCompleto.format(instante);
      grupo = { data, rotulo, entradas: [] };
      grupos.set(data, grupo);
    }
    grupo.entradas.push(entrada);
  }
  return [...grupos.values()];
}
