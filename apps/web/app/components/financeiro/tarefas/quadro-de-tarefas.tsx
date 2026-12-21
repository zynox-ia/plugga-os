"use client";

import type { ColunaDoQuadroDeTarefas, OcorrenciaDeTarefa } from "@plugga/shared";
import { Activity, ArrowUpRight, Check, CheckCircle2, CircleAlert, Clock, Ellipsis, Eye, ListTodo, Paperclip } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { horaDaPessoa } from "../../../lib/fuso";
import { colunasDoQuadro, seloDaAtrasada, textoDoVinculo } from "../../../lib/painel-de-tarefas";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { AvatarDePessoa, BarraDoChecklist, iconeDaCategoria, ROTULO_DA_EMPRESA_DO_CARD } from "./pecas-de-tarefas";
import styles from "./quadro-de-tarefas.module.css";

export type AtalhosDaTarefa = Partial<Record<NonNullable<OcorrenciaDeTarefa["atalho"]>, { href: string; rotulo: string }>>;

const COLUNAS: readonly { id: ColunaDoQuadroDeTarefas; titulo: string; curto: string; icone: typeof Clock; cor: string; vazio: string }[] = [
  { id: "atrasadas", titulo: "Atrasadas", curto: "Atrasadas", icone: CircleAlert, cor: "#B42318", vazio: "Nenhuma atrasada." },
  { id: "a_fazer", titulo: "A fazer", curto: "A fazer", icone: Clock, cor: "#003333", vazio: "Nada a fazer por enquanto." },
  { id: "em_andamento", titulo: "Em andamento", curto: "Em andamento", icone: Activity, cor: "#007C5F", vazio: "Nada em andamento." },
  { id: "concluidas", titulo: "Concluídas", curto: "Concluídas", icone: CheckCircle2, cor: "#00AF88", vazio: "Nada concluído hoje." },
];

type Props = {
  itens: readonly OcorrenciaDeTarefa[];
  hoje: string;
  atalhos: AtalhosDaTarefa;
  reais: (valor: string) => string;
  selecionando: boolean;
  selecionadas: readonly string[];
  aoAlternarSelecao: (id: string) => void;
  aoAbrir: (o: OcorrenciaDeTarefa) => void;
  aoConcluir: (o: OcorrenciaDeTarefa) => void;
  aoMarcarItem: (o: OcorrenciaDeTarefa, indice: number) => void;
};

