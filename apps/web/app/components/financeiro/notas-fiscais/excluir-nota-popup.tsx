"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import type { NotaFiscal } from "../../../lib/notas-fiscais";
import { avisoDaNotaExcluida, linhasDaExclusao } from "../../../lib/notas-fiscais-janelas";
import { excluirNotaSemMotivo } from "../../../lib/notas-fiscais-janelas-api";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import estilos from "./popups-da-nota.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

/**
 * Excluir nota (Figma 05H): o pop-up vermelho de confirmação, sem motivo (a API grava "Registrada por engano."). Só para a nota registrada por
 * engano: ela some da lista. Ao excluir, chama `aoConcluido` com o aviso que a página mostra e fecha.
 */
export function ExcluirNotaPopup({ nota, aoFechar, aoConcluido }: {
  nota: NotaFiscal;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const { primeira, segunda } = linhasDaExclusao(nota);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function excluir() {
    if (enviando) return;
    setEnviando(true);
    setFalha(null);
    const r = await excluirNotaSemMotivo(nota.id);
    if (r.ok) { aoConcluido(avisoDaNotaExcluida(nota)); aoFechar(); return; }
    setEnviando(false);
    setFalha(fraseDaRecusa(r.erro));
  }

  return <PopupPadrao titulo="Excluir esta nota?" mensagem={<>{primeira}<br />{segunda}</>} tom="perigo" icone={Trash2} mensagemCompacta rotuloDoVoltar="Voltar"
    rotuloDaAcao={enviando ? "Excluindo…" : "Excluir nota"} iconeDaAcao={Trash2} acaoDesabilitada={enviando} aoConfirmar={() => void excluir()} aoVoltar={() => { if (!enviando) aoFechar(); }}>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </PopupPadrao>;
}
