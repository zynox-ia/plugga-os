"use client";

import { PopupPadrao } from "../base/popup-padrao";

/**
 * Pop-up "Excluir proposta" (Figma 330:333424 desktop, 330:334086 mobile). A API ainda não tem rota de exclusão de proposta:
 * com `semExclusao` o botão Excluir fica desabilitado (sem texto de ajuda); sem ele, `aoExcluir` roda.
 */
export function ExcluirPropostaPopup({ codigo, descricao, detalhe, semExclusao, aoExcluir, aoFechar }: {
  codigo: string;
  descricao: string;
  detalhe: string;
  semExclusao?: boolean;
  aoExcluir: () => void;
  aoFechar: () => void;
}) {
  return <PopupPadrao
    titulo={`Excluir ${codigo}?`}
    mensagem={<>A proposta sai da ficha do cliente.<br />Essa ação não pode ser desfeita.</>}
    registros={[{ titulo: `${codigo} · ${descricao}`, detalhe }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao="Excluir"
    aoConfirmar={aoExcluir}
    acaoDesabilitada={semExclusao}
    aoVoltar={aoFechar}
  />;
}
