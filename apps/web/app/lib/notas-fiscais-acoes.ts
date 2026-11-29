import { MOTIVO_DA_NOTA_MAX } from "@plugga/shared";

import type { CamposDaNota, NotaFiscal } from "./notas-fiscais.ts";

/**
 * Notas fiscais (PLU-361): o que as ações de uma nota pedem da tela. Quem pode corrigir, cancelar e excluir é da API
 * (`nota.pode`); aqui ficam o motivo, os campos do formulário de edição e o foco depois de excluir.
 */

export const MOTIVO_DO_CANCELAMENTO_MAX = MOTIVO_DA_NOTA_MAX;

/** O motivo que a API guarda quando a nota é excluída: o diálogo só confirma ("use só para nota registrada por engano"). */
export const MOTIVO_DA_EXCLUSAO = "Registrada por engano.";

/** Os campos do formulário a partir da nota (o modo edição abre assim): o lançamento por id e o arquivo atual. */
export function camposDaNota(nota: NotaFiscal): CamposDaNota {
  return {
    tipo: nota.tipo,
    empresa: nota.empresa,
    numero: nota.numero,
    emitidaEm: nota.emitidaEm,
    valor: nota.valor,
    contraparteId: nota.contraparte.id,
    lancamento: nota.lancamento?.id ?? "",
    arquivo: nota.arquivo,
  };
}

/** O motivo (do cancelamento ou da correção) obrigatório e até o limite da API; nulo quando vale. */
export function problemaDoMotivo(motivo: string, quando: "cancelamento" | "correção"): string | null {
  const texto = motivo.trim();
  if (!texto) return `Informe o motivo ${quando === "correção" ? "da correção" : "do cancelamento"}.`;
  if (texto.length > MOTIVO_DO_CANCELAMENTO_MAX) return `O motivo passa de ${MOTIVO_DO_CANCELAMENTO_MAX} caracteres.`;
  return null;
}

/** Para onde o foco vai depois de excluir: a nota seguinte na tela, ou a anterior se era a última; nulo se não sobra nenhuma. */
export function proximaNotaAposExcluir(idsNaTela: readonly string[], id: string): string | null {
  const i = idsNaTela.indexOf(id);
  if (i === -1) return null;
  return idsNaTela[i + 1] ?? idsNaTela[i - 1] ?? null;
}
