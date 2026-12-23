"use client";

import type { SaidaDoProjeto } from "@plugga/shared";

import { avisoDaDespesaCancelada } from "../../../../lib/centro-de-custo-janelas";
import { PopupDeCancelamento } from "./popup-de-cancelamento";

/** Cancelar despesa (Figma 06Q): a conta a pagar sai das contas a pagar do projeto. Sem motivo. */
export function CancelarDespesaPopup({ saida, aoFechar, aoConcluido }: {
  saida: SaidaDoProjeto;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  return <PopupDeCancelamento titulo="Cancelar esta despesa?" mensagem="Ela sai das contas a pagar do projeto." rotuloDaAcao="Cancelar despesa" rotuloEnviando="Cancelando…"
    caminho={`/api/financeiro/lancamentos/${saida.id}/acoes`} aviso={avisoDaDespesaCancelada(saida)} aoFechar={aoFechar} aoConcluido={aoConcluido} />;
}
