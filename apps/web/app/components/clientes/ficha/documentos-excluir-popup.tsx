"use client";

import { Trash2 } from "lucide-react";

import { PopupPadrao } from "../base/popup-padrao";
import { ROTULO_DA_CATEGORIA, formatoDoDocumento, type DocumentoDoCliente } from "./documentos-dados";
import { tamanhoDocumento } from "../../../lib/documentos-lead";

/** Pop-up "Excluir documento" (Figma 337:348958 desktop, 337:349610 mobile). */
export function ExcluirDocumentoPopup({ documento, ocupado, erro, aoVoltar, aoConfirmar }: { documento: DocumentoDoCliente; ocupado: boolean; erro: string | null; aoVoltar: () => void; aoConfirmar: () => void }) {
  return <PopupPadrao
    titulo={`Excluir ${documento.originalName}?`}
    mensagem={<>O arquivo sai da ficha do cliente.<br />Essa ação não pode ser desfeita.</>}
    registros={[{ titulo: documento.originalName, detalhe: `${formatoDoDocumento(documento.detectedMime)} · ${tamanhoDocumento(documento.sizeBytes)} · ${ROTULO_DA_CATEGORIA[documento.category]}` }]}
    rotuloDoVoltar="Cancelar"
    rotuloDaAcao={ocupado ? "Excluindo…" : "Excluir"}
    iconeDaAcao={Trash2}
    acaoDesabilitada={ocupado}
    aoVoltar={aoVoltar}
    aoConfirmar={aoConfirmar}
  >{erro ? <p role="alert" style={{ margin: 0, color: "#b42318", fontSize: 13, lineHeight: "15.6px", textAlign: "center" }}>{erro}</p> : null}</PopupPadrao>;
}
