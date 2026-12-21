"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { OcorrenciaDeTarefa } from "@plugga/shared";
import { ArrowUpRight, Check, CheckCircle2, ChevronLeft, ChevronRight, Circle, CircleAlert, Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { horaDaPessoa, relogioNoFuso } from "../../../lib/fuso";
import {
  contagemRegressiva,
  ESCALA_DO_DIA,
  agruparNaLinha,
  equipeDeHoje,
  faixaDaSemana,
  fracaoQuePassou,
  horaEmDecimal,
  proximaTarefa,
  resumoDoDia,
  seloDaAtrasada,
  textoDoVinculo,
  tituloDoDia,
} from "../../../lib/painel-de-tarefas";
import { AvatarDePessoa, BarraDoChecklist, ROTULO_DA_EMPRESA_DO_CARD } from "./pecas-de-tarefas";
import type { AtalhosDaTarefa } from "./quadro-de-tarefas";
import styles from "./dia-da-equipe.module.css";

type Pessoa = { id: string; nome: string };

type Props = {
  hoje: string;
  /** A hora do servidor (ISO), para a primeira pintura. */
  agoraInicial: string;
  /** Hoje e as atrasadas (para a próxima, a equipe de hoje e as atrasadas). */
  itensDeHoje: readonly OcorrenciaDeTarefa[];
  /** A semana mostrada na faixa (a atual, ou a que a pessoa abriu pelas setas). */
  itensDaSemana: readonly OcorrenciaDeTarefa[];
  diaDaFaixa: string;
  aoEscolherDia: (dia: string) => void;
  aoMudarSemana: (sentido: -1 | 1) => void;
  carregandoSemana: boolean;
  erroDaSemana: string | null;
  pessoas: readonly Pessoa[];
  atalhos: AtalhosDaTarefa;
  reais: (valor: string) => string;
  aoAbrir: (o: OcorrenciaDeTarefa) => void;
  aoConcluir: (o: OcorrenciaDeTarefa) => void;
  aoMarcarItem: (o: OcorrenciaDeTarefa, indice: number) => void;
  verAtrasadasNoQuadro: () => void;
};

/**
 * O relógio da tela: começa na hora do servidor (a mesma no servidor e na primeira pintura do navegador, para não dar diferença na
 * hidratação), passa para a do navegador assim que a tela monta e se renova a cada 30 s.
 */
function useAgora(inicial: string): Date {
  const [agora, setAgora] = useState(() => new Date(inicial));
  useEffect(() => {
    setAgora(new Date());
    const t = setInterval(() => setAgora(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return agora;
}

const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? nome;
/** A hora que posiciona o cartão: a da conclusão (na feita) ou a do prazo. */
const horaDoCartao = (o: OcorrenciaDeTarefa) => horaEmDecimal(horaDaPessoa(o.conclusao && o.situacao === "concluida" ? o.conclusao.em : o.prazoEm));
const textoDaHora = (o: OcorrenciaDeTarefa) => horaDaPessoa(o.conclusao && o.situacao === "concluida" ? o.conclusao.em : o.prazoEm);

function ProximaTarefa({ o, agora, aoConcluir, aoAbrir, aoMarcarItem, atalhos, reais }: { o: OcorrenciaDeTarefa; agora: Date; aoConcluir: () => void; aoAbrir: () => void; aoMarcarItem: (i: number) => void; atalhos: AtalhosDaTarefa; reais: (v: string) => string }) {
  // A janela do anel começa às 06:00 de Manaus do dia da tarefa (igual no servidor e no navegador).
  const inicio = useMemo(() => new Date(`${o.dia}T06:00:00-04:00`), [o.dia]);
  const fracao = fracaoQuePassou(o.prazoEm, agora, inicio);
  const raio = 70;
  const c = 2 * Math.PI * raio;
  const atalho = o.atalho ? atalhos[o.atalho] ?? null : null;
  const chip = textoDoVinculo(o, atalho?.rotulo ?? null, reais);
  const podeConcluir = o.acoesPermitidas.includes("concluir");
  const subtitulo = [o.responsavel.nome, ROTULO_DA_EMPRESA_DO_CARD[o.empresa], chip].filter(Boolean).join(" · ");
  return <section className={styles.proxima} aria-label="Próxima tarefa">
    <div className={styles.proximaTexto}>
      <span className={styles.proximaEtiqueta}><Clock size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Próxima tarefa</span>
      <div className={styles.proximaNome}><h2>{o.titulo}</h2><p>{subtitulo}</p></div>
      {o.instrucoes.length > 0 ? <ul className={styles.proximaItens}>{o.instrucoes.map((item, i) => {
        const feito = o.checklistFeito.includes(i);
        return <li key={i}><button type="button" data-feito={feito ? "true" : undefined} disabled={!podeConcluir} aria-pressed={feito} onClick={() => aoMarcarItem(i)}>
          {feito ? <CheckCircle2 size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <Circle size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}{item.texto}</button></li>;
      })}</ul> : null}
      <div className={styles.proximaAcoes}>
        {podeConcluir ? <button type="button" className={styles.concluirTarefa} onClick={aoConcluir}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Concluir tarefa</button> : null}
        <button type="button" className={styles.detalhes} onClick={aoAbrir}>Detalhes</button>
      </div>
    </div>
    <div className={styles.contagem} role="timer" aria-label={`Faltam ${contagemRegressiva(o.prazoEm, agora)} para as ${horaDaPessoa(o.prazoEm)}`}>
      <svg viewBox="0 0 150 150" width="150" height="150" aria-hidden="true">
        <circle cx="75" cy="75" r={raio} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="8" />
        <circle cx="75" cy="75" r={raio} fill="none" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * fracao} ${c}`} transform="rotate(-90 75 75)" />
      </svg>
      <strong>{contagemRegressiva(o.prazoEm, agora)}</strong><span>até as {horaDaPessoa(o.prazoEm)}</span>
    </div>
  </section>;
}

function SemProxima() {
  return <section className={`${styles.proxima} ${styles.semProxima}`} aria-label="Próxima tarefa">
    <span className={styles.semProximaIcone} aria-hidden="true"><CheckCircle2 size={24} strokeWidth={1.3} absoluteStrokeWidth /></span>
    <div><h2>Tudo em dia hoje</h2><p>Não há tarefa pendente para hoje.</p></div>
  </section>;
}

/** O card da equipe tem a altura do Figma: até 24 tarefas viram quadradinhos numa linha só; acima disso, uma barra segmentada fina. */
const LIMITE_DE_QUADRADINHOS = 24;
const PESSOAS_NO_CARTAO = 3;

function EquipeHoje({ itensDeHoje, hoje, pessoas }: { itensDeHoje: readonly OcorrenciaDeTarefa[]; hoje: string; pessoas: readonly Pessoa[] }) {
  const doDia = itensDeHoje.filter((o) => o.dia === hoje);
  const feitas = doDia.filter((o) => o.situacao === "concluida").length;
  const equipe = equipeDeHoje(itensDeHoje, hoje, pessoas);
  return <section className={styles.equipe} aria-label="Equipe hoje">
    <header><h2>Equipe hoje</h2><b>{feitas} de {doDia.length}</b></header>
    <div className={styles.quadradinhos} data-fino={doDia.length > LIMITE_DE_QUADRADINHOS ? "true" : undefined} role="img" aria-label={`${feitas} de ${doDia.length} tarefas de hoje concluídas`}>
      {doDia.map((_, i) => <i key={i} data-feito={i < feitas ? "true" : undefined} />)}
    </div>
    <ul data-mais={equipe.length > PESSOAS_NO_CARTAO ? "true" : undefined}>{equipe.slice(0, PESSOAS_NO_CARTAO).map((p) => <li key={p.id}>
      <AvatarDePessoa tamanho={28} /><span>{p.nome}</span>
      <span className={styles.miniBarra}><BarraDoChecklist total={Math.min(p.total, 4)} feitos={Math.min(p.total, 4) === p.total ? p.feitas : Math.round((p.feitas / p.total) * Math.min(p.total, 4))} fina /></span>
      <small>{p.feitas} de {p.total}</small>
    </li>)}{equipe.length > PESSOAS_NO_CARTAO ? <li className={styles.maisPessoas}>+{equipe.length - PESSOAS_NO_CARTAO} {equipe.length - PESSOAS_NO_CARTAO === 1 ? "pessoa" : "pessoas"}</li> : null}</ul>
  </section>;
}

function Atrasadas({ itens, hoje, aoAbrir, aoConcluir, verNoQuadro }: { itens: readonly OcorrenciaDeTarefa[]; hoje: string; aoAbrir: (o: OcorrenciaDeTarefa) => void; aoConcluir: (o: OcorrenciaDeTarefa) => void; verNoQuadro: () => void }) {
  if (itens.length === 0) return null;
  const mostradas = itens.slice(0, 2);
  return <section className={styles.atrasadas} aria-label="Atrasadas">
    <span className={styles.atrasadasTitulo}><CircleAlert size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />{itens.length} {itens.length === 1 ? "atrasada" : "atrasadas"}</span>
    <ul>{mostradas.map((o) => <li key={o.id}>
      <button type="button" className={styles.concluirBolinha} aria-label={`Concluir ${o.titulo}`} disabled={!o.acoesPermitidas.includes("concluir")} onClick={() => aoConcluir(o)} />
      <button type="button" className={styles.atrasadaTexto} onClick={() => aoAbrir(o)}><strong>{o.titulo}</strong><small>{primeiroNome(o.responsavel.nome)}{o.categoria ? ` · ${o.categoria}` : ""}</small></button>
      <em>{seloDaAtrasada(o.dia, hoje)}</em>
    </li>)}</ul>
    {itens.length > mostradas.length ? <button type="button" className={styles.verMais} onClick={verNoQuadro}>Ver as {itens.length} no quadro</button> : null}
  </section>;
}

function CartaoNaLinha({ o, proxima, aoAbrir, aoConcluir }: { o: OcorrenciaDeTarefa; proxima: boolean; aoAbrir: () => void; aoConcluir: () => void }) {
  const concluida = o.situacao === "concluida";
  const total = o.instrucoes.length;
  const feitos = concluida ? o.conclusao?.checklist.filter((c) => c.feito).length ?? 0 : o.checklistFeito.length;
  return <div className={`${styles.cartaoDaLinha} ${concluida ? styles.cartaoFeito : ""} ${proxima ? styles.cartaoProximo : ""}`}>
    <div className={styles.cartaoPrazo}>
      <b>{textoDaHora(o)}</b>
      {concluida ? <CheckCircle2 size={15} strokeWidth={1.5} absoluteStrokeWidth aria-label="Concluída" />
        : <button type="button" className={styles.bolinhaDoCartao} aria-label={`Concluir ${o.titulo}`} disabled={!o.acoesPermitidas.includes("concluir")} onClick={aoConcluir} />}
    </div>
    <button type="button" className={styles.cartaoTitulo} onClick={aoAbrir}>{o.titulo}</button>
    <BarraDoChecklist total={total} feitos={feitos} fina />
  </div>;
}

/** Várias tarefas no mesmo horário viram um cartão só: a hora da primeira, "+N" no canto e, no clique, a lista com cada uma. */
function GrupoDeCartoes({ itens, proximaId, aoAbrir }: { itens: readonly OcorrenciaDeTarefa[]; proximaId: string | null; aoAbrir: (o: OcorrenciaDeTarefa) => void }) {
  const [aberto, setAberto] = useState(false);
  const primeira = itens[0]!;
  const feitas = itens.filter((o) => o.situacao === "concluida").length;
  const todasFeitas = feitas === itens.length;
  const comProxima = itens.some((o) => o.id === proximaId);
  return <PopoverPrimitive.Root open={aberto} onOpenChange={setAberto}>
    <PopoverPrimitive.Trigger asChild>
      <button type="button" className={`${styles.cartaoDaLinha} ${styles.cartaoGrupo} ${todasFeitas ? styles.cartaoFeito : ""} ${comProxima ? styles.cartaoProximo : ""}`}
        aria-label={`${itens.length} tarefas a partir das ${textoDaHora(primeira)}. Abrir a lista`}>
        <span className={styles.cartaoPrazo}><b>{textoDaHora(primeira)}</b><em className={styles.maisTarefas}>+{itens.length - 1}</em></span>
        <span className={styles.cartaoTitulo}>{primeira.titulo}</span>
        <BarraDoChecklist total={itens.length} feitos={feitas} fina />
      </button>
    </PopoverPrimitive.Trigger>
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content className={styles.listaDoGrupo} side="bottom" align="start" sideOffset={6} collisionPadding={12}>
        <p>{itens.length} tarefas · {feitas} {feitas === 1 ? "concluída" : "concluídas"}</p>
        <ul>{itens.map((o) => <li key={o.id}>
          <button type="button" onClick={() => { setAberto(false); aoAbrir(o); }}>
            <time>{textoDaHora(o)}</time>
            <span>{o.titulo}</span>
            {o.situacao === "concluida" ? <CheckCircle2 size={15} strokeWidth={1.5} absoluteStrokeWidth aria-label="Concluída" /> : null}
          </button>
        </li>)}</ul>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>;
}

function LinhaDoTempo({ itens, pessoas, hoje, dia, agora, proximaId, aoAbrir, aoConcluir }: { itens: readonly OcorrenciaDeTarefa[]; pessoas: readonly Pessoa[]; hoje: string; dia: string; agora: Date; proximaId: string | null; aoAbrir: (o: OcorrenciaDeTarefa) => void; aoConcluir: (o: OcorrenciaDeTarefa) => void }) {
  const trilho = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(916);
  useEffect(() => {
    const el = trilho.current;
    if (!el) return;
    const ler = () => setLargura(Math.round(el.getBoundingClientRect().width) || 916);
    ler();
    const o = new ResizeObserver(ler);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { inicio, fim, marcas } = ESCALA_DO_DIA;
  const horas = fim - inicio;
  const porHora = largura / horas;
  // O cartão tem a largura de uma coluna de 2 h (um pouco menos, para dois cartões vizinhos não se tocarem).
  const larguraDoCartao = Math.max(104, Math.round(porHora * 1.9));
  const horaAgora = horaEmDecimal(relogioNoFuso(agora).slice(11, 16));
  const diaPassado = dia < hoje;
  const doDia = dia === hoje;
  const x = (hora: number) => `${((hora - inicio) / horas) * 100}%`;
  const linhaDoAgora = doDia && horaAgora >= inicio && horaAgora <= fim;
  const passado = diaPassado || (doDia && horaAgora > inicio) ? (diaPassado || horaAgora >= fim ? "100%" : x(horaAgora)) : null;
  const nomes = new Map(pessoas.map((p) => [p.id, p.nome]));
  const ids = [...pessoas.map((p) => p.id), ...itens.map((o) => o.responsavel.id)].filter((id, i, todos) => todos.indexOf(id) === i && itens.some((o) => o.responsavel.id === id));
  // A hora do selo do agora cobre a marca que cair perto dele.
  const marcaEscondida = (h: number) => linhaDoAgora && Math.abs(h - horaAgora) * porHora < 30;
  return <div className={styles.linha} role="group" aria-label="Tarefas por pessoa e horário">
    <div className={styles.eixo}>
      <div className={styles.eixoNomes} aria-hidden="true" />
      <div ref={trilho} className={styles.eixoTrilho}>
        {marcas.map((h) => marcaEscondida(h) ? null : <span key={h} className={styles.marca} data-borda={h === inicio ? "inicio" : h === fim ? "fim" : undefined} style={{ left: x(h) }}><small>{String(h).padStart(2, "0")}:00</small></span>)}
        {linhaDoAgora ? <span className={styles.agoraSelo} style={{ left: x(horaAgora) }}><b>{relogioNoFuso(agora).slice(11, 16)}</b></span> : null}
      </div>
    </div>
    <div className={styles.rolagem} tabIndex={0} role="region" aria-label="Linhas das pessoas">
      <div className={styles.corpo}>
        {passado || linhaDoAgora ? <div className={styles.sobreposicao} aria-hidden="true">
          {passado ? <span className={styles.jaPassou} style={{ width: passado }} /> : null}
          {linhaDoAgora ? <span className={styles.agora} style={{ left: x(horaAgora) }} /> : null}
        </div> : null}
        {ids.map((id) => {
          const deles = itens.filter((o) => o.responsavel.id === id);
          const grupos = agruparNaLinha(deles.map((o) => ({ id: o.id, hora: horaDoCartao(o) })), { largura, larguraDoCartao, folga: 4 });
          const feitas = deles.filter((o) => o.situacao === "concluida").length;
          return <div key={id} className={styles.pessoaLinha}>
            <div className={styles.pessoa}><AvatarDePessoa tamanho={30} /><span><strong>{nomes.get(id) ?? deles[0]!.responsavel.nome}</strong><small>{feitas} de {deles.length}</small></span></div>
            <div className={styles.faixas}>
              {marcas.slice(1, -1).map((h) => <i key={h} className={styles.grade} style={{ left: x(h) }} aria-hidden="true" />)}
              {grupos.map((g) => {
                const dosCartoes = g.ids.map((gid) => deles.find((o) => o.id === gid)!);
                return <div key={g.ids[0]} className={styles.posicao} style={{ left: g.esquerda, ["--largura-do-cartao" as string]: `${larguraDoCartao}px` }}>
                  {dosCartoes.length === 1
                    ? <CartaoNaLinha o={dosCartoes[0]!} proxima={dosCartoes[0]!.id === proximaId} aoAbrir={() => aoAbrir(dosCartoes[0]!)} aoConcluir={() => aoConcluir(dosCartoes[0]!)} />
                    : <GrupoDeCartoes itens={dosCartoes} proximaId={proximaId} aoAbrir={aoAbrir} />}
                </div>;
              })}
            </div>
          </div>;
        })}
      </div>
    </div>
  </div>;
}

function ListaDoCelular({ itens, hoje, dia, agora, atalhos, reais, proximaId, aoAbrir, aoConcluir }: { itens: readonly OcorrenciaDeTarefa[]; hoje: string; dia: string; agora: Date; atalhos: AtalhosDaTarefa; reais: (v: string) => string; proximaId: string | null; aoAbrir: (o: OcorrenciaDeTarefa) => void; aoConcluir: (o: OcorrenciaDeTarefa) => void }) {
  const [todos, setTodos] = useState(false);
  const ordenados = [...itens].sort((a, b) => horaDoCartao(a) - horaDoCartao(b));
  const doDia = dia === hoje;
  const horaAgora = horaEmDecimal(relogioNoFuso(agora).slice(11, 16));
  const visiveis = todos ? ordenados : ordenados.slice(0, 6);
  const indiceDoAgora = doDia ? visiveis.findIndex((o) => horaDoCartao(o) > horaAgora) : -1;
  const linhas: ({ tipo: "agora" } | { tipo: "item"; o: OcorrenciaDeTarefa })[] = visiveis.map((o) => ({ tipo: "item" as const, o }));
  if (doDia) linhas.splice(indiceDoAgora === -1 ? linhas.length : indiceDoAgora, 0, { tipo: "agora" });
  return <div className={styles.listaDoCelular}>
    {linhas.map((l) => l.tipo === "agora"
      ? <div key="agora" className={styles.agoraNoCelular}><b>{relogioNoFuso(agora).slice(11, 16)}</b><i aria-hidden="true" /></div>
      : <div key={l.o.id} className={styles.itemDoCelular}>
        <time>{textoDaHora(l.o)}</time>
        <div className={`${styles.cartaoCelular} ${l.o.situacao === "concluida" ? styles.cartaoFeito : ""} ${l.o.id === proximaId ? styles.cartaoProximo : ""}`}>
          <div><button type="button" className={styles.cartaoTitulo} onClick={() => aoAbrir(l.o)}>{l.o.titulo}</button>
            {l.o.situacao === "concluida" ? <CheckCircle2 size={22} strokeWidth={1.5} absoluteStrokeWidth aria-label="Concluída" />
              : <button type="button" className={styles.bolinhaGrande} aria-label={`Concluir ${l.o.titulo}`} disabled={!l.o.acoesPermitidas.includes("concluir")} onClick={() => aoConcluir(l.o)} />}</div>
          <small>{primeiroNome(l.o.responsavel.nome)}{l.o.categoria ? ` · ${l.o.categoria}` : ""}</small>
          <BarraDoChecklist total={l.o.instrucoes.length} feitos={l.o.situacao === "concluida" ? l.o.conclusao?.checklist.filter((c) => c.feito).length ?? 0 : l.o.checklistFeito.length} fina />
          {(() => { const a = l.o.atalho ? atalhos[l.o.atalho] : null; const t = textoDoVinculo(l.o, a?.rotulo ?? null, reais); return t && a && l.o.situacao !== "concluida" ? <Link href={a.href} className={styles.vinculoCelular}>{t}<ArrowUpRight size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Link> : null; })()}
        </div>
      </div>)}
    {ordenados.length > 6 && !todos ? <button type="button" className={styles.verMaisDoDia} onClick={() => setTodos(true)}>Ver mais {ordenados.length - 6}</button> : null}
  </div>;
}

/**
 * A visão Dia (Figma 01E): a próxima tarefa com a contagem, a equipe de hoje, as atrasadas e a linha do tempo por pessoa, com a faixa dos dias
 * da semana. No celular, a linha do tempo vira uma lista por horário.
 */
export function DiaDaEquipe(p: Props) {
  const agora = useAgora(p.agoraInicial);
  const atrasadas = p.itensDeHoje.filter((o) => o.situacao === "atrasada").sort((a, b) => Date.parse(a.prazoEm) - Date.parse(b.prazoEm));
  const proxima = proximaTarefa(p.itensDeHoje, p.hoje, agora);
  const doDia = p.itensDaSemana.filter((o) => o.dia === p.diaDaFaixa);
  const feitas = doDia.filter((o) => o.situacao === "concluida").length;
  const faixa = faixaDaSemana(p.diaDaFaixa, p.itensDaSemana);
  return <div className={styles.dia}>
    <div className={styles.agoraGrade}>
      {proxima ? <ProximaTarefa o={proxima} agora={agora} atalhos={p.atalhos} reais={p.reais} aoConcluir={() => p.aoConcluir(proxima)} aoAbrir={() => p.aoAbrir(proxima)} aoMarcarItem={(i) => p.aoMarcarItem(proxima, i)} /> : <SemProxima />}
      <EquipeHoje itensDeHoje={p.itensDeHoje} hoje={p.hoje} pessoas={p.pessoas} />
    </div>
    <Atrasadas itens={atrasadas} hoje={p.hoje} aoAbrir={p.aoAbrir} aoConcluir={p.aoConcluir} verNoQuadro={p.verAtrasadasNoQuadro} />
    <section className={styles.linhaDoDia} aria-label="Linha do dia">
      <header>
        <div><h2>{tituloDoDia(p.diaDaFaixa)}</h2><p>{resumoDoDia(doDia.length - feitas, feitas)}</p></div>
        <div className={styles.semana}>
          <button type="button" aria-label="Semana anterior" onClick={() => p.aoMudarSemana(-1)}><ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
          <div role="tablist" aria-label="Dias da semana">{faixa.map((d) => <button key={d.dia} type="button" role="tab" aria-selected={d.dia === p.diaDaFaixa} className={styles.diaDaSemana} onClick={() => p.aoEscolherDia(d.dia)}>
            <small>{d.semana}</small><strong>{d.numero}</strong><span aria-hidden="true">{Array.from({ length: d.pontos }, (_, i) => <i key={i} />)}</span></button>)}</div>
          <button type="button" aria-label="Próxima semana" onClick={() => p.aoMudarSemana(1)}><ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
        </div>
      </header>
      {p.erroDaSemana ? <p className={styles.erro} role="alert">{p.erroDaSemana}</p> : null}
      {doDia.length === 0 ? <div className={styles.vazio} aria-busy={p.carregandoSemana}><strong>{p.carregandoSemana ? "Carregando a semana…" : "Nenhuma tarefa neste dia"}</strong></div> : <>
        <div className={styles.soDesktop}><LinhaDoTempo itens={doDia} pessoas={p.pessoas} hoje={p.hoje} dia={p.diaDaFaixa} agora={agora} proximaId={proxima?.id ?? null} aoAbrir={p.aoAbrir} aoConcluir={p.aoConcluir} /></div>
        <div className={styles.soCelular}><ListaDoCelular itens={doDia} hoje={p.hoje} dia={p.diaDaFaixa} agora={agora} atalhos={p.atalhos} reais={p.reais} proximaId={proxima?.id ?? null} aoAbrir={p.aoAbrir} aoConcluir={p.aoConcluir} /></div>
      </>}
    </section>
  </div>;
}
