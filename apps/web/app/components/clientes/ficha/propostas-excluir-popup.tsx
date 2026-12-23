"use client";

import { useState } from "react";

import { estilosDoModal } from "../base/modal-padrao";
import { PopupPadrao } from "../base/popup-padrao";

/**
 * Pop-up "Excluir proposta" (Figma 330:333591 desktop, 330:334086 mobile). A API ainda não tem rota para excluir proposta:
 * ao confirmar, o pop-up avisa em vez de fingir que excluiu. Com `aoExcluir`, a exclusão roda e o pop-up só informa a falha.
 */
export function ExcluirPropostaPopup({ codigo, descricao, detalhe, aoExcluir, aoFechar }: {
  codigo: string;
  descricao: string;
  detalhe: string;
  aoExcluir?: () => Promise<void>;
  aoFechar: () => void;
}) {
  const [erro, setErro] = useState<string | null>(null);
  async function confirmar() {
    if (!aoExcluir) { setErro("A exclusão de propostas ainda não está disponível no sistema."); return; }
    try { await aoExcluir(); aoFechar(); } catch (falha) { setErro(falha instanceof Error ? falha.message : "Não foi possível excluir a proposta."); }
  }
  return <PopupPadrao
    titulo={`Excluir ${codigo}?`}
    mensagem={<>A proposta sai da ficha do cliente.<br />Essa ação não pode ser desfeita.</>}
    registros={[{ titulo: `${codigo} · ${descricao}`, detalhe }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao="Excluir"
    aoConfirmar={() => void confirmar()}
    aoVoltar={aoFechar}
  >
    {erro ? <p className={`${estilosDoModal.aviso} ${estilosDoModal.avisoErro}`} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
