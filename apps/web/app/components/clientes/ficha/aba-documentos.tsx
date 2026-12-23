"use client";

import { Download, Ellipsis, Eye, FileText, FolderOpen, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { tamanhoDocumento } from "../../../lib/documentos-lead";
import { formatarData } from "../../../lib/format";
import { MenuDeAcoes } from "../base/menu-de-acoes";
import { AnexarDocumentoModal } from "./documentos-anexar-modal";
import {
  GRUPO_DA_CATEGORIA,
  ROTULO_DA_CATEGORIA,
  arquivarDocumento,
  carregarDocumentosDoCliente,
  carregarNegociosParaEnvio,
  enderecoDoDocumento,
  formatoDoDocumento,
  totalEmBytes,
  type DocumentoDoCliente,
  type GrupoDeDocumentos,
  type NegocioDoCliente,
  type ResultadoDosDocumentos,
} from "./documentos-dados";
import { ExcluirDocumentoPopup } from "./documentos-excluir-popup";
import { VisualizarDocumentoModal } from "./documentos-visualizar-modal";
import estilos from "./documentos.module.css";
import type { PropsDaAba } from "./tipos";
import { permissoesNoCrm, podeArquivarDocumento } from "../../../lib/negocios";
import { useSessionUser } from "../../../lib/use-session-user";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** CRM / 05G · Documentos (Figma 230:77900 desktop, 230:78227 mobile). */
export function AbaDocumentos({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const [resultado, setResultado] = useState<ResultadoDosDocumentos | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [grupo, setGrupo] = useState<GrupoDeDocumentos>("todos");
  const [anexando, setAnexando] = useState(false);
  const [visualizando, setVisualizando] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<DocumentoDoCliente | null>(null);
  const [excluindoOcupado, setExcluindoOcupado] = useState(false);
  const [erroDaExclusao, setErroDaExclusao] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);

  useEffect(() => { setDialogo(raiz.current?.closest("dialog") ?? null); }, []);

  useEffect(() => {
    const controle = new AbortController();
    setResultado(null);
    void carregarDocumentosDoCliente(cliente.id, controle.signal).then((lido) => { if (!controle.signal.aborted) setResultado(lido); });
    return () => controle.abort();
  }, [cliente.id, tentativa]);

  /** Negócios para o envio; `null` enquanto procura (vem em segundo plano, a lista não espera). Se falhar, abrir a janela tenta de novo. */
  const [negocios, setNegocios] = useState<NegocioDoCliente[] | "erro" | null>(null);
  const [tentativaDosNegocios, setTentativaDosNegocios] = useState(0);
  const { usuario } = useSessionUser();
  // O documento do cliente é o do negócio: enviar e arquivar pedem a edição no Pipelines.
  const podeGravar = permissoesNoCrm(usuario?.acesso, "crm.pipelines").editar;
  const podeExcluir = (documento: DocumentoDoCliente) => podeArquivarDocumento(usuario?.acesso, usuario?.id, documento);
  useEffect(() => {
    const controle = new AbortController();
    setNegocios(null);
    void carregarNegociosParaEnvio(cliente.id, controle.signal).then((lidos) => { if (!controle.signal.aborted) setNegocios(lidos ?? "erro"); });
    return () => controle.abort();
  }, [cliente.id, tentativaDosNegocios]);
  const documentos = useMemo(() => (resultado?.tipo === "ok" ? resultado.documentos : []), [resultado]);

  useEffect(() => {
    if (!podeGravar) return;
    definirAcaoDoCabecalho({ rotulo: "Enviar documento", icone: Upload, aoClicar: () => { if (negocios === "erro") setTentativaDosNegocios((n) => n + 1); setAnexando(true); } });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho, negocios, podeGravar]);

  const contagem = useMemo(() => ({
    todos: documentos.length,
    contratos: documentos.filter((d) => GRUPO_DA_CATEGORIA[d.category] === "contratos").length,
    cliente: documentos.filter((d) => GRUPO_DA_CATEGORIA[d.category] === "cliente").length,
  }), [documentos]);
  const visiveis = documentos.filter((d) => grupo === "todos" || GRUPO_DA_CATEGORIA[d.category] === grupo);
  const aberto = documentos.find((d) => d.id === visualizando) ?? null;

  const aoAnexar = useCallback((documento: DocumentoDoCliente) => {
    setResultado((atual) => atual?.tipo === "ok" ? { ...atual, documentos: [documento, ...atual.documentos] } : atual);
  }, []);

  async function confirmarExclusao() {
    if (!excluindo || excluindoOcupado) return;
    setExcluindoOcupado(true);
    setErroDaExclusao(null);
    const resposta = await arquivarDocumento(excluindo);
    setExcluindoOcupado(false);
    if (!resposta.ok) { setErroDaExclusao(resposta.mensagem); return; }
    const id = excluindo.id;
    setResultado((atual) => atual?.tipo === "ok" ? { ...atual, documentos: atual.documentos.filter((d) => d.id !== id) } : atual);
    setExcluindo(null);
    setVisualizando(null);
  }

  const pedirExclusao = (documento: DocumentoDoCliente) => { setErroDaExclusao(null); setExcluindo(documento); };

  if (!resultado) return <div ref={raiz} className={estilos.aba} role="status" aria-label="Carregando documentos"><div className={estilos.esqueleto} /><div className={estilos.esqueleto} data-tabela /></div>;
  if (resultado.tipo === "sem_acesso") return <Vazio raiz={raiz} titulo="Documentos indisponíveis" texto="Seu perfil não tem acesso aos documentos dos negócios." />;
  if (resultado.tipo === "erro") {
    return <Vazio raiz={raiz} titulo="Não foi possível carregar" texto={resultado.mensagem}>
      <button type="button" className={estilos.tentar} onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</button>
    </Vazio>;
  }

  return (
    <div ref={raiz} className={estilos.aba}>
      {documentos.length === 0 ? <div className={estilos.vazio}>
        <span className={estilos.iconeQuadrado} data-grande aria-hidden="true"><FolderOpen size={22} {...ICONE} /></span>
        <h3>Nenhum documento</h3>
        <p>Os documentos deste cliente aparecem aqui.</p>
      </div> : <>
        <div className={estilos.cabecalho}>
          <div className={estilos.titulo}>
            <h3>{documentos.length === 1 ? "1 documento" : `${documentos.length} documentos`}</h3>
            <p className={estilos.resumo}>{totalEmBytes(documentos)} no total<i aria-hidden="true" /><b aria-hidden="true" /><span>— aguardando assinatura</span></p>
          </div>
          <div className={estilos.filtro} role="group" aria-label="Filtrar documentos">
            {([
              ["todos", "Todos", "Todos"],
              ["contratos", "Contratos e propostas", "Contratos"],
              ["cliente", "Documentos do cliente", "Cliente"],
            ] as const).map(([chave, longo, curto]) => (
              <button key={chave} type="button" className={estilos.opcao} aria-pressed={grupo === chave} aria-label={`${longo}: ${contagem[chave]}`} onClick={() => setGrupo(chave)}>
                <span><span className={estilos.rotuloLongo}>{longo}</span><span className={estilos.rotuloCurto}>{curto}</span></span>
                <span aria-hidden="true">{contagem[chave]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={estilos.tabela}>
          <div className={estilos.cabecalhoDaTabela} aria-hidden="true"><span>Documento</span><span>Categoria</span><span>Data</span><span>Situação</span><span /></div>
          {visiveis.length === 0 ? <p className={estilos.vazioDoFiltro}>Nenhum documento neste grupo.</p> : <ul className={estilos.linhas}>
            {visiveis.map((d) => {
              const enviadoPor = d.uploadedBy?.name;
              const formato = formatoDoDocumento(d.detectedMime);
              return <li key={d.id} className={estilos.linha}>
                <div className={estilos.documento}>
                  <span className={estilos.iconeQuadrado} aria-hidden="true"><FileText size={16} {...ICONE} /></span>
                  <div className={estilos.textoDoDocumento}>
                    <button type="button" className={estilos.abrir} title={d.originalName} onClick={() => setVisualizando(d.id)}>{d.originalName}</button>
                    <span className={estilos.meta}>{[formato, tamanhoDocumento(d.sizeBytes), enviadoPor].filter(Boolean).join(" · ")}</span>
                    <span className={estilos.metaMobile}>{ROTULO_DA_CATEGORIA[d.category]} · {formatarData(d.createdAt)}</span>
                    <span className={estilos.metaMobile}>{[tamanhoDocumento(d.sizeBytes), enviadoPor].filter(Boolean).join(" · ")}</span>
                  </div>
                </div>
                <span className={estilos.categoria}>{ROTULO_DA_CATEGORIA[d.category]}</span>
                <span className={estilos.data}>{formatarData(d.createdAt)}</span>
                <span className={estilos.situacao}>—</span>
                <div className={estilos.acoes}>
                  <button type="button" className={estilos.acao} aria-label={`Visualizar ${d.originalName}`} onClick={() => setVisualizando(d.id)}><Eye size={16} {...ICONE} /></button>
                  <a className={estilos.acao} href={enderecoDoDocumento(d, "download")} download={d.originalName} aria-label={`Baixar ${d.originalName}`}><Download size={16} {...ICONE} /></a>
                  {podeExcluir(d) ? <button type="button" className={`${estilos.acao} ${estilos.excluir}`} aria-label={`Excluir ${d.originalName}`} onClick={() => pedirExclusao(d)}><Trash2 size={16} {...ICONE} /></button> : null}
                </div>
                <MenuDeAcoes
                  rotulo={`Ações de ${d.originalName}`}
                  container={dialogo}
                  gatilho={<button type="button" className={estilos.maisAcoes} aria-label={`Mais ações de ${d.originalName}`}><Ellipsis size={18} {...ICONE} /></button>}
                  itens={[
                    { rotulo: "Visualizar", icone: Eye, aoEscolher: () => setVisualizando(d.id) },
                    { rotulo: "Baixar", icone: Download, aoEscolher: () => { const a = document.createElement("a"); a.href = enderecoDoDocumento(d, "download"); a.download = d.originalName; a.click(); } },
                    ...(podeExcluir(d) ? [{ rotulo: "Excluir", icone: Trash2, aoEscolher: () => pedirExclusao(d), perigo: true, divisorAntes: true }] : []),
                  ]}
                />
              </li>;
            })}
          </ul>}
        </div>
      </>}

      {anexando ? <AnexarDocumentoModal negocios={negocios} aoAnexar={aoAnexar} aoFechar={() => setAnexando(false)} /> : null}
      {aberto ? <VisualizarDocumentoModal documento={aberto} aoExcluir={podeExcluir(aberto) ? () => pedirExclusao(aberto) : undefined} aoFechar={() => setVisualizando(null)} /> : null}
      {excluindo ? <ExcluirDocumentoPopup documento={excluindo} ocupado={excluindoOcupado} erro={erroDaExclusao} aoVoltar={() => setExcluindo(null)} aoConfirmar={() => void confirmarExclusao()} /> : null}
    </div>
  );
}

function Vazio({ raiz, titulo, texto, children }: { raiz: React.RefObject<HTMLDivElement | null>; titulo: string; texto: string; children?: React.ReactNode }) {
  return <div ref={raiz} className={estilos.aba}><div className={estilos.vazio}>
    <span className={estilos.iconeQuadrado} data-grande aria-hidden="true"><FolderOpen size={22} {...ICONE} /></span>
    <h3>{titulo}</h3>
    <p>{texto}</p>
    {children}
  </div></div>;
}
