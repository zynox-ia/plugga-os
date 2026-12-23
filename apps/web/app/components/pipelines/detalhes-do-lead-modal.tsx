"use client";

import type { Deal, DealTransitionOrigin, Pipeline, PipelinePerson } from "@plugga/shared";
import { ClipboardList, FolderOpen, History, Kanban, LayoutDashboard, ListTodo, Save, UserRound } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { permissoesNasAtividades, permissoesNoCrm } from "../../lib/negocios";
import { permissoesNaFicha } from "../../lib/negocios/lista-de-negocios";
import { RestaurarNegocio } from "./restaurar-negocio";
import { useSessionUser } from "../../lib/use-session-user";
import { tarefasHabilitadas } from "../../lib/tarefas-habilitadas";
import { proximaAtividade } from "../../lib/proxima-atividade";
import type { RascunhoLead } from "../../lib/rascunho-lead";
import { Modal } from "../modal";
import { Button } from "../ui/button";
import { DocumentosDoLead } from "./documentos-do-lead";
import { PerfilDoLead } from "./perfil-do-lead";
import { HistoricoDoLead } from "./historico-do-lead";
import { CamposPropriosDoNegocio } from "./campos-proprios-do-negocio";
import { ProjetosDoLead } from "./projetos-do-lead";
import { useProcessoSolar } from "./use-processo-solar";
import { PropostasDoLead } from "./propostas-do-lead";
import type { AcoesDoNegocio } from "./quadro-do-pipeline";
import { ResumoDoLead } from "./resumo-do-lead";
import { useDetalhesDoLead } from "./use-detalhes-do-lead";
import { TarefasDoLead } from "./tarefas-do-lead";
import { useAtividadesDoNegocio } from "./use-atividades-do-negocio";
import { CabecalhoDoLead, type AcoesDoCabecalho } from "./cabecalho-do-lead";
import casca from "./casca-do-lead.module.css";
import styles from "./detalhes-do-lead-modal.module.css";

const TAREFAS_HABILITADAS = tarefasHabilitadas(process.env.NODE_ENV);
function secoesDoLead() {
  return ([
    { id: "resumo", titulo: "Visão geral", descricao: "Indicadores comerciais e próximas ações", icone: LayoutDashboard },
    { id: "lead", titulo: "Perfil", descricao: "Identificação, contato e qualificação comercial", icone: UserRound },
    { id: "tarefas", titulo: "Tarefas", descricao: "Atividades e acompanhamento do lead", icone: ListTodo },
    { id: "proposta", titulo: "Propostas", descricao: "Propostas comerciais", icone: ClipboardList },
    { id: "projetos", titulo: "Projetos", descricao: "Projetos deste lead", icone: Kanban },
    { id: "historico", titulo: "Histórico", descricao: "Linha do tempo e autoria das alterações", icone: History },
    { id: "documentos", titulo: "Documentos", descricao: "Arquivos e documentos categorizados", icone: FolderOpen },
  ] as const).filter((secao) => secao.id !== "tarefas" || TAREFAS_HABILITADAS);
}
type Secao = ReturnType<typeof secoesDoLead>[number]["id"];
type Props = { negocioId: string; /** Muda quando algo fora da ficha alterou o lead (ex.: Editar lead sobre a ficha): a ficha recarrega. */ revisaoExterna?: number; pipeline: Pipeline; responsaveis: PipelinePerson[]; podeAtribuir: boolean; acoes: AcoesDoNegocio; /** O lead é de outro pipeline: abre lá e devolve `true`, ou `false` se ele não estiver disponível. */ aoAcharOutroPipeline?: (pipelineId: string) => boolean; aoFechar: () => void };

