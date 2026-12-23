"use client";

import type { EntradaDoProjeto } from "@plugga/shared";

import { avisoDaEntradaCancelada } from "../../../../lib/centro-de-custo-janelas";
import { PopupDeCancelamento } from "./popup-de-cancelamento";

/** Cancelar entrada (Figma 06P): a cobrança pendente sai das contas a receber do projeto. Sem motivo. */
export function CancelarEntradaPopup({ entrada, aoFechar, aoConcluido }: {
  entrada: EntradaDoProjeto;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  return <PopupDeCancelamento titulo="Cancelar esta entrada?" mensagem="Ela sai das contas a receber do projeto." rotuloDaAcao="Cancelar entrada" rotuloEnviando="Cancelando…"
    caminho={`/api/financeiro/lancamentos/${entrada.id}/acoes`} aviso={avisoDaEntradaCancelada(entrada)} aoFechar={aoFechar} aoConcluido={aoConcluido} />;
}
