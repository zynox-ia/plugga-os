"use client";

import type { ColunaDoQuadroDeLancamentos, LancamentoResumo, QuadroFinanceiro } from "@plugga/shared";
import { CalendarDays, CircleAlert, CircleCheck, Clock, ShieldCheck, SquareCheckBig, User, type LucideIcon } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";

import { tituloEApoio, totalDaColuna, valorComSinal, vencimentoDaLinha, responsavelDaLinha } from "../../../lib/lancamentos-tela";
import { BarraRolagemMinimalista } from "../../pipelines/quadro-do-pipeline";
import { ROTULO_CURTO_DA_EMPRESA, SetaDoTipo } from "./pecas-de-lancamentos";
import estilos from "./quadro-de-lancamentos.module.css";

const COLUNAS: Record<ColunaDoQuadroDeLancamentos, { nome: string; icone: LucideIcon; vazio: string }> = {
  para_aprovar: { nome: "Para aprovar", icone: ShieldCheck, vazio: "Nenhuma despesa esperando aprovação" },
  em_aberto: { nome: "Em aberto", icone: Clock, vazio: "Nada em aberto" },
  pago: { nome: "Pago", icone: CircleCheck, vazio: "Nada pago para conciliar" },
  conciliado: { nome: "Conciliado", icone: SquareCheckBig, vazio: "Nada conciliado neste mês" },
};

function Cartao({ l, aoAbrir }: { l: LancamentoResumo; aoAbrir: (id: string) => void }) {
  const { titulo, apoio } = tituloEApoio(l);
  const v = vencimentoDaLinha(l);
  const quem = responsavelDaLinha(l);
  const vencido = v.tom === "perigo";
  return <button type="button" className={estilos.cartao} aria-label={`${l.codigo}: ${titulo}`} onClick={() => aoAbrir(l.id)}>
    <span className={estilos.cabecalhoDoCartao}>
      <span className={estilos.codigo}><SetaDoTipo tipo={l.tipo} tamanho={14} />{l.codigo}</span>
      <span className={estilos.empresa} data-empresa={l.empresa}><i aria-hidden="true" />{ROTULO_CURTO_DA_EMPRESA[l.empresa]}</span>
    </span>
    <span className={estilos.identidade}><strong title={titulo}>{titulo}</strong>{apoio ? <small title={apoio}>{apoio}</small> : null}</span>
    <span className={estilos.valor} data-tipo={l.tipo}>{valorComSinal(l, true)}</span>
    <span className={estilos.rodape}>
      <span className={estilos.responsavel}>{quem ? <><span className={estilos.avatar} aria-hidden="true"><User size={12} strokeWidth={1.2} absoluteStrokeWidth /></span>{quem}</> : <span className={estilos.semResponsavel}>—</span>}</span>
      <span className={estilos.data} data-tom={vencido ? "perigo" : undefined}>
        {vencido ? <CircleAlert size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" /> : <CalendarDays size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" />}
        {vencido ? v.relativo : v.data}
      </span>
    </span>
  </button>;
}

/** O Quadro (Figma 02C): quatro colunas de 260 px, com o total líquido de cada uma; os cards rolam dentro da coluna e o fim esmaece. */
export function QuadroDeLancamentos({ colunas, colunasRef, aoAbrir }: {
  colunas: QuadroFinanceiro["colunas"];
  colunasRef: RefObject<HTMLDivElement | null>;
  aoAbrir: (id: string) => void;
}) {
  // No celular uma coluna por vez, escolhida nas abas (Figma 02C mobile); no desktop as quatro aparecem juntas.
  const [ativa, setAtiva] = useState<ColunaDoQuadroDeLancamentos>("em_aberto");
  /** A coluna fica parada no começo da largura do quadro: a posição dela diz qual está à vista. */
  const posicaoDa = (i: number) => {
    const el = colunasRef.current;
    const alvo = el?.children[i] as HTMLElement | undefined;
    return el && alvo ? alvo.offsetLeft - (el.children[0] as HTMLElement).offsetLeft : 0;
  };
  const irPara = (id: ColunaDoQuadroDeLancamentos, comportamento: ScrollBehavior = "smooth") => {
    setAtiva(id);
    colunasRef.current?.scrollTo({ left: posicaoDa(colunas.findIndex((c) => c.id === id)), behavior: comportamento });
  };
  const aoRolar = () => {
    const el = colunasRef.current;
    if (!el || window.matchMedia("(min-width: 961px)").matches) return;
    const perto = colunas.map((c, i) => ({ id: c.id, longe: Math.abs(el.scrollLeft - posicaoDa(i)) })).sort((a, b) => a.longe - b.longe)[0];
    if (perto) setAtiva(perto.id);
  };
  // Abre em "Em aberto" também no celular.
  useEffect(() => { if (window.matchMedia("(max-width: 960px)").matches) irPara(ativa, "auto"); }, [colunas.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={estilos.quadroComAbas}>
    <BarraRolagemMinimalista containerRef={colunasRef} className={estilos.barraNoCelular} />
    <div className={estilos.abas} role="tablist" aria-label="Colunas do quadro">
      {colunas.map((c) => { const { nome, icone: Icone } = COLUNAS[c.id]; return <button key={c.id} type="button" role="tab" aria-selected={ativa === c.id} aria-label={nome} title={nome} onClick={() => irPara(c.id)}>
        <Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{nome}</span></button>; })}
    </div>
    <div className={estilos.quadro} ref={colunasRef} onScroll={aoRolar} role="group" aria-label="Quadro de lançamentos">
    {colunas.map((c) => {
      const { nome, icone: Icone, vazio } = COLUNAS[c.id];
      return <section key={c.id} className={estilos.coluna} data-ativa={ativa === c.id ? "true" : undefined} aria-label={nome}>
        <header className={estilos.topo}>
          <div><span className={estilos.nome}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{nome}</span><b>{c.quantidade}</b></div>
          <p>{c.quantidade === 0 ? "—" : totalDaColuna(c)}</p>
        </header>
        <div className={estilos.cartoes}>
          {c.itens.length === 0 ? <p className={estilos.vazio}>{vazio}</p> : c.itens.map((l) => <Cartao key={l.id} l={l} aoAbrir={aoAbrir} />)}
          {c.quantidade > c.itens.length ? <p className={estilos.teto}>Mostrando {c.itens.length} de {c.quantidade}. Use os filtros para ver os demais.</p> : null}
        </div>
        <span className={estilos.esmaecido} aria-hidden="true" />
      </section>;
    })}
    </div>
  </div>;
}