export function DetalhesDoLeadModal({ negocioId, revisaoExterna = 0, pipeline, responsaveis, podeAtribuir, acoes, aoAcharOutroPipeline, aoFechar }: Props) {
  const { usuario } = useSessionUser();
  const detalhe = useDetalhesDoLead(negocioId, pipeline.id, acoes.atualizar, aoAcharOutroPipeline);
  const atividades = useAtividadesDoNegocio(negocioId, () => { void detalhe.carregar(); });
  const { negocio, rascunho } = detalhe;
  // Arquivado não aceita mudança até ser restaurado: a ficha fica só de leitura.
  const arquivado = !!negocio?.archivedAt;
  const pode = permissoesNaFicha(negocio, acoes.pode);
  const podeEm = (recurso: "crm.pipelines" | "crm.propostas") => permissoesNaFicha(negocio, permissoesNoCrm(usuario?.acesso, recurso));
  const [restaurando, setRestaurando] = useState(false);
  const secoes = useMemo(secoesDoLead, []);
  const [secao, setSecao] = useState<Secao>("resumo");
  const [perfilEditando, setPerfilEditando] = useState(false);
  const inicioEdicao = useRef<Pick<RascunhoLead, "lead" | "ownerId"> | null>(null);
  const [acaoPendente, setAcaoPendente] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [docsAlterados, setDocsAlterados] = useState(false);
  const [docsOcupados, setDocsOcupados] = useState(false);
  const [docsChave, setDocsChave] = useState(0);
  const [docsDesatualizados, setDocsDesatualizados] = useState(false);
  const [propostasAlteradas, setPropostasAlteradas] = useState(false);
  const [propostasOcupadas, setPropostasOcupadas] = useState(false);
  const [projetosAlterados, setProjetosAlterados] = useState(false);
  const [projetosOcupados, setProjetosOcupados] = useState(false);
  const [atividadeAlterada, setAtividadeAlterada] = useState(false);
  const [propostasChave, setPropostasChave] = useState(0);
  const [historicoRevisao, setHistoricoRevisao] = useState(0);
  const [saida, setSaida] = useState<{ executar: () => void; recarregar: boolean } | null>(null);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const painel = useRef<HTMLElement>(null);
  const id = useId();
  const alterado = detalhe.alterado || docsAlterados || propostasAlteradas || projetosAlterados || atividadeAlterada;
  const ocupado = detalhe.salvando || docsOcupados || propostasOcupadas || projetosOcupados || atividades.salvando || acaoPendente || detalhe.carregando;
  const equipe = negocio && !responsaveis.some((pessoa) => pessoa.id === negocio.owner.id) ? [negocio.owner, ...responsaveis] : responsaveis;
  const proxima = proximaAtividade(atividades.atividades);
  const processo = useProcessoSolar(negocioId, pipeline, detalhe.revisao);

  useEffect(() => { painel.current?.scrollTo({ top: 0 }); }, [secao]);
  const primeiraRevisaoExterna = useRef(true);
  useEffect(() => {
    if (primeiraRevisaoExterna.current) { primeiraRevisaoExterna.current = false; return; }
    setPerfilEditando(false); inicioEdicao.current = null;
    void detalhe.carregar();
  }, [revisaoExterna]);
  // Cada recarga do lead pode trazer tarefa nova do processo (entrada em etapa).
  const recarregarAtividades = atividades.recarregar;
  const primeiraRevisao = useRef(true);
  useEffect(() => {
    if (primeiraRevisao.current) { primeiraRevisao.current = false; return; }
    if (processo.ativo) recarregarAtividades();
  }, [detalhe.revisao]);
  // Ao voltar à aba Tarefas vindo de outra aba, as atividades recarregam o que mudou fora
  // (outra pessoa, outra aba, o processo). A primeira visita usa a carga do modal. Pela
  // troca de aba, e não pela montagem: o StrictMode do dev monta duas vezes e contaria
  // como volta, desligando "Nova atividade" no meio do clique.
  const secaoAnterior = useRef(secao);
  const jaViuTarefas = useRef(secao === "tarefas");
  useEffect(() => {
    if (secao === "tarefas" && secaoAnterior.current !== "tarefas") {
      if (jaViuTarefas.current) recarregarAtividades();
      jaViuTarefas.current = true;
    }
    secaoAnterior.current = secao;
  }, [secao]);

  useEffect(() => {
    if (!docsDesatualizados || docsAlterados || docsOcupados) return;
    setDocsChave((valor) => valor + 1); setDocsDesatualizados(false);
  }, [docsDesatualizados, docsAlterados, docsOcupados]);

  useEffect(() => {
    if (!alterado && !ocupado) return;
    const avisar = (evento: BeforeUnloadEvent) => { evento.preventDefault(); evento.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado, ocupado]);

  const ocupadoParaSair = detalhe.salvando || docsOcupados || propostasOcupadas || projetosOcupados || atividades.salvando || acaoPendente;
  /** Fechar sem confirmação nem bloqueio: só então a saída do modal anima (PLU-325). */
  const podeSairDireto = !ocupadoParaSair && !alterado;
  function pedirSaida(executar = aoFechar, recarregar = false) {
    if (ocupadoParaSair) return;
    if (alterado) setSaida({ executar, recarregar });
    else executar();
  }
  function recarregar() {
    setPerfilEditando(false); inicioEdicao.current = null;
    setDocsChave((valor) => valor + 1); setDocsAlterados(false);
    setPropostasChave((valor) => valor + 1); setPropostasAlteradas(false);
    void detalhe.carregar();
  }
  function editarPerfil() {
    if (!pode.editar || !rascunho || ocupado) return;
    if (!perfilEditando) inicioEdicao.current = { lead: { ...rascunho.lead }, ownerId: rascunho.ownerId };
    setSecao("lead"); setPerfilEditando(true);
  }
  function cancelarPerfil() {
    const inicio = inicioEdicao.current;
    if (inicio) detalhe.setRascunho((atual) => atual && { ...atual, lead: inicio.lead, ownerId: inicio.ownerId });
    detalhe.limparValidacao();
    inicioEdicao.current = null; setPerfilEditando(false);
  }
  async function salvarAlteracoes() {
    if (perfilEditando && rascunho && !rascunho.lead.phone?.trim()) { detalhe.invalidarCampo("lead.phone", "Informe o celular / WhatsApp."); return; }
    if (await detalhe.salvar()) { setPerfilEditando(false); inicioEdicao.current = null; }
  }
  function executar(acao: (negocio: Deal, origem?: DealTransitionOrigin) => void) {
    if (!negocio) return;
    pedirSaida(() => { aoFechar(); acao(negocio, "ficha"); });
  }
  /** Editar lead abre por cima da ficha (Figma 03A 319:286171); a ficha recarrega ao salvar. */
  function editarLeadSobreAFicha() {
    if (!negocio || arquivado || ocupado || alterado) return;
    acoes.editarLead?.(negocio, { sobreFicha: true });
  }
  async function mudarEtapa(etapaId: string) {
    if (!pode.editar || !negocio || ocupado || alterado || negocio.status !== "open") return;
    setAcaoPendente(true); setErroAcao(null);
    let motivo = "Não foi possível mudar a etapa. Tente novamente.";
    const atualizado = await acoes.moverEtapa(negocio, etapaId, undefined, "ficha", (mensagem) => { motivo = mensagem; });
    setAcaoPendente(false);
    if (atualizado) await detalhe.carregar();
    else setErroAcao(motivo);
  }
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const indiceFocado = botoes.current.findIndex((botao) => botao === evento.target);
    const indice = indiceFocado >= 0 ? indiceFocado : secoes.findIndex((item) => item.id === secao);
    const proximo = evento.key === "ArrowDown" || evento.key === "ArrowRight" ? (indice + 1) % secoes.length
      : evento.key === "ArrowUp" || evento.key === "ArrowLeft" ? (indice + secoes.length - 1) % secoes.length
      : evento.key === "Home" ? 0 : evento.key === "End" ? secoes.length - 1 : -1;
    if (proximo < 0) return;
    evento.preventDefault(); setSecao(secoes[proximo]!.id); botoes.current[proximo]?.focus();
  }

  async function adicionarAnotacao(texto: string) {
    if (!rascunho || ocupado || alterado || detalhe.conflito) return false;
    const notes = [rascunho.lead.notes, texto].filter(Boolean).join("\n\n");
    return detalhe.salvar({ ...rascunho, lead: { ...rascunho.lead, notes } });
  }

  const acoesDoCabecalho: AcoesDoCabecalho = {
    editar: () => { if (secao === "lead") editarPerfil(); else if (acoes.editarLead) editarLeadSobreAFicha(); else editarPerfil(); },
    editarLead: acoes.editarLead && !arquivado ? editarLeadSobreAFicha : undefined,
    // Ganho e perda abrem por cima da ficha (Figma 03A); ela recarrega quando o pop-up conclui.
    ganhar: () => { if (negocio && !ocupado && !alterado) acoes.ganhar(negocio, "ficha"); },
    perder: () => { if (negocio && !ocupado && !alterado) acoes.perder(negocio, "ficha"); },
    mover: () => executar(acoes.escolherEtapa ?? acoes.transferir),
    // Reabrir abre por cima da ficha, como Ganho e Perdido: no celular é o único caminho (a lista não tem ⋯).
    reabrir: acoes.reabrir && !arquivado ? () => { if (negocio && !ocupado && !alterado) acoes.reabrir?.(negocio); } : undefined,
    duplicar: acoes.duplicar ? () => executar(acoes.duplicar!) : undefined,
    arquivar: acoes.arquivar && !arquivado ? () => executar(acoes.arquivar!) : undefined,
  };

  return <Modal rotulo="Detalhes do lead" aoFechar={() => pedirSaida()} saidaAnimada={podeSairDireto} largura="larga" className={casca.dialogo}>
    <CabecalhoDoLead negocio={negocio} pipeline={pipeline} naVisaoGeral={secao === "resumo"} noPerfil={secao === "lead"} editandoPerfil={perfilEditando} ocupado={ocupado} carregando={detalhe.carregando}
      bloqueioDeFechar={detalhe.salvando || docsOcupados || propostasOcupadas || projetosOcupados || acaoPendente} pode={pode} podeAtribuir={podeAtribuir} acoes={acoesDoCabecalho} />
    <div className={`${casca.abas} plg-parte`} role="tablist" aria-label="Seções do lead" aria-orientation="horizontal" onKeyDown={navegar}>
      <div className={casca.seletorDeAbas} role="presentation">
        {secoes.map((item, indice) => <button key={item.id} ref={(elemento) => { botoes.current[indice] = elemento; }} type="button" role="tab" id={`${id}-${item.id}`} aria-label={item.titulo} aria-selected={secao === item.id} aria-controls={`${id}-painel`} tabIndex={secao === item.id ? 0 : -1} className={casca.aba} onClick={() => setSecao(item.id)}><item.icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span className={casca.rotuloDaAba}>{item.titulo}</span></button>)}
      </div>
    </div>
    <section ref={painel} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${secao}`} className={`${casca.corpo} plg-parte`}>
      <div className={casca.avisos}>
        {detalhe.carregando ? <p role="status" className="sr-only">Carregando dados do lead…</p> : null}
        {arquivado ? <div className={casca.aviso} role="status"><p>Este negócio está arquivado.{acoes.pode.editar ? " Restaure-o para continuar." : ""}</p>{acoes.pode.editar ? <Button size="sm" variant="secondary" disabled={ocupado} onClick={() => setRestaurando(true)}>Restaurar</Button> : null}</div> : null}
        {detalhe.erro ? <div className={casca.aviso} data-tom="erro" role="alert">{detalhe.erro}{!negocio ? <Button size="sm" variant="secondary" onClick={() => void detalhe.carregar()}>Tentar novamente</Button> : null}{detalhe.conflito ? <><p>Seu rascunho foi preservado. Recarregar substituirá os textos pelos dados atuais.</p><Button size="sm" variant="secondary" onClick={() => pedirSaida(recarregar, true)}>Recarregar dados atuais</Button></> : null}</div> : null}
        {erroAcao ? <p role="alert" className={casca.aviso} data-tom="erro">{erroAcao}</p> : null}
        {detalhe.sucesso && !detalhe.alterado ? <p role="status" className="sr-only">Alterações salvas.</p> : null}
      </div>
      {negocio && rascunho ? <>
        {secao === "resumo" ? (
          <ResumoDoLead negocio={negocio} podeEditar={pode.editar} pipeline={pipeline} pendencias={processo.situacao?.pendencies} visitaMarcadaPara={processo.situacao?.visitScheduledFor}
            atividades={atividades} proxima={proxima} responsaveis={equipe} bloqueado={ocupado || alterado || detalhe.conflito}
            aoMover={(etapaId) => void mudarEtapa(etapaId)}
            aoGanhar={() => { if (negocio && !ocupado && !alterado) acoes.ganhar(negocio, "ficha"); }} aoAdicionarAnotacao={adicionarAnotacao} aoAtualizar={() => void detalhe.carregar()} />
        ) : null}
        {secao === "lead" ? <fieldset className={styles.formularioSemBorda} disabled={ocupado}>
          <PerfilDoLead rascunho={rascunho} aoAlterar={detalhe.setRascunho} erros={detalhe.errosCampos} editando={perfilEditando} />
        </fieldset> : null}
        <div hidden={secao !== "historico"}><HistoricoDoLead id={negocio.id} ativo={secao === "historico"} revisao={detalhe.revisao + historicoRevisao} /></div>
        {TAREFAS_HABILITADAS && secao === "tarefas" ? <TarefasDoLead pode={arquivado ? { criar: false, editar: false } : permissoesNasAtividades(usuario?.acesso, "deal")} negocioId={negocio.id} nomeLead={negocio.lead.name} controle={atividades} responsaveis={equipe} responsavelInicial={negocio.owner.id} aoAlterarRascunho={setAtividadeAlterada} /> : null}
        <div hidden={secao !== "proposta"}><PropostasDoLead key={propostasChave} pode={podeEm("crm.propostas")} podePedirVisita={pode.editar} negocio={negocio} ativo={secao === "proposta"} naPropostaSolar={!arquivado && negocio.status === "open" && (processo.situacao?.role === "proposta" && !processo.situacao.pendencies.some((item) => item.code === "proposta.revisao") || processo.situacao?.role === "visita" && !!processo.situacao.cancelledVisit)} visitaCancelada={!arquivado && processo.situacao?.role === "visita" ? processo.situacao.cancelledVisit : null} atividadeProposta={atividades.atividades.find((atividade) => atividade.ruleKey === "solar:proposta")} aoVisitaCriada={() => { void detalhe.carregar(); }} aoRascunho={setPropostasAlteradas} aoOcupar={setPropostasOcupadas} aoGerar={() => { setHistoricoRevisao((valor) => valor + 1); setDocsDesatualizados(true); void detalhe.carregar(); }} /></div>
        <div hidden={secao !== "projetos"}><ProjetosDoLead podeEditar={pode.editar} negocioId={negocio.id} versao={negocio.version} naQualificacao={!arquivado && processo.situacao?.role === "qualificacao" && negocio.status === "open"} aoSalvarProjeto={() => { void detalhe.carregar(); }} ativo={secao === "projetos"} aoRascunho={setProjetosAlterados} aoOcupar={setProjetosOcupados} aoAtualizar={() => { setHistoricoRevisao((valor) => valor + 1); setDocsDesatualizados(true); }} />
          {/* Sem frame no Figma: campos próprios do pipeline só se editam aqui (o Editar lead não os tem). */}
          {pipeline.processProfile?.key !== "solar_commercial" && pipeline.fields?.length ? <fieldset className={styles.formularioSemBorda} disabled={ocupado || !pode.editar}><CamposPropriosDoNegocio pipeline={pipeline} responsaveis={equipe} rascunho={rascunho} aoAlterar={detalhe.setRascunho} erros={detalhe.errosCampos} /></fieldset> : null}
        </div>
        <div hidden={secao !== "documentos"}><DocumentosDoLead key={docsChave} podeEditar={pode.editar} id={negocio.id} ativo={secao === "documentos"} aoRascunho={setDocsAlterados} aoOcupar={setDocsOcupados} aoAtualizar={() => setHistoricoRevisao((valor) => valor + 1)} /></div>
      </> : null}
    </section>
    {perfilEditando || detalhe.alterado ? <div className={casca.rodapeSalvar}>
      {perfilEditando ? null : <span className={casca.rodapeAviso}>Há alterações não salvas.</span>}
      {perfilEditando ? <button type="button" className={casca.cancelar} disabled={ocupado} onClick={cancelarPerfil}>Cancelar</button> : null}
      <button type="button" className={`${casca.botao} ${casca.primario}`} disabled={ocupado || detalhe.conflito || !detalhe.alterado} aria-busy={detalhe.salvando || undefined} onClick={() => void salvarAlteracoes()}><Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{detalhe.salvando ? "Salvando…" : "Salvar alterações"}</button>
    </div> : null}
    {restaurando && negocio ? <RestaurarNegocio negocio={negocio} pipeline={pipeline} pipelines={[pipeline]} aoConcluir={(restaurado) => { acoes.atualizar(restaurado); void detalhe.carregar(); }} aoFechar={() => setRestaurando(false)} /> : null}
    {saida ? <Modal rotulo="Descartar alterações?" aoFechar={() => setSaida(null)}><div className={styles.confirmacaoSaida}><h2>Descartar alterações?</h2><p>Há textos ou arquivos ainda não salvos. Continuar descarta este rascunho.</p><div className={styles.propostaAcoes}><Button variant="secondary" autoFocus onClick={() => setSaida(null)}>Continuar editando</Button><Button variant="danger" onClick={() => { const acao = saida.executar; setSaida(null); acao(); }}>{saida.recarregar ? "Descartar e recarregar" : "Descartar e fechar"}</Button></div></div></Modal> : null}
  </Modal>;
}
