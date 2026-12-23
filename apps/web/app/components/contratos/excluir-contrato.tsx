"use client";

import type { ContractSummary } from "@plugga/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { deleteContract } from "../../lib/commercial-client";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { detalheDoContrato, itemDoContrato } from "./situacao-do-contrato";
import estilos from "./encerrar-contrato.module.css";

/** CRM / 09H · Excluir contrato (Figma 340:375887 desktop · 340:376671 mobile). A API só exclui rascunho; nos outros estados o pop-up mostra o erro devolvido. */
export function ExcluirContrato({ contrato, aoVoltar, aoExcluir }: {
  contrato: ContractSummary;
  aoVoltar: () => void;
  aoExcluir: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function excluir() {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const resultado = await deleteContract(contrato.id);
    if (!resultado.ok) {
      setEnviando(false);
      setErro(resultado.message);
      return;
    }
    aoExcluir();
  }

  return (
    <PopupDeConfirmacao
      tom="perigo"
      icone={Trash2}
      titulo={`Excluir ${contrato.code}?`}
      mensagem={<>O contrato sai da ficha do cliente.<br />O envio pelo Autentic será cancelado.</>}
      item={itemDoContrato(contrato)}
      detalheDoItem={detalheDoContrato(contrato)}
      rotuloDaAcao="Excluir"
      rotuloDoVoltar="Cancelar"
      aoConfirmar={excluir}
      aoVoltar={aoVoltar}
      acaoDesabilitada={enviando}
    >
      {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
    </PopupDeConfirmacao>
  );
}
