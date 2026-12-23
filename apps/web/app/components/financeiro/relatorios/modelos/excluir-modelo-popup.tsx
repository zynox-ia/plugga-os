"use client";

import type { RelatorioSalvo } from "@plugga/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { enviar } from "../../../../lib/clientes";
import { PopupPadrao } from "../../../clientes/base/popup-padrao";
import estilos from "./excluir-modelo-popup.module.css";
import { fraseDaRecusa } from "../../../../lib/recusa-da-api";

/**
 * Excluir modelo (menu "…" do modelo da equipe, Figma 07K): sem motivo. Os relatórios que já nasceram dele continuam. Só o autor e a
 * gerência do Financeiro excluem (a API recusa o resto e a causa aparece aqui). Em sucesso chama `aoConcluido(mensagem)` e depois `aoFechar()`.
 */
export function ExcluirModeloPopup({ modelo, aoFechar, aoConcluido }: { modelo: RelatorioSalvo; aoFechar: () => void; aoConcluido: (mensagem: string) => void }) {
  const [excluindo, setExcluindo] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  async function excluir() {
    if (excluindo) return;
    setExcluindo(true);
    setFalha(null);
    const resposta = await enviar<null>(`/api/financeiro/relatorios/salvos/${modelo.id}`, "DELETE");
    setExcluindo(false);
    if (!resposta.ok) { setFalha(fraseDaRecusa(resposta.erro)); return; }
    aoConcluido(`Modelo “${modelo.nome}” excluído.`);
    aoFechar();
  }

  return <PopupPadrao titulo="Excluir modelo?" mensagem={<>O modelo “{modelo.nome}” deixa de aparecer para a equipe. Os relatórios criados a partir dele continuam como estão.</>}
    rotuloDaAcao={excluindo ? "Excluindo…" : "Excluir modelo"} iconeDaAcao={Trash2} acaoDesabilitada={excluindo} aoConfirmar={() => { void excluir(); }} aoVoltar={aoFechar}>
    {falha ? <p className={estilos.erro} role="alert">{falha}</p> : null}
  </PopupPadrao>;
}
