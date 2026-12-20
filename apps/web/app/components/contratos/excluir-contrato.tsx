"use client";

import type { ContractSummary } from "@plugga/shared";
import { Trash2 } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { SITUACOES, vigenciaDoContrato } from "./situacao-do-contrato";

/**
 * CRM / 09H · Excluir contrato (Figma 340:375887 desktop · 340:376671 mobile).
 * A API ainda não tem exclusão de contrato: o pop-up abre, mas "Excluir" fica desabilitado.
 */
export function ExcluirContrato({ contrato, aoVoltar }: { contrato: ContractSummary; aoVoltar: () => void }) {
  return (
    <PopupDeConfirmacao
      tom="perigo"
      icone={Trash2}
      titulo="Excluir contrato?"
      mensagem={<>O contrato sai da ficha do cliente.<br />O envio pelo Autentic será cancelado.</>}
      item={contrato.clientName}
      detalheDoItem={`${vigenciaDoContrato(contrato)} · ${SITUACOES[contrato.status].rotulo}`}
      rotuloDaAcao="Excluir"
      rotuloDoVoltar="Cancelar"
      aoConfirmar={aoVoltar}
      aoVoltar={aoVoltar}
      acaoDesabilitada
    />
  );
}
