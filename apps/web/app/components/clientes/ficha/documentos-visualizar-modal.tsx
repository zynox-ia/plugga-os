"use client";

import { Download, FileText, Trash2 } from "lucide-react";

import { formatarData } from "../../../lib/format";
import { tamanhoDocumento } from "../../../lib/documentos-lead";
import { ModalPadrao, estilosDoModal } from "../base/modal-padrao";
import { ROTULO_DA_CATEGORIA, enderecoDoDocumento, formatoDoDocumento, type DocumentoDoCliente } from "./documentos-dados";
import { PreviaDoDocumento } from "./documentos-previa";
import estilos from "./documentos-modais.module.css";
import folha from "./folha-mobile.module.css";

/** Modal "Visualizar documento" (Figma 337:350694 desktop, 337:351452 mobile): prévia real do arquivo e dados do envio. */
export function VisualizarDocumentoModal({ documento, aoExcluir, aoFechar }: { documento: DocumentoDoCliente; aoExcluir?: () => void; aoFechar: () => void }) {
  const formato = formatoDoDocumento(documento.detectedMime);
  const enviadoPor = documento.uploadedBy?.name ?? null;
  return (
    <ModalPadrao
      titulo={documento.originalName}
      subtitulo={[formato, tamanhoDocumento(documento.sizeBytes), enviadoPor ? `enviado por ${enviadoPor}` : null].filter(Boolean).join(" · ")}
      icone={FileText}
      cabecalho="grande"
      larguraDoModal={720}
      rodapeCheioNoMobile
      aoFechar={aoFechar}
      className={`${folha.folha} ${estilos.visualizar}`}
      rodape={<>
        {aoExcluir ? <button type="button" className={estilos.excluir} aria-label={`Excluir ${documento.originalName}`} onClick={aoExcluir}>
          <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button> : null}
        <a className={`${estilosDoModal.primario} ${estilos.baixar}`} href={enderecoDoDocumento(documento, "download")} download={documento.originalName}>
          <Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{formato === "Arquivo" ? "Baixar arquivo" : `Baixar ${formato}`}
        </a>
      </>}
    >
      <div className={estilos.visualizacao}>
        <PreviaDoDocumento url={enderecoDoDocumento(documento, "preview")} mime={documento.detectedMime} nome={documento.originalName} podeVisualizar={documento.canPreview} />
        <dl className={estilos.informacoes}>
          <div><dt>Categoria</dt><dd>{ROTULO_DA_CATEGORIA[documento.category]}</dd></div>
          <div><dt>Enviado por</dt><dd>{enviadoPor ?? "—"}</dd></div>
          <div><dt>Data de envio</dt><dd>{formatarData(documento.createdAt)}</dd></div>
          <div><dt>Tamanho</dt><dd>{tamanhoDocumento(documento.sizeBytes)}</dd></div>
          <div><dt>Situação</dt><dd>—</dd></div>
        </dl>
      </div>
    </ModalPadrao>
  );
}
