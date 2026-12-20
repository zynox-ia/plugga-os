"use client";

import type { Activity, DealDetail, LeadProposal, LeadProposalContent, LeadProposalTemplate } from "@plugga/shared";
import { Calendar, CheckCircle2, ClipboardList, Download, Eye, FileText, Pencil, Plus, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { carregarModelos, carregarPropostas, caminhoPropostas, codigoProposta, FalhaProposta, gerarProposta, salvarProposta } from "../../lib/propostas-lead";
import { formatarData, formatarDiaMes } from "../../lib/format";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { EditorPropostaModal, ModelosDePropostaModal, VisualizacaoPropostaModal } from "./proposta-dialogos";
import { CotacoesPropostaModal } from "./cotacoes-proposta-modal";
import { CriarVisitaSolarModal } from "./criar-visita-solar-modal";
import { RevisaoPropostaModal } from "./revisao-proposta-modal";
import styles from "./propostas-do-lead.module.css";

const FORMATO_MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 });
const FORMATO_MOEDA_CENTAVOS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** R$ 386.000 (sem centavos quando o valor é inteiro, como no Figma). */
function moeda(valor: string) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return "—";
  return (Number.isInteger(numero) ? FORMATO_MOEDA : FORMATO_MOEDA_CENTAVOS).format(numero).replace(/\u00a0/g, " ");
}
const anoAtual = () => formatarData(new Date()).slice(-4);
/** 14/12 no ano corrente; com o ano nos demais. */
function diaCurto(data: string | Date) {
  const completa = formatarData(data);
  return completa.slice(-4) === anoAtual() ? formatarDiaMes(data) : completa;
}
const atualizadaEm = (data: string) => formatarData(data) === formatarData(new Date()) ? "hoje" : `em ${diaCurto(data)}`;
/** `validUntil` é uma data civil (AAAA-MM-DD): sem fuso, só reordena. */
function validade(data: string) {
  const [ano, mes, dia] = data.split("-");
  return ano === anoAtual() ? `${dia}/${mes}` : `${dia}/${mes}/${ano}`;
}

type Sessao = { atual: LeadProposal | null; templateId: string; templateName: string; conteudo: LeadProposalContent; inicio: string };
type Props = { negocio: DealDetail; ativo: boolean; naPropostaSolar: boolean; visitaCancelada?: { proposalId: string; projectId: string } | null; atividadeProposta?: Activity; aoVisitaCriada: () => void; aoRascunho: (valor: boolean) => void; aoOcupar: (valor: boolean) => void; aoGerar: () => void };

