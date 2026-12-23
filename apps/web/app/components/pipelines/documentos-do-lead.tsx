"use client";

import { leadDocumentSchema, listLeadDocumentsResponseSchema, type LeadDocument, type LeadDocumentCategory } from "@plugga/shared";
import { Archive, Download, Ellipsis, Eye, FileImage, FileText, FolderOpen, Pencil, Save, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { enviar } from "../../lib/clientes";
import { CATEGORIAS_DOCUMENTOS, FORMATOS_DOCUMENTO, tamanhoDocumento } from "../../lib/documentos-lead";
import { formatarData } from "../../lib/format";
import { FecharModal, Modal } from "../modal";
import { CaixaDeTexto, CampoDaFicha, SeletorDaFicha } from "./campos-da-ficha";
import { EnvioDocumentosModal } from "./envio-documentos-modal";
import { OPCOES_CATEGORIAS_DOCUMENTOS } from "./opcoes-categorias-documentos";
import { VisualizacaoDocumentoModal } from "./visualizacao-documento-modal";
import estilos from "./documentos-da-ficha.module.css";
import modal from "./modal-da-ficha.module.css";
import { podeArquivarDocumento } from "../../lib/negocios";
import { useSessionUser } from "../../lib/use-session-user";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
type Edicao = { id: string; nome: string; categoria: LeadDocumentCategory };
const OPCOES_FILTRO = [{ valor: "todos", rotulo: "Todas as categorias", icone: FolderOpen }, ...OPCOES_CATEGORIAS_DOCUMENTOS];

function formatoDoArquivo(documento: LeadDocument): string {
  if (documento.detectedMime === "application/pdf") return "PDF";
  if (documento.detectedMime.startsWith("image/")) return "Imagem";
  return documento.detectedMime.includes("wordprocessingml") ? "DOCX" : "XLSX";
}

/** Menu ⋯ do documento no mobile (no desktop ficam os três botões). */
function MenuDoDocumento({ documento, leadId, desabilitado, aoVer, aoEditar, aoArquivar }: {
  documento: LeadDocument; leadId: string; desabilitado: boolean; aoVer: () => void; aoEditar?: () => void; aoArquivar?: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const escolher = (acao: () => void) => () => { setAberto(false); acao(); };
  return <div className={estilos.menuAncora}
    onBlur={(evento) => { if (!evento.currentTarget.contains(evento.relatedTarget)) setAberto(false); }}
    onKeyDown={(evento) => { if (evento.key === "Escape" && aberto) { evento.preventDefault(); evento.stopPropagation(); setAberto(false); botao.current?.focus(); } }}>
    <button ref={botao} type="button" className={estilos.botaoVidro} disabled={desabilitado} aria-label={`Ações de ${documento.originalName}`} aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((valor) => !valor)}><Ellipsis size={18} {...ICONE} /></button>
    {aberto ? <div className={estilos.menu} role="menu" aria-label={`Ações de ${documento.originalName}`}>
      <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(aoVer)}><Eye size={16} {...ICONE} />Visualizar</button>
      <a role="menuitem" className={estilos.menuItem} href={`/api/leads/${leadId}/documentos/${documento.id}/download`} download={documento.originalName} onClick={() => setAberto(false)}><Download size={16} {...ICONE} />Baixar</a>
      {aoEditar ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(aoEditar)}><Pencil size={16} {...ICONE} />Editar</button> : null}
      {aoArquivar ? <button type="button" role="menuitem" className={`${estilos.menuItem} ${estilos.menuPerigo}`} onClick={escolher(aoArquivar)}><Archive size={16} {...ICONE} />Arquivar</button> : null}
    </div> : null}
  </div>;
}

