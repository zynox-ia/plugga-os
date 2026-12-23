"use client";

import type { ContractSummary } from "@plugga/shared";
import { CircleCheck } from "lucide-react";
import { useState } from "react";

import { updateContractStatus } from "../../lib/commercial-client";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { detalheDoContrato, itemDoContrato } from "./situacao-do-contrato";
import estilos from "./encerrar-contrato.module.css";

/** CRM / 09I · Encerrar contrato (Figma 340:377054 desktop · 340:377856 mobile). O desenho não tem campo de motivo. */
export function EncerrarContrato({ contrato, aoVoltar, aoEncerrar }: {
  contrato: ContractSummary;
  aoVoltar: () => void;
  aoEncerrar: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function encerrar() {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    const resultado = await updateContractStatus(contrato.id, { status: "encerrado" });
    if (!resultado.ok) {
      setEnviando(false);
      setErro(resultado.message);
      return;
    }
    aoEncerrar();
  }

  return (
    <PopupDeConfirmacao
      tom="aviso"
      icone={CircleCheck}
      titulo={`Encerrar ${contrato.code}?`}
      mensagem={<>O contrato deixa de ser vigente e<br />fica no histórico do cliente.</>}
      item={itemDoContrato(contrato)}
      detalheDoItem={detalheDoContrato(contrato)}
      rotuloDaAcao="Encerrar"
      rotuloDoVoltar="Cancelar"
      aoConfirmar={encerrar}
      aoVoltar={aoVoltar}
      acaoDesabilitada={enviando}
    >
      {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
    </PopupDeConfirmacao>
  );
}
