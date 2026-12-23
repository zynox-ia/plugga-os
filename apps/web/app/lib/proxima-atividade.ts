import type { Activity } from "@plugga/shared";

/** Próxima atividade em aberto: a de prazo mais próximo; as sem prazo ficam por último. */
export function proximaAtividade(atividades: readonly Activity[]): Activity | null {
  return atividades.filter((atividade) => atividade.currentRound.status !== "done")
    .sort((a, b) => {
      const prazoA = a.currentRound.dueAt, prazoB = b.currentRound.dueAt;
      if (prazoA !== prazoB) {
        if (!prazoA) return 1;
        if (!prazoB) return -1;
        return prazoA.localeCompare(prazoB);
      }
      return a.id.localeCompare(b.id);
    })[0] ?? null;
}