export function PropostasDoLead({ negocio, ativo, naPropostaSolar, visitaCancelada, atividadeProposta, aoVisitaCriada, aoRascunho, aoOcupar, aoGerar }: Props) {
  const [propostas, setPropostas] = useState<LeadProposal[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [erroEditor, setErroEditor] = useState<string | null>(null);
  const [bloqueado, setBloqueado] = useState(false);
  const [sucesso, setSucesso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [modelos, setModelos] = useState<LeadProposalTemplate[]>([]);
  const [selecionado, setSelecionado] = useState("");
  const [modo, setModo] = useState<"modelos" | "editor" | null>(null);
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [visualizando, setVisualizando] = useState<{ proposta: LeadProposal; voltar: boolean } | null>(null);
  const [saida, setSaida] = useState<{ executar: () => void } | null>(null);
  const [visita, setVisita] = useState<{ proposta: LeadProposal; etapa: "resumo" | "agendar" } | null>(null);
  const [revisando, setRevisando] = useState<LeadProposal | null>(null);
  const alterado = !!sessao && JSON.stringify(sessao.conteudo) !== sessao.inicio;
  useEffect(() => { aoRascunho(alterado); return () => aoRascunho(false); }, [alterado, aoRascunho]);
  useEffect(() => { aoOcupar(ocupado || !!visita); return () => aoOcupar(false); }, [ocupado, visita, aoOcupar]);
  useEffect(() => {
    if (!ativo || carregado) return;
    const controller = new AbortController();
    setErroLista(null);
    void carregarPropostas(negocio.id, controller.signal).then((lista) => {
      if (!controller.signal.aborted) { setPropostas(lista); setCarregado(true); }
    }).catch((erro: Error) => { if (!controller.signal.aborted) setErroLista(erro.message); });
    return () => controller.abort();
  }, [ativo, carregado, negocio.id, tentativa]);

  const guardar = useCallback((proposta: LeadProposal) => {
    setPropostas((lista) => [proposta, ...lista.filter((item) => item.id !== proposta.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    setSessao({ atual: proposta, templateId: proposta.templateId, templateName: proposta.templateName, conteudo: { ...proposta.content }, inicio: JSON.stringify(proposta.content) });
  }, []);
  function pedirSaida(executar: () => void) {
    if (ocupado) return;
    if (alterado) setSaida({ executar }); else executar();
  }
  function fechar() { pedirSaida(() => { setModo(null); setSessao(null); setErroEditor(null); setBloqueado(false); }); }
  async function nova() {
    if (ocupado) return;
    setOcupado(true); setErroLista(null); setSucesso("");
    try {
      const lista = await carregarModelos(negocio.id);
      if (!lista.length) throw new Error("Nenhum modelo disponível para este lead.");
      setModelos(lista); setSelecionado(lista[0]!.id); setSessao(null); setModo("modelos"); setErroEditor(null); setBloqueado(false);
    } catch (erro) { setErroLista(erro instanceof Error ? erro.message : "Não foi possível carregar os modelos."); }
    finally { setOcupado(false); }
  }
  function escolher() {
    const modelo = modelos.find((item) => item.id === selecionado);
    if (!modelo) return;
    setSessao({ atual: null, templateId: modelo.id, templateName: modelo.name, conteudo: { ...modelo.defaults }, inicio: JSON.stringify(modelo.defaults) }); setModo("editor");
  }
  function editar(proposta: LeadProposal) { guardar(proposta); setErroEditor(null); setBloqueado(false); setVisualizando(null); setModo("editor"); setSucesso(""); }
  async function acao(valor: "salvar" | "preview" | "gerar") {
    if (!sessao || ocupado || bloqueado) return;
    setOcupado(true); setErroEditor(null); setSucesso("");
    try {
      let atual = sessao.atual;
      if (!atual || alterado) {
        atual = await salvarProposta(negocio.id, sessao.templateId, sessao.conteudo, atual);
        guardar(atual);
      }
      if (valor === "gerar") {
        if (atual.status !== "generated") {
          atual = await gerarProposta(negocio.id, atual);
          guardar(atual); aoGerar(); setSucesso("PDF gerado e adicionado aos documentos do lead.");
        }
        setModo(null); setSessao(null); setVisualizando({ proposta: atual, voltar: false });
      } else if (valor === "preview") { setVisualizando({ proposta: atual, voltar: true }); }
      else { setModo(null); setSessao(null); setSucesso("Proposta salva."); }
    } catch (erro) {
      setErroEditor(erro instanceof Error ? erro.message : "Não foi possível salvar a proposta. Seu texto foi preservado.");
      setBloqueado(erro instanceof FalhaProposta && (erro.conflito || erro.incerta));
    } finally { setOcupado(false); }
  }
  async function recarregarAtual() {
    if (ocupado) return;
    pedirSaida(() => { void (async () => {
      setOcupado(true);
      try {
        const lista = await carregarPropostas(negocio.id); setPropostas(lista);
        const atual = lista.find((item) => item.id === sessao?.atual?.id);
        if (atual) editar(atual); else { setModo(null); setSessao(null); setErroEditor(null); setBloqueado(false); }
      } catch (erro) { setErroEditor(erro instanceof Error ? erro.message : "Não foi possível carregar a proposta."); }
      finally { setOcupado(false); }
    })(); });
  }

  const geradas = propostas.filter((proposta) => proposta.status === "generated").length;
  const rascunhos = propostas.length - geradas;
  const resumo = `${propostas.length} ${propostas.length === 1 ? "proposta" : "propostas"} · ${[geradas ? `${geradas} ${geradas === 1 ? "gerada" : "geradas"}` : "", rascunhos ? `${rascunhos} em rascunho` : ""].filter(Boolean).join(" e ")}.`;
  const botaoGerar = <button type="button" className={styles.botaoPrimario} aria-busy={ocupado && !modo ? true : undefined} disabled={!carregado || ocupado} onClick={() => void nova()}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Gerar proposta</button>;
  return <div className={styles.propostas}>
    {carregado && propostas.length ? <div className={styles.cabecalho}><div className={styles.cabecalhoTexto}><h3>Propostas comerciais</h3><p>{resumo}</p></div>{botaoGerar}</div> : null}
    {erroLista ? <div role="alert" className={`${styles.aviso} ${styles.avisoErro}`}><p>{erroLista}</p><button type="button" className={styles.botaoSecundario} onClick={() => { setCarregado(false); setTentativa((valor) => valor + 1); }}>Tentar novamente</button></div> : null}
    {sucesso ? <p role="status" className={styles.sucesso}><CheckCircle2 size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{sucesso}</p> : null}
    {visitaCancelada && carregado ? <div className={styles.aviso} role="status"><p>A OS anterior foi cancelada. Solicite uma nova visita para este atendimento.</p>{propostas.find((proposta) => proposta.id === visitaCancelada.proposalId) ? <button type="button" className={styles.botaoSecundario} onClick={() => { const proposta = propostas.find((item) => item.id === visitaCancelada.proposalId); if (proposta) setVisita({ proposta, etapa: "resumo" }); }}><Calendar size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Solicitar nova visita</button> : null}</div> : null}
    {!carregado && !erroLista ? <div className={styles.carregando} role="status" aria-label="Carregando propostas" /> : null}
    {carregado && !propostas.length ? <div className={styles.vazio}>
      <span className={styles.vazioIcone} aria-hidden="true"><FileText size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <div className={styles.vazioTexto}><h4>Nenhuma proposta criada</h4><p>Gere a primeira proposta comercial deste lead.</p></div>
      {botaoGerar}
    </div> : null}
    {propostas.length ? <div className={styles.tabela}>
      <div className={`${styles.tabelaTopo} ${naPropostaSolar ? styles.tabelaTopoSolar : ""}`} aria-hidden="true"><span>Proposta</span><span>Código</span><span>Investimento</span><span>Situação</span><span>Ações</span></div>
      <div role="list" aria-label="Propostas comerciais" className={styles.lista}>{propostas.map((proposta) => {
        const titulo = proposta.content.title;
        const gerada = proposta.status === "generated";
        const observacao = proposta.preservedByVisit ? "Histórico da visita" : proposta.visitReview ? "Revisão após visita" : "";
        return <article key={proposta.id} role="listitem" aria-label={titulo} className={`${styles.linha} ${naPropostaSolar ? styles.linhaSolar : ""}`}>
          <div className={styles.identidade}>
            <span className={styles.iconeProposta} aria-hidden="true"><ClipboardList size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <div className={styles.identidadeTexto}>
              <button type="button" className={styles.nome} title={titulo} onClick={() => setVisualizando({ proposta, voltar: false })}>{titulo}</button>
              <span className={styles.detalhe}>{proposta.templateName} · Atualizada {atualizadaEm(proposta.updatedAt)}</span>
            </div>
          </div>
          <div className={styles.rodape}>
            <div className={styles.rodapeSituacao}>
              <span className={styles.codigo}>{codigoProposta(proposta)} · {proposta.version ? `v${proposta.version}` : "Nova"}{observacao ? <small>{observacao}</small> : null}</span>
              <span className={styles.situacao}><span className={`${styles.selo} ${gerada ? styles.seloGerada : ""}`}>{gerada ? "Gerada" : "Rascunho"}</span></span>
            </div>
            <div className={styles.rodapeAcoes}>
              <div className={styles.investimento}>
                {proposta.content.amount ? <span className={styles.valor}>{moeda(proposta.content.amount)}</span> : <span className={`${styles.valor} ${styles.semValor}`}>Valor a definir</span>}
                <span className={styles.validade}>Válida até {validade(proposta.content.validUntil)}</span>
              </div>
              <div className={styles.acoes}>
                {naPropostaSolar && !proposta.preservedByVisit && (!visitaCancelada || visitaCancelada.proposalId === proposta.id) ? <button type="button" className={styles.botaoIcone} aria-label={`Solicitar visita para ${titulo}`} onClick={() => setVisita({ proposta, etapa: "resumo" })}><Calendar size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
                <button type="button" className={styles.botaoIcone} aria-label={`Visualizar ${titulo}`} onClick={() => setVisualizando({ proposta, voltar: false })}><Eye size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
                {!proposta.preservedByVisit ? <button type="button" className={styles.botaoIcone} aria-label={`${proposta.visitReview ? "Revisar" : "Editar"} ${titulo}`} onClick={() => proposta.visitReview ? setRevisando(proposta) : editar(proposta)}><Pencil size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
                <a className={styles.botaoIcone} href={`${caminhoPropostas(negocio.id)}/${proposta.id}/download`} download aria-label={`Baixar ${titulo}`}><Download size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></a>
              </div>
            </div>
          </div>
        </article>;
      })}</div>
    </div> : null}
    {propostas.length ? <p className={styles.nota}><ShieldCheck size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Os PDFs gerados também ficam na aba Documentos.</p> : null}
    {modo === "modelos" ? <ModelosDePropostaModal modelos={modelos} selecionado={selecionado} aoSelecionar={setSelecionado} aoContinuar={escolher} aoFechar={fechar} /> : null}
    {modo === "editor" && sessao && !visualizando ? <EditorPropostaModal conteudo={sessao.conteudo} modelo={sessao.templateName} atual={sessao.atual} ocupado={ocupado} erro={erroEditor} bloqueado={bloqueado} aoAlterar={(campo, valor) => setSessao((atual) => atual && { ...atual, conteudo: { ...atual.conteudo, [campo]: valor } })} aoAcao={(valor) => void acao(valor)} aoModelo={() => pedirSaida(() => { setModo("modelos"); setSessao(null); })} aoFechar={fechar} aoRecarregar={() => void recarregarAtual()} /> : null}
    {visualizando ? <VisualizacaoPropostaModal proposta={visualizando.proposta} voltar={visualizando.voltar} aoEditar={() => editar(visualizando.proposta)} aoFechar={() => setVisualizando(null)} /> : null}
    {visita?.etapa === "resumo" ? <CotacoesPropostaModal proposta={visita.proposta} atividade={atividadeProposta} aoFechar={() => setVisita(null)} aoSolicitar={() => setVisita({ ...visita, etapa: "agendar" })} /> : null}
    {visita?.etapa === "agendar" ? <CriarVisitaSolarModal negocioId={negocio.id} propostaId={visita.proposta.id} versao={negocio.version} contatoInicial={negocio.lead.name} projetoFixo={visitaCancelada?.projectId} aoFechar={() => setVisita(null)} aoCriar={(codigo) => { setVisita(null); setSucesso(visitaCancelada ? `${codigo} criada; o negócio continua em visita técnica.` : `${codigo} criada e negócio encaminhado para visita técnica.`); aoVisitaCriada(); }} /> : null}
    {revisando ? <RevisaoPropostaModal proposta={revisando} aoFechar={() => setRevisando(null)} aoRevisar={() => { editar(revisando); setRevisando(null); }} /> : null}
    {saida ? createPortal(<PopupDeConfirmacao tom="aviso" titulo="Descartar alterações da proposta?" mensagem="Os textos ainda não salvos serão descartados. O perfil do lead e as propostas já salvas serão preservados." rotuloDoVoltar="Continuar editando" rotuloDaAcao="Descartar alterações" aoVoltar={() => setSaida(null)} aoConfirmar={() => { const executar = saida.executar; setSaida(null); executar(); }} />, document.body) : null}
  </div>;
}
