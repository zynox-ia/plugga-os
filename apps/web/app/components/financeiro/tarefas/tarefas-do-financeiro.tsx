"use client";

import type { OcorrenciaDeTarefa, OpcoesDeTarefasResposta, OpcoesDoFinanceiro } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { ArrowLeft, Check, ChevronDown, CircleCheck, Clock, Columns3, Plus, SlidersHorizontal, SquareCheckBig, Undo2, User, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { valorEmReais } from "../../../lib/compras";
import { alternarItemDoChecklist, atalhoDaTarefa, alternarNaSelecao, rotuloDaSelecao } from "../../../lib/painel-de-tarefas";
import { concluirEmUmClique, desfazerConclusao, lerSemanaDeTarefas, salvarChecklist, trocarResponsavel } from "../../tarefas/envios";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import { ConfiguracoesDoFinanceiro } from "../configuracoes-do-financeiro";
import { DetalhesDaTarefaModal } from "./detalhes-da-tarefa-modal";
import { DiaDaEquipe } from "./dia-da-equipe";
import { NovaTarefaModal } from "./nova-tarefa-modal";
import { AvatarDePessoa } from "./pecas-de-tarefas";
import { QuadroDeTarefas, type AtalhosDaTarefa } from "./quadro-de-tarefas";
import { TarefaConcluidaModal } from "./tarefa-concluida-modal";
import styles from "./tarefas-do-financeiro.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

type Visao = "dia" | "kanban";
type Aberta = { tipo: "detalhes" | "concluida"; id: string } | { tipo: "nova" } | null;

type Props = {
  hoje: string;
  agoraInicial: string;
  visaoInicial: Visao;
  hrefDaVisaoGeral: string;
  itensDeHoje: readonly OcorrenciaDeTarefa[];
  itensDaSemana: readonly OcorrenciaDeTarefa[];
  opcoes: OpcoesDeTarefasResposta | null;
  opcoesDoFinanceiro: OpcoesDoFinanceiro | null;
  atalhos: AtalhosDaTarefa;
};

/** Quanto tempo o aviso "Tarefa concluída" espera um Desfazer. */
const TEMPO_DO_DESFAZER_MS = 7000;
const reais = (valor: string) => valorEmReais(valor, true) ?? valor;
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? nome;

/**
 * Tarefas do Financeiro, dentro da Visão geral (Figma 01E a 01L): a visão Dia e o quadro, o filtro por pessoa, a seleção do quadro e as janelas
 * (nova, detalhes, concluir, concluída, encerrar). Os dados chegam do servidor; as mudanças recarregam a tela.
 */
export function TarefasDoFinanceiro({ hoje, agoraInicial, visaoInicial, hrefDaVisaoGeral, itensDeHoje, itensDaSemana, opcoes, opcoesDoFinanceiro, atalhos }: Props) {
  const router = useRouter();
  const [visao, setVisao] = useState<Visao>(visaoInicial);
  const [pessoa, setPessoa] = useState<string | null>(null);
  const [aberta, setAberta] = useState<Aberta>(null);
  const [configurando, setConfigurando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  /** O aviso "Tarefa concluída" com o Desfazer: fica uns segundos na tela depois de concluir. */
  const [concluida, setConcluida] = useState<{ id: string; titulo: string; desfazendo: boolean } | null>(null);
  const [concluindo, setConcluindo] = useState<readonly string[]>([]);
  const [diaDaFaixa, setDiaDaFaixa] = useState(hoje);
  const [semanaPedida, setSemanaPedida] = useState(0);
  const [outraSemana, setOutraSemana] = useState<{ deslocamento: number; itens: readonly OcorrenciaDeTarefa[] } | null>(null);
  const [carregandoSemana, setCarregandoSemana] = useState(false);
  const [erroDaSemana, setErroDaSemana] = useState<string | null>(null);
  const [marcasLocais, setMarcasLocais] = useState<Record<string, number[]>>({});
  const [selecionando, setSelecionando] = useState(false);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [novoResponsavel, setNovoResponsavel] = useState("");
  const [aplicando, setAplicando] = useState(false);

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => { if (!concluida || concluida.desfazendo) return; const t = setTimeout(() => setConcluida(null), TEMPO_DO_DESFAZER_MS); return () => clearTimeout(t); }, [concluida]);
  // O servidor mandou dados novos: as marcas otimistas já valem de verdade.
  useEffect(() => { setMarcasLocais({}); }, [itensDeHoje, itensDaSemana]);

  const podeCriar = Boolean(opcoes?.podeCriar);
  const pessoas = opcoes?.pessoas ?? [];
  const comMarcas = useCallback((itens: readonly OcorrenciaDeTarefa[]) => itens.map((o) => (marcasLocais[o.id] ? { ...o, checklistFeito: marcasLocais[o.id]! } : o)), [marcasLocais]);
  const filtrar = useCallback((itens: readonly OcorrenciaDeTarefa[]) => comMarcas(itens).filter((o) => !pessoa || o.responsavel.id === pessoa), [comMarcas, pessoa]);

  const semanaAtual = semanaPedida === 0;
  const daSemana = semanaAtual ? itensDaSemana : outraSemana?.deslocamento === semanaPedida ? outraSemana.itens : [];
  const todosOsItens = useMemo(() => [...comMarcas(itensDeHoje), ...comMarcas(itensDaSemana), ...comMarcas(outraSemana?.itens ?? [])], [comMarcas, itensDeHoje, itensDaSemana, outraSemana]);
  const achar = (id: string) => todosOsItens.find((o) => o.id === id) ?? null;

  function mudarVisao(nova: Visao) {
    setVisao(nova);
    setSelecionando(false); setSelecionadas([]);
    const url = new URL(window.location.href);
    if (nova === "kanban") url.searchParams.set("visao", "kanban"); else url.searchParams.delete("visao");
    window.history.replaceState(null, "", url);
  }

  async function mudarSemana(sentido: -1 | 1) {
    const alvo = semanaPedida + sentido;
    setSemanaPedida(alvo);
    setErroDaSemana(null);
    const segunda = new Date(`${hoje}T12:00:00Z`);
    segunda.setUTCDate(segunda.getUTCDate() + alvo * 7);
    const dia = segunda.toISOString().slice(0, 10);
    // A faixa mostra a semana nova: o dia escolhido vai para o mesmo dia da semana (ou a segunda).
    const recuo = (segunda.getUTCDay() + 6) % 7;
    const inicio = new Date(segunda); inicio.setUTCDate(inicio.getUTCDate() - recuo);
    setDiaDaFaixa(alvo === 0 ? hoje : inicio.toISOString().slice(0, 10));
    if (alvo === 0) { setOutraSemana(null); return; }
    setCarregandoSemana(true);
    const r = await lerSemanaDeTarefas("financeiro", dia);
    setCarregandoSemana(false);
    if (r.ok) setOutraSemana({ deslocamento: alvo, itens: r.dados.itens });
    else { setOutraSemana({ deslocamento: alvo, itens: [] }); setErroDaSemana(r.erro.mensagem); }
  }

  async function recarregarSemanaAberta() {
    if (semanaPedida === 0) return;
    const segunda = new Date(`${hoje}T12:00:00Z`);
    segunda.setUTCDate(segunda.getUTCDate() + semanaPedida * 7);
    const r = await lerSemanaDeTarefas("financeiro", segunda.toISOString().slice(0, 10));
    if (r.ok) setOutraSemana({ deslocamento: semanaPedida, itens: r.dados.itens });
  }

  function depoisDeMudar(texto?: string) {
    if (texto) setAviso({ texto, erro: false });
    router.refresh();
    void recarregarSemanaAberta();
  }

  async function marcarItem(o: OcorrenciaDeTarefa, indice: number) {
    const proximos = alternarItemDoChecklist(achar(o.id)?.checklistFeito ?? o.checklistFeito, indice);
    setMarcasLocais((m) => ({ ...m, [o.id]: proximos }));
    const r = await salvarChecklist("financeiro", o.id, proximos);
    if (!r.ok) {
      setMarcasLocais((m) => Object.fromEntries(Object.entries(m).filter(([id]) => id !== o.id)));
      setAviso({ texto: fraseDaRecusa(r.erro), erro: true });
      return;
    }
    router.refresh();
    void recarregarSemanaAberta();
  }

  async function aplicarTroca() {
    if (!novoResponsavel || selecionadas.length === 0 || aplicando) return;
    setAplicando(true);
    const r = await trocarResponsavel("financeiro", selecionadas, novoResponsavel);
    setAplicando(false);
    if (!r.ok) { setAviso({ texto: fraseDaRecusa(r.erro), erro: true }); return; }
    const nome = pessoas.find((p) => p.id === novoResponsavel)?.nome ?? "a pessoa escolhida";
    setSelecionadas([]); setSelecionando(false);
    depoisDeMudar(r.dados.tarefasAlteradas === 0 ? `${primeiroNome(nome)} já era a responsável.` : `${r.dados.tarefasAlteradas} ${r.dados.tarefasAlteradas === 1 ? "tarefa passou" : "tarefas passaram"} para ${primeiroNome(nome)}.`);
  }

  const abrir = (o: OcorrenciaDeTarefa) => setAberta({ tipo: o.situacao === "concluida" ? "concluida" : "detalhes", id: o.id });
  /** Concluir é sempre um clique: conclui na hora, sem janela, e avisa com o Desfazer. */
  async function concluir(o: OcorrenciaDeTarefa) {
    if (concluindo.includes(o.id)) return;
    setConcluindo((c) => [...c, o.id]);
    setAviso(null);
    const r = await concluirEmUmClique("financeiro", o.id);
    setConcluindo((c) => c.filter((id) => id !== o.id));
    if (!r.ok) { setAviso({ texto: fraseDaRecusa(r.erro), erro: true }); return; }
    setConcluida({ id: o.id, titulo: o.titulo, desfazendo: false });
    router.refresh();
    void recarregarSemanaAberta();
  }

  async function desfazer() {
    if (!concluida || concluida.desfazendo) return;
    setConcluida({ ...concluida, desfazendo: true });
    const r = await desfazerConclusao("financeiro", concluida.id);
    setConcluida(null);
    if (!r.ok) { setAviso({ texto: fraseDaRecusa(r.erro), erro: true }); return; }
    depoisDeMudar(`Conclusão desfeita: ${concluida.titulo}.`);
  }
  const aberto = aberta && aberta.tipo !== "nova" ? achar(aberta.id) : null;
  const hrefDoAtalho = (o: OcorrenciaDeTarefa) => atalhoDaTarefa(o, atalhos);

  return <div className={styles.pagina}>
    <header className={styles.cabecalho}>
      <div className={styles.titulos}><h1>Tarefas</h1><p>O que o Financeiro precisa fazer.</p></div>
      <div className={styles.acoes}>
        <Link href={hrefDaVisaoGeral} className={styles.secundario}><ArrowLeft size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Visão geral</Link>
        {podeCriar ? <button type="button" className={styles.primario} onClick={() => setAberta({ tipo: "nova" })}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova tarefa</button> : null}
        {opcoesDoFinanceiro ? <button type="button" className={styles.configurar} aria-label="Configurar o Financeiro" title="Configurar o Financeiro" onClick={() => setConfigurando(true)}><SlidersHorizontal size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
      </div>
    </header>

    <div className={styles.filtros}>
      <div className={styles.seletor} role="tablist" aria-label="Visão das tarefas">
        <button type="button" role="tab" aria-selected={visao === "dia"} onClick={() => mudarVisao("dia")}><Clock size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Dia</button>
        <button type="button" role="tab" aria-selected={visao === "kanban"} onClick={() => mudarVisao("kanban")}><Columns3 size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Kanban</button>
      </div>
      <div className={styles.pessoasESelecao}>
        {pessoas.length > 0 ? <div className={styles.pessoas} role="group" aria-label="Filtrar por pessoa">
          <button type="button" className={styles.todos} aria-pressed={pessoa === null} onClick={() => setPessoa(null)}>Todos</button>
          {pessoas.map((p) => <button key={p.id} type="button" className={styles.pessoa} aria-pressed={pessoa === p.id} onClick={() => setPessoa(pessoa === p.id ? null : p.id)}><AvatarDePessoa />{primeiroNome(p.nome)}</button>)}
        </div> : null}
        {visao === "kanban" && podeCriar ? <button type="button" className={styles.selecionar} aria-pressed={selecionando} aria-label={selecionando ? "Sair da seleção" : "Selecionar tarefas"} title="Selecionar várias" onClick={() => { setSelecionando(!selecionando); setSelecionadas([]); }}><SquareCheckBig size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
      </div>
    </div>

    {aviso ? <p className={`${styles.aviso} ${aviso.erro ? styles.avisoErro : ""}`} role={aviso.erro ? "alert" : "status"}>{aviso.texto}</p> : null}

    {visao === "dia"
      ? <DiaDaEquipe hoje={hoje} agoraInicial={agoraInicial} itensDeHoje={filtrar(itensDeHoje)} itensDaSemana={filtrar(daSemana)} diaDaFaixa={diaDaFaixa} aoEscolherDia={setDiaDaFaixa} aoMudarSemana={(s) => void mudarSemana(s)}
          carregandoSemana={carregandoSemana} erroDaSemana={erroDaSemana} pessoas={pessoas} atalhos={atalhos} reais={reais} aoAbrir={abrir} aoConcluir={(o) => void concluir(o)}
          aoMarcarItem={(o, i) => void marcarItem(o, i)} verAtrasadasNoQuadro={() => mudarVisao("kanban")} />
      : <QuadroDeTarefas itens={filtrar(itensDeHoje)} hoje={hoje} atalhos={atalhos} reais={reais} selecionando={selecionando} selecionadas={selecionadas}
          aoAlternarSelecao={(id) => setSelecionadas((s) => alternarNaSelecao(s, id))} aoAbrir={abrir} aoConcluir={(o) => void concluir(o)} aoMarcarItem={(o, i) => void marcarItem(o, i)} />}

    {selecionando ? <div className={styles.barraDaSelecao} role="region" aria-label="Ações da seleção">
      <span className={styles.contaDaSelecao}><SquareCheckBig size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotuloDaSelecao(selecionadas.length)}</span>
      <button type="button" className={styles.limpar} onClick={() => setSelecionadas([])} disabled={selecionadas.length === 0}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>Limpar<span className={styles.resto}> seleção</span></span></button>
      <div className={styles.escolhas}>
        <Select value="responsavel" onValueChange={() => undefined}>
          <SelectTrigger rotulo="Ação em lote"><SelectValue /></SelectTrigger>
          <SelectContent align="start"><SelectItem value="responsavel">Mudar responsável</SelectItem></SelectContent>
        </Select>
        <Select value={novoResponsavel} onValueChange={setNovoResponsavel}>
          <SelectTrigger rotulo="Novo responsável" icone={<User size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}><SelectValue placeholder="Escolher pessoa" /></SelectTrigger>
          <SelectContent align="start">{pessoas.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
        </Select>
        <button type="button" className={styles.aplicar} disabled={!novoResponsavel || selecionadas.length === 0 || aplicando} onClick={() => void aplicarTroca()}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{aplicando ? "Aplicando…" : "Aplicar"}</button>
      </div>
    </div> : null}

    {aberta?.tipo === "nova" && opcoes ? <NovaTarefaModal opcoes={opcoes} hoje={hoje} aoCancelar={() => setAberta(null)} aoCriar={(t) => { setAberta(null); depoisDeMudar(`Tarefa criada: ${t.titulo}.`); }} /> : null}
    {aberta?.tipo === "detalhes" && aberto ? <DetalhesDaTarefaModal ocorrencia={aberto} hoje={hoje} hrefDoAtalho={hrefDoAtalho(aberto)} aoFechar={() => setAberta(null)} aoConcluir={() => { setAberta(null); void concluir(aberto); }}
      aoEncerrada={() => { setAberta(null); depoisDeMudar("Tarefa encerrada."); }} /> : null}
    {aberta?.tipo === "concluida" && aberto ? <TarefaConcluidaModal ocorrencia={aberto} aoFechar={() => setAberta(null)} /> : null}
    {/* Fora da página (no body): o aviso fica acima da barra do assistente e de qualquer camada da tela. */}
    {concluida && typeof document !== "undefined" ? createPortal(<div className={styles.toast} role="status" aria-live="polite">
      <CircleCheck size={18} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
      <span><strong>Tarefa concluída</strong><small>{concluida.titulo}</small></span>
      <button type="button" className={styles.toastDesfazer} disabled={concluida.desfazendo} onClick={() => void desfazer()}><Undo2 size={15} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{concluida.desfazendo ? "Desfazendo…" : "Desfazer"}</button>
    </div>, document.body) : null}
    {configurando && opcoesDoFinanceiro ? <ConfiguracoesDoFinanceiro opcoes={opcoesDoFinanceiro} aoFechar={() => setConfigurando(false)} /> : null}
  </div>;
}

/** O gatilho dos menus da barra de seleção: caixa de 40 px com ícone opcional (Figma 395:347471). */
function SelectTrigger({ rotulo, icone, children }: { rotulo: string; icone?: ReactNode; children: ReactNode }) {
  return <TriggerDoSelect aria-label={rotulo} className={styles.gatilho}>{icone}{children}<ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></TriggerDoSelect>;
}
