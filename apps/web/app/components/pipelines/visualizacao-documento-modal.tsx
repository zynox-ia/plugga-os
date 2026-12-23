"use client";

import { useState } from "react";
import type { LeadDocument } from "@plugga/shared";
import { Download, FileText, Pencil, X } from "lucide-react";
import { CATEGORIAS_DOCUMENTOS, tamanhoDocumento } from "../../lib/documentos-lead";
import { formatarData } from "../../lib/format";
import { FecharModal, Modal } from "../modal";
import { PdfPreview } from "../ui/pdf-preview";
import estilos from "./modal-da-ficha.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** Visualizar documento: sem frame no Figma, usa a mesma casca dos modais da aba. */
export function VisualizacaoDocumentoModal({ documento, leadId, aoFechar, aoEditar }: { documento: LeadDocument; leadId: string; aoFechar: () => void; aoEditar?: () => void }) {
  const [erroImagem, setErroImagem] = useState(false);
  const base = `/api/leads/${leadId}/documentos/${documento.id}`;
  return <Modal rotulo="Visualizar documento" aoFechar={aoFechar} saidaAnimada={false} className={`${estilos.dialogo} ${estilos.largo}`}>
    <header className={estilos.cabecalho}>
      <span className={estilos.icone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
      <div className={estilos.titulo}><h2>Visualizar documento</h2><p>{documento.originalName}</p></div>
      <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
    </header>
    <div className={estilos.corpo}>
      <p className={estilos.meta}>{CATEGORIAS_DOCUMENTOS[documento.category]} · {tamanhoDocumento(documento.sizeBytes)} · {formatarData(documento.createdAt)}</p>
      {!documento.canPreview ? <div className={estilos.previa}>Este formato está disponível para download.</div>
        : documento.detectedMime === "application/pdf" ? <PdfPreview url={`${base}/preview`} nome={documento.originalName} />
          : <div className={estilos.previa}>{erroImagem ? <p role="alert">Não foi possível visualizar a imagem. Baixe o documento para abri-lo.</p> : <img src={`${base}/preview`} alt={documento.originalName} onError={() => setErroImagem(true)} />}</div>}
    </div>
    <footer className={estilos.rodape}>
      {aoEditar ? <button type="button" className={estilos.secundario} onClick={aoEditar}><Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar</button> : null}
      <a className={estilos.primario} href={`${base}/download`} download={documento.originalName}><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Baixar documento</a>
    </footer>
  </Modal>;
}