/** Modal · Editar documento (Figma 03G 234:136776). */
function EdicaoDocumentoModal({ documento, edicao, aoAlterar, ocupado, erro, aoSalvar, aoFechar }: {
  documento: LeadDocument; edicao: Edicao; aoAlterar: (edicao: Edicao) => void; ocupado: boolean; erro: string | null; aoSalvar: () => void; aoFechar: () => void;
}) {
  const id = useId();
  return <Modal rotulo="Editar documento" aoFechar={() => { if (!ocupado) aoFechar(); }} saidaAnimada={false} className={modal.dialogo}>
    <header className={modal.cabecalho}>
      <span className={modal.icone} aria-hidden="true"><Pencil size={22} {...ICONE} /></span>
      <div className={modal.titulo}><h2>Editar documento</h2><p>Edite o nome e a categoria.</p></div>
      <FecharModal>{(fechar) => <button type="button" className={modal.fechar} aria-label="Fechar" disabled={ocupado} onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
    </header>
    <form className={modal.corpo} onSubmit={(evento) => { evento.preventDefault(); aoSalvar(); }}>
      <div className={modal.arquivo}>
        <span className={modal.arquivoIcone}><FileText size={18} {...ICONE} /></span>
        <div className={modal.arquivoTexto}><strong>{documento.originalName}</strong><small>{formatoDoArquivo(documento)} · {tamanhoDocumento(documento.sizeBytes)} · Enviado em {formatarData(documento.createdAt).slice(0, 5)}{documento.uploadedBy ? ` por ${documento.uploadedBy.name}` : ""}</small></div>
      </div>
      {erro ? <p role="alert" className={modal.erro}>{erro}</p> : null}
      <CampoDaFicha id={`${id}-nome`} rotulo="Nome do documento">
        <CaixaDeTexto id={`${id}-nome`} icone={FileText} value={edicao.nome} maxLength={200} required disabled={ocupado} onChange={(evento) => aoAlterar({ ...edicao, nome: evento.target.value })} />
      </CampoDaFicha>
      <CampoDaFicha id={`${id}-categoria`} rotulo="Categoria do documento">
        <SeletorDaFicha id={`${id}-categoria`} valor={edicao.categoria} aoMudar={(valor) => aoAlterar({ ...edicao, categoria: valor as LeadDocumentCategory })} icone={FolderOpen} iconeFixo desabilitado={ocupado} opcoes={OPCOES_CATEGORIAS_DOCUMENTOS} />
      </CampoDaFicha>
      <button type="submit" hidden />
    </form>
    <footer className={modal.rodape}>
      <FecharModal>{(fechar) => <button type="button" className={modal.cancelar} disabled={ocupado} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="button" className={modal.primario} disabled={ocupado || !edicao.nome.trim()} aria-busy={ocupado || undefined} onClick={aoSalvar}><Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{ocupado ? "Salvando…" : "Salvar documento"}</button>
    </footer>
  </Modal>;
}

/** Modal · Arquivar documento (Figma 03G 234:137372). */
function ArquivarDocumentoModal({ documento, ocupado, erro, aoConfirmar, aoFechar }: { documento: LeadDocument; ocupado: boolean; erro: string | null; aoConfirmar: () => void; aoFechar: () => void }) {
  return <Modal rotulo="Arquivar documento?" aoFechar={() => { if (!ocupado) aoFechar(); }} saidaAnimada={false} className={`${modal.dialogo} ${modal.estreito}`}>
    <header className={modal.cabecalho}>
      <span className={modal.icone} aria-hidden="true"><Archive size={22} {...ICONE} /></span>
      <div className={modal.titulo}><h2>Arquivar documento?</h2><p>O documento sai da lista ativa do lead.</p></div>
      <FecharModal>{(fechar) => <button type="button" className={modal.fechar} aria-label="Fechar" disabled={ocupado} onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
    </header>
    <div className={modal.corpo}>
      <div className={modal.arquivo}>
        <span className={modal.arquivoIcone} style={{ width: 40, height: 40 }}><FileText size={18} {...ICONE} /></span>
        <div className={modal.arquivoTexto}><strong>{documento.originalName}</strong><small>{CATEGORIAS_DOCUMENTOS[documento.category]} · {tamanhoDocumento(documento.sizeBytes)}</small></div>
      </div>
      <p className={modal.efeito}>O arquivo e o histórico ficam guardados.</p>
      {erro ? <p role="alert" className={modal.erro}>{erro}</p> : null}
    </div>
    <footer className={modal.rodape}>
      <FecharModal>{(fechar) => <button type="button" ref={(elemento) => elemento?.setAttribute("autofocus", "")} className={modal.cancelar} disabled={ocupado} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="button" className={modal.primario} disabled={ocupado} aria-busy={ocupado || undefined} onClick={aoConfirmar}><Archive size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{ocupado ? "Arquivando…" : "Arquivar documento"}</button>
    </footer>
  </Modal>;
}

export function DocumentosDoLead({ id, ativo, aoRascunho, aoOcupar, aoAtualizar, podeEditar }: {
  podeEditar: boolean; id: string; ativo: boolean; aoRascunho: (valor: boolean) => void; aoOcupar: (valor: boolean) => void; aoAtualizar: () => void;
}) {
  const [documentos, setDocumentos] = useState<LeadDocument[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("todos");
  const [arquivos, setArquivos] = useState<File[] | null>(null);
  const [filaSuja, setFilaSuja] = useState(false);
  const [visualizando, setVisualizando] = useState<LeadDocument | null>(null);
  const { usuario } = useSessionUser();
  // Editar no Pipelines não basta para arquivar: a API pede quem enviou ou a gestão.
  const podeExcluir = (documento: LeadDocument) => podeEditar && podeArquivarDocumento(usuario?.acesso, usuario?.id, documento);
  const [excluindo, setExcluindo] = useState<LeadDocument | null>(null);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erroEdicao, setErroEdicao] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const arrastos = useRef(0);
  const emOperacao = useRef(false);
  const idFiltro = useId();
  useEffect(() => { aoRascunho(filaSuja || !!edicao); }, [filaSuja, edicao, aoRascunho]);
  useEffect(() => { aoOcupar(ocupado); }, [ocupado, aoOcupar]);

  const carregar = useCallback(async (signal?: AbortSignal) => {
    setCarregando(true); setErro(null);
    const resposta = await enviar<unknown>(`/api/leads/${id}/documentos`, "GET");
    if (signal?.aborted) return;
    setCarregando(false);
    if (!resposta.ok) { setErro(resposta.erro.mensagem); return; }
    const lista = listLeadDocumentsResponseSchema.safeParse(resposta.dados);
    if (!lista.success || lista.data.documents.some((item) => item.dealId !== id)) { setErro("Não foi possível interpretar a lista de documentos."); return; }
    setDocumentos(lista.data.documents.filter((item) => !item.archivedAt)); setCarregado(true);
  }, [id]);
  useEffect(() => {
    if (!ativo || carregado) return;
    const controller = new AbortController(); void carregar(controller.signal);
    return () => controller.abort();
  }, [ativo, carregado, carregar]);
  function aplicar(documento: LeadDocument, mensagem: string) {
    setDocumentos((atuais) => documento.archivedAt ? atuais.filter((item) => item.id !== documento.id) : [documento, ...atuais.filter((item) => item.id !== documento.id)]);
    setSucesso(mensagem); aoAtualizar();
  }
  function selecionar(selecionados: File[]) { if (podeEditar && selecionados.length && !ocupado && !edicao) { setSucesso(null); setArquivos(selecionados); } }
  async function salvarDocumento() {
    if (!edicao || emOperacao.current || !edicao.nome.trim()) return;
    emOperacao.current = true; setOcupado(true); setErroEdicao(null);
    const resposta = await enviar<unknown>(`/api/leads/${id}/documentos/${edicao.id}`, "PATCH", { originalName: edicao.nome.trim(), category: edicao.categoria });
    emOperacao.current = false; setOcupado(false);
    if (!resposta.ok) { setErroEdicao(resposta.erro.mensagem); return; }
    const resultado = leadDocumentSchema.safeParse(resposta.dados);
    if (!resultado.success) { setErroEdicao("Resposta incompleta. Atualize a lista para conferir o documento."); return; }
    aplicar(resultado.data, "Documento atualizado."); setEdicao(null);
  }
  async function excluirDocumento() {
    if (!excluindo || emOperacao.current) return;
    emOperacao.current = true; setOcupado(true); setErroExclusao(null);
    const resposta = await enviar<unknown>(`/api/leads/${id}/documentos/${excluindo.id}/arquivar`, "POST", {});
    emOperacao.current = false; setOcupado(false);
    if (!resposta.ok) { setErroExclusao(resposta.erro.mensagem); return; }
    const resultado = leadDocumentSchema.safeParse(resposta.dados);
    if (!resultado.success || !resultado.data.archivedAt || resultado.data.id !== excluindo.id) { setErroExclusao("Não foi possível confirmar o arquivamento. Atualize a lista para conferir o documento."); return; }
    aplicar(resultado.data, "Documento arquivado."); setExcluindo(null);
  }
  const visiveis = documentos.filter((item) => filtro === "todos" || item.category === filtro);
  const vazio = carregado && !documentos.length;
  const abrirSelecao = () => input.current?.click();
  const documentoEmEdicao = edicao ? documentos.find((item) => item.id === edicao.id) : null;
  const soltar = !podeEditar ? {} : {
    onDragEnter: (evento: React.DragEvent) => { evento.preventDefault(); if (!ocupado && !edicao) { arrastos.current++; setArrastando(true); } },
    onDragOver: (evento: React.DragEvent) => { evento.preventDefault(); evento.dataTransfer.dropEffect = ocupado || edicao ? "none" : "copy"; },
    onDragLeave: (evento: React.DragEvent) => { evento.preventDefault(); arrastos.current = Math.max(0, arrastos.current - 1); if (!arrastos.current) setArrastando(false); },
    onDrop: (evento: React.DragEvent) => { evento.preventDefault(); arrastos.current = 0; setArrastando(false); selecionar(Array.from(evento.dataTransfer.files)); },
  };
  return <div ref={raiz} className={estilos.documentos} {...soltar}>
    <input ref={input} hidden type="file" multiple accept={FORMATOS_DOCUMENTO} onChange={(evento) => { selecionar(Array.from(evento.target.files ?? [])); evento.target.value = ""; }} />
    {erro ? <div role="alert" className={estilos.erro}>{erro} <button type="button" className={estilos.botaoSecundario} disabled={ocupado || carregando} onClick={() => void carregar()}>Atualizar documentos</button></div> : null}
    {vazio ? <div className={estilos.vazio} data-dropzone="documentos">
      <span className={estilos.vazioIcone} aria-hidden="true"><FolderOpen size={20} {...ICONE} /></span>
      <div className={estilos.vazioTexto}><h3>Nenhum documento enviado</h3>{podeEditar ? <p>{arrastando ? "Solte os arquivos aqui." : "Envie aqui os arquivos relacionados a este lead."}</p> : null}</div>
      {podeEditar ? <button type="button" className={estilos.botaoPrimario} disabled={ocupado} onClick={abrirSelecao}><Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Enviar documentos</button> : null}
    </div> : carregado ? <>
      <header className={estilos.cabecalho}>
        <div className={estilos.cabecalhoTexto}><h3>Documentos do lead</h3><p>{documentos.length} {documentos.length === 1 ? "arquivo deste atendimento" : "arquivos deste atendimento"}, no mesmo lugar.</p></div>
        {podeEditar ? <button type="button" className={`${estilos.botaoPrimario} ${estilos.botaoMobile} ${estilos.soMobile}`} disabled={ocupado || !!edicao} onClick={abrirSelecao}><Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Enviar documentos</button> : null}
        <span className={estilos.rotuloLista}>{filtro === "todos" ? "Todos os documentos" : CATEGORIAS_DOCUMENTOS[filtro as LeadDocumentCategory]}</span>
        <SeletorDaFicha id={idFiltro} valor={filtro} aoMudar={setFiltro} icone={FolderOpen} iconeFixo compacto rotuloAcessivel="Filtrar documentos" opcoes={OPCOES_FILTRO} />
      </header>
      {podeEditar ? <div className={`${estilos.areaEnvio} ${arrastando ? estilos.areaAtiva : ""}`} data-dropzone="documentos">
        <span className={estilos.areaIcone} aria-hidden="true"><Upload size={18} {...ICONE} /></span>
        <div className={estilos.areaTexto}><strong>{arrastando ? "Solte os arquivos aqui" : "Arraste seus documentos para cá"}</strong><span>PDF, imagens, DOCX e XLSX · até 25 MB por arquivo</span></div>
        <button type="button" className={estilos.botaoSecundario} disabled={ocupado || !!edicao} onClick={abrirSelecao}><FolderOpen size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Selecionar arquivos</button>
      </div> : null}
      {sucesso ? <p role="status" className="sr-only">{sucesso}</p> : null}
      <div className={estilos.lista}>
        {!visiveis.length ? <p className={estilos.semResultado}>Nenhum documento nesta categoria.</p> : null}
        {visiveis.map((documento) => <article className={estilos.linha} key={documento.id} aria-label={`Documento ${documento.originalName}`}>
          <span className={estilos.arquivoIcone}>{documento.detectedMime.startsWith("image/") ? <FileImage size={18} {...ICONE} /> : <FileText size={18} {...ICONE} />}</span>
          <div className={estilos.dados}>
            <button type="button" className={estilos.nome} onClick={() => setVisualizando(documento)}>{documento.originalName}</button>
            <div className={estilos.meta}><span className={estilos.selo}>{CATEGORIAS_DOCUMENTOS[documento.category]}</span><span>{tamanhoDocumento(documento.sizeBytes)} · {formatarData(documento.createdAt)}</span></div>
          </div>
          <div className={estilos.acoes}>
            <button type="button" className={estilos.botaoVidro} aria-label={`Visualizar ${documento.originalName}`} disabled={ocupado || !!edicao} onClick={() => setVisualizando(documento)}><Eye size={18} {...ICONE} /></button>
            {podeExcluir(documento) ? <button type="button" className={estilos.botaoVidro} aria-label={`Arquivar ${documento.originalName}`} disabled={ocupado || !!edicao} onClick={() => { setErroExclusao(null); setExcluindo(documento); }}><Trash2 size={18} {...ICONE} /></button> : null}
            <a className={estilos.botaoVidro} href={`/api/leads/${id}/documentos/${documento.id}/download`} download={documento.originalName} aria-label={`Baixar ${documento.originalName}`}><Download size={18} {...ICONE} /></a>
            <MenuDoDocumento documento={documento} leadId={id} desabilitado={ocupado || !!edicao} aoVer={() => setVisualizando(documento)} aoEditar={podeEditar ? () => setEdicao({ id: documento.id, nome: documento.originalName, categoria: documento.category }) : undefined} aoArquivar={podeExcluir(documento) ? () => { setErroExclusao(null); setExcluindo(documento); } : undefined} />
          </div>
        </article>)}
      </div>
    </> : null}
    {arquivos ? createPortal(<EnvioDocumentosModal leadId={id} arquivos={arquivos} aoFechar={() => setArquivos(null)} aoEnviar={(documento) => aplicar(documento, "Documento enviado.")} aoRascunho={setFilaSuja} aoOcupar={setOcupado} />, document.body) : null}
    {visualizando ? createPortal(<VisualizacaoDocumentoModal key={visualizando.id} leadId={id} documento={visualizando} aoFechar={() => setVisualizando(null)} aoEditar={podeEditar ? () => { setEdicao({ id: visualizando.id, nome: visualizando.originalName, categoria: visualizando.category }); setVisualizando(null); } : undefined} />, document.body) : null}
    {edicao && documentoEmEdicao ? createPortal(<EdicaoDocumentoModal documento={documentoEmEdicao} edicao={edicao} aoAlterar={setEdicao} ocupado={ocupado} erro={erroEdicao} aoSalvar={() => void salvarDocumento()} aoFechar={() => { setEdicao(null); setErroEdicao(null); }} />, document.body) : null}
    {excluindo ? createPortal(<ArquivarDocumentoModal documento={excluindo} ocupado={ocupado} erro={erroExclusao} aoConfirmar={() => void excluirDocumento()} aoFechar={() => setExcluindo(null)} />, document.body) : null}
  </div>;
}
