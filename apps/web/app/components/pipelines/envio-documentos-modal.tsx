"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, FileImage, FileText, FolderOpen, Upload, X } from "lucide-react";
import { type LeadDocument, type LeadDocumentCategory } from "@plugga/shared";
import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO, FORMATOS_DOCUMENTO_LEGIVEL, tamanhoDocumento, validarArquivoDocumento } from "../../lib/documentos-lead";
import { FecharModal, Modal } from "../modal";
import { CampoDaFicha, SeletorDaFicha } from "./campos-da-ficha";
import { OPCOES_CATEGORIAS_DOCUMENTOS } from "./opcoes-categorias-documentos";
import estilos from "./modal-da-ficha.module.css";

type Item = { id: string; arquivo: File; estado: "pronto" | "enviando" | "enviado" | "erro"; erro?: string };
const item = (arquivo: File): Item => ({ id: crypto.randomUUID(), arquivo, estado: validarArquivoDocumento(arquivo) ? "erro" : "pronto", erro: validarArquivoDocumento(arquivo) ?? undefined });
const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** Modal · Enviar documentos (Figma 03G 234:134354). */
export function EnvioDocumentosModal({ leadId, arquivos, aoFechar, aoEnviar, aoRascunho, aoOcupar }: {
  leadId: string; arquivos: File[]; aoFechar: () => void; aoEnviar: (documento: LeadDocument) => void;
  aoRascunho: (valor: boolean) => void; aoOcupar: (valor: boolean) => void;
}) {
  const [fila, setFila] = useState<Item[]>(() => arquivos.map(item));
  const [categoria, setCategoria] = useState<LeadDocumentCategory>("outros");
  const [enviando, setEnviando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const emEnvio = useRef(false);
  const id = useId();
  useEffect(() => { aoRascunho(fila.some((arquivo) => arquivo.estado !== "enviado")); }, [fila, aoRascunho]);
  useEffect(() => { aoOcupar(enviando); }, [enviando, aoOcupar]);
  useEffect(() => () => { aoRascunho(false); aoOcupar(false); }, [aoRascunho, aoOcupar]);
  const pendentes = fila.filter((arquivo) => arquivo.estado !== "enviado" && !validarArquivoDocumento(arquivo.arquivo));
  async function enviar() {
    if (emEnvio.current || !pendentes.length) return;
    emEnvio.current = true; setEnviando(true); let falhou = false;
    for (const arquivo of pendentes) {
      setFila((atuais) => atuais.map((atual) => atual.id === arquivo.id ? { ...atual, estado: "enviando", erro: undefined } : atual));
      try {
        const documento = await enviarDocumentoDoLead(leadId, arquivo.arquivo, categoria);
        aoEnviar(documento);
        setFila((atuais) => atuais.map((atual) => atual.id === arquivo.id ? { ...atual, estado: "enviado" } : atual));
      } catch (erro) {
        falhou = true;
        setFila((atuais) => atuais.map((atual) => atual.id === arquivo.id ? { ...atual, estado: "erro", erro: (erro as Error).message } : atual));
      }
    }
    emEnvio.current = false; setEnviando(false);
    if (!falhou && !fila.some((arquivo) => validarArquivoDocumento(arquivo.arquivo))) aoFechar();
  }
  return <Modal rotulo="Enviar documentos" aoFechar={() => { if (!emEnvio.current) aoFechar(); }} saidaAnimada={false} className={estilos.dialogo}>
    <header className={estilos.cabecalho}>
      <span className={estilos.icone} aria-hidden="true"><Upload size={22} {...ICONE} /></span>
      <div className={estilos.titulo}><h2>Enviar documentos</h2><p>Confira os arquivos do lead.</p></div>
      <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" disabled={enviando} onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
    </header>
    <div className={estilos.corpo}>
      <CampoDaFicha id={`${id}-categoria`} rotulo="Categoria dos documentos">
        <SeletorDaFicha id={`${id}-categoria`} valor={categoria} aoMudar={(valor) => setCategoria(valor as LeadDocumentCategory)} icone={FolderOpen} iconeFixo desabilitado={enviando} opcoes={OPCOES_CATEGORIAS_DOCUMENTOS} />
      </CampoDaFicha>
      <div className={estilos.fila}>{fila.map((arquivo) => <div key={arquivo.id} className={estilos.item}>
        <span className={estilos.itemIcone}>{arquivo.arquivo.type.startsWith("image/") ? <FileImage size={18} {...ICONE} /> : <FileText size={18} {...ICONE} />}</span>
        <div className={estilos.itemTexto}><strong>{arquivo.arquivo.name}</strong><small>{tamanhoDocumento(arquivo.arquivo.size)} · {arquivo.estado === "enviando" ? "Enviando…" : arquivo.estado === "enviado" ? "Enviado" : "Pronto para enviar"}</small>{arquivo.erro ? <small role="alert" className={estilos.itemErro}>{arquivo.erro}</small> : null}</div>
        {arquivo.estado === "enviado" ? <span className={estilos.itemFeito}><Check size={18} {...ICONE} aria-label="Enviado" /></span> : <button type="button" className={estilos.fechar} style={{ marginTop: 0 }} aria-label={`Remover ${arquivo.arquivo.name}`} disabled={enviando} onClick={() => setFila((atuais) => atuais.filter((atual) => atual.id !== arquivo.id))}><X size={18} {...ICONE} /></button>}
      </div>)}</div>
      <input ref={input} hidden type="file" multiple accept={FORMATOS_DOCUMENTO} onChange={(evento) => { const selecionados = Array.from(evento.target.files ?? []); setFila((atuais) => [...atuais, ...selecionados.map(item)]); evento.target.value = ""; }} />
      <button type="button" className={estilos.adicionar} disabled={enviando} onClick={() => input.current?.click()}><Upload size={16} {...ICONE} />Arraste ou adicione mais arquivos<span>{FORMATOS_DOCUMENTO_LEGIVEL} · até 25 MB</span></button>
    </div>
    <footer className={estilos.rodape}>
      <FecharModal>{(fechar) => <button type="button" className={estilos.cancelar} disabled={enviando} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="button" className={estilos.primario} disabled={!pendentes.length || enviando} aria-busy={enviando || undefined} onClick={() => void enviar()}><Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Enviando…" : `Enviar ${pendentes.length === 1 ? "documento" : `${pendentes.length} documentos`}`}</button>
    </footer>
  </Modal>;
}
