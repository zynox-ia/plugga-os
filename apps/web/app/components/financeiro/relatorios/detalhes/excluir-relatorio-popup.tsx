"use client";

import type { RelatorioSalvo } from "@plugga/shared";
import { Trash2, X } from "lucide-react";
import { useState } from "react";

import { PopupPadrao } from "../../../clientes/base/popup-padrao";
import { apagarRelatorioSalvo } from "./api-do-relatorio";
import estilos from "./popups-do-relatorio.module.css";

/**
 * Excluir relatório (Figma 07J): o pop-up vermelho de confirmação, sem motivo. O relatório sai da lista da equipe e os lançamentos
 * continuam (o relatório só guarda a definição). O mesmo pop-up serve para o modelo da equipe. Ao excluir, chama `aoConcluido`
 * com o aviso que a página mostra e fecha; se o banco recusar (não é o autor nem a gerência), a causa aparece no pop-up.
 */
export function ExcluirRelatorioPopup({ relatorio, aoFechar, aoConcluido }: {
  relatorio: Pick<RelatorioSalvo, "id" | "nome" | "especie">;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const modelo = relatorio.especie === "modelo";
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  async function excluir() {
    if (enviando) return;
    setEnviando(true);
    setFalha(null);
    const problema = await apagarRelatorioSalvo(relatorio.id);
    if (problema === null) {
      aoConcluido(modelo ? `Modelo “${relatorio.nome}” excluído.` : `Relatório “${relatorio.nome}” excluído.`);
      aoFechar();
      return;
    }
    setEnviando(false);
    setFalha(problema);
  }

  return <PopupPadrao titulo={modelo ? "Excluir este modelo?" : "Excluir este relatório?"}
    mensagem={modelo ? <>“{relatorio.nome}” sai dos modelos da equipe. Os relatórios já gerados continuam.</> : <>“{relatorio.nome}” sai da lista da equipe. Os lançamentos continuam.</>}
    tom="perigo" icone={X} mensagemCompacta rotuloDoVoltar="Voltar" rotuloDaAcao={enviando ? "Excluindo…" : "Excluir"} iconeDaAcao={Trash2}
    acaoDesabilitada={enviando} aoConfirmar={() => void excluir()} aoVoltar={() => { if (!enviando) aoFechar(); }}>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </PopupPadrao>;
}