function CartaoDeTarefa({ o, hoje, atalhos, reais, selecionando, selecionada, aoAlternarSelecao, aoAbrir, aoConcluir, aoMarcarItem }: Omit<Props, "itens" | "selecionadas"> & { o: OcorrenciaDeTarefa; selecionada: boolean }) {
  const atrasada = o.situacao === "atrasada";
  const concluida = o.situacao === "concluida";
  const emAndamento = !concluida && !atrasada && o.checklistFeito.length > 0;
  const Icone = iconeDaCategoria(o.categoria);
  const atalho = o.atalho ? atalhos[o.atalho] ?? null : null;
  const textoDoChip = concluida && o.conclusao?.resultado ? o.conclusao.resultado : textoDoVinculo(o, atalho?.rotulo ?? null, reais);
  const total = o.instrucoes.length;
  const feitos = concluida ? o.conclusao?.checklist.filter((c) => c.feito).length ?? 0 : o.checklistFeito.length;
  const evidencias = o.conclusao?.evidencias.length ?? 0;
  const horario = concluida && o.conclusao ? horaDaPessoa(o.conclusao.em) : horaDaPessoa(o.prazoEm);
  const podeConcluir = o.acoesPermitidas.includes("concluir");

  return <article className={`${styles.cartao} ${atrasada ? styles.cartaoAtrasado : ""} ${concluida ? styles.cartaoConcluido : ""} ${selecionada ? styles.cartaoSelecionado : ""}`} aria-label={o.titulo}>
    <div className={styles.topo}>
      {selecionando && !concluida
        ? <label className={styles.marcar}><input type="checkbox" checked={selecionada} onChange={() => aoAlternarSelecao(o.id)} aria-label={`Selecionar ${o.titulo}`} /><span aria-hidden="true"><Check size={12} strokeWidth={2.2} /></span></label>
        : <span className={`${styles.icone} ${atrasada ? styles.iconeAtrasado : ""}`} aria-hidden="true"><Icone size={17} strokeWidth={1.3} absoluteStrokeWidth /></span>}
      <span className={styles.categoria}><strong>{o.categoria ?? ROTULO_DA_EMPRESA_DO_CARD[o.empresa]}</strong>{o.categoria ? <small>{ROTULO_DA_EMPRESA_DO_CARD[o.empresa]}</small> : null}</span>
      <span className={`${styles.prazo} ${atrasada ? styles.prazoAtrasado : ""} ${concluida ? styles.prazoConcluido : ""}`}>{atrasada ? seloDaAtrasada(o.dia, hoje) : horario}</span>
    </div>
    <button type="button" className={styles.titulo} onClick={() => aoAbrir(o)}>{o.titulo}</button>
    {textoDoChip ? (atalho && !concluida
      ? <Link href={atalho.href} className={styles.vinculo}><span>{textoDoChip}</span><ArrowUpRight size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Link>
      : <span className={styles.vinculo}><span>{textoDoChip}</span>{concluida ? <Check size={14} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}</span>) : null}
    {total > 0 ? <div className={styles.checklist}>
      <BarraDoChecklist total={total} feitos={feitos} />
      {emAndamento && podeConcluir ? <ul>{o.instrucoes.map((item, i) => {
        const feito = o.checklistFeito.includes(i);
        return <li key={i}><button type="button" className={feito ? styles.itemFeito : ""} aria-pressed={feito} onClick={() => aoMarcarItem(o, i)}>
          {feito ? <CheckCircle2 size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <span className={styles.bolinha} aria-hidden="true" />}<span>{item.texto}</span></button></li>;
      })}</ul> : null}
    </div> : null}
    <div className={styles.rodape}>
      <span className={styles.pessoa}><AvatarDePessoa /><span>{o.responsavel.nome}</span></span>
      <span className={styles.mais}>
        {concluida && evidencias > 0 ? <span className={styles.contagem}><Paperclip size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{evidencias}</span>
          : total > 0 ? <span className={styles.contagem}><ListTodo size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{feitos} de {total}</span> : null}
        <MenuDeAcoes rotulo={`Ações de ${o.titulo}`} gatilho={<button type="button" className={styles.reticencias} aria-label={`Ações de ${o.titulo}`}><Ellipsis size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}
          itens={[{ rotulo: "Ver detalhes", icone: Eye, aoEscolher: () => aoAbrir(o) }, ...(podeConcluir ? [{ rotulo: "Concluir tarefa", icone: Check, aoEscolher: () => aoConcluir(o) }] : [])]} />
      </span>
    </div>
  </article>;
}

/**
 * O quadro de quatro colunas (Figma 01F e 01G): Atrasadas, A fazer, Em andamento e Concluídas. No celular, uma coluna por vez, escolhida por
 * quatro abas só de ícone (a aberta mostra o nome). Com a seleção ligada, cada card ganha uma caixa de marcar.
 */
export function QuadroDeTarefas(props: Props) {
  const colunas = colunasDoQuadro(props.itens);
  const [aberta, setAberta] = useState<ColunaDoQuadroDeTarefas>("a_fazer");
  return <div className={styles.quadro}>
    <div className={styles.abas} role="tablist" aria-label="Colunas do quadro">
      {COLUNAS.map((c) => <button key={c.id} type="button" role="tab" aria-selected={aberta === c.id} aria-label={c.titulo} className={styles.aba} onClick={() => setAberta(c.id)}>
        <c.icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{aberta === c.id ? <span>{c.curto}</span> : null}
      </button>)}
    </div>
    <div className={styles.colunas}>
      {COLUNAS.map((c) => <section key={c.id} className={`${styles.coluna} ${aberta === c.id ? styles.colunaAberta : ""}`} aria-label={c.titulo}>
        <header className={styles.colunaTopo}>
          <div><c.icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" style={{ color: c.cor === "#003333" ? "#003333" : c.cor }} /><h2>{c.titulo}</h2><b>{colunas[c.id].length}</b></div>
          <i style={{ background: c.cor }} aria-hidden="true" />
        </header>
        {colunas[c.id].length === 0 ? <p className={styles.vazio}>{c.vazio}</p> : colunas[c.id].map((o) => <CartaoDeTarefa key={o.id} {...props} o={o} selecionada={props.selecionadas.includes(o.id)} />)}
      </section>)}
    </div>
  </div>;
}
