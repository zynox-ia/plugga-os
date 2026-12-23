"use client";

import type { Deal, Pipeline, PipelinePerson } from "@plugga/shared";
import { Clock, Kanban, Plus } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { COREOGRAFIA, useEntrada } from "../../lib/movimento";
import { somaDosValores, valorCurto } from "../../lib/negocios";
import { CartaoDeNegocio } from "./cartao-de-negocio";
import type { AcoesDoNegocio } from "./quadro-do-pipeline";
import { useArrastoKanban } from "./use-arrasto-kanban";
import styles from "./quadro-kanban.module.css";

const comCor = (cor: string) => ({ "--cor": cor }) as CSSProperties;

/** Informa se ainda há cartões abaixo da dobra do corpo da coluna (liga o esmaecido do rodapé). */
function useRolaMais(corpo: RefObject<HTMLDivElement | null>) {
  const [rolaMais, setRolaMais] = useState(false);
  useEffect(() => {
    const el = corpo.current;
    if (!el) return;
    const atualizar = () => setRolaMais(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
    atualizar();
    el.addEventListener("scroll", atualizar, { passive: true });
    const tamanho = new ResizeObserver(atualizar);
    tamanho.observe(el);
    const filhos = new MutationObserver(atualizar);
    filhos.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", atualizar);
      tamanho.disconnect();
      filhos.disconnect();
    };
  }, [corpo]);
  return rolaMais;
}

type EtapaDoQuadro = Pipeline["stages"][number];

function ColunaDaEtapa({
  etapa,
  daEtapa,
  pipeline,
  responsaveis,
  acoes,
  arrasto,
  alvo,
  comecar,
  terminar,
}: {
  etapa: EtapaDoQuadro;
  daEtapa: Deal[];
  pipeline: Pipeline;
  responsaveis: PipelinePerson[];
  acoes: AcoesDoNegocio;
  arrasto: ReturnType<typeof useArrastoKanban>["arrasto"];
  alvo: ReturnType<typeof useArrastoKanban>["alvo"];
  comecar: ReturnType<typeof useArrastoKanban>["comecar"];
  terminar: ReturnType<typeof useArrastoKanban>["terminar"];
}) {
  const corpoRef = useRef<HTMLDivElement>(null);
  const rolaMais = useRolaMais(corpoRef);
  const alvoDaEtapa = alvo?.etapaId === etapa.id;
  const espaco = <div className={styles.insercao} data-testid="kanban-insercao" aria-hidden="true" style={{ height: arrasto?.altura }} />;

  return (
    <section
      className={styles.coluna}
      data-rola-mais={rolaMais}
      data-coluna-etapa=""
      data-etapa-id={etapa.id}
      aria-labelledby={`etapa-${etapa.id}`}
      style={comCor(etapa.color)}
      onDragOver={(evento) => { if (arrasto) evento.preventDefault(); }}
      onDrop={(evento) => {
        if (!arrasto || !alvoDaEtapa) return;
        evento.preventDefault();
        void acoes.moverEtapa(arrasto.negocio, etapa.id, alvo.antesDeId);
        terminar();
      }}
    >
      <header className={styles.topo} data-coluna-topo="">
        <div className={styles.linha1}>
          <div className={styles.titulo}>
            <Kanban size={16} strokeWidth={1.3} absoluteStrokeWidth className={styles.tituloIcone} style={{ color: etapa.color }} aria-hidden="true" />
            <h3 id={`etapa-${etapa.id}`}>{etapa.name}</h3>
          </div>
          <div className={styles.acoesTopo}>
            <span className={styles.quantidade} data-coluna-quantidade="" aria-label={`${daEtapa.length} negócios`}>
              {String(daEtapa.length).padStart(2, "0")}
            </span>
            {acoes.pode.criar ? (
              <button
                type="button"
                className={styles.novo}
                aria-label={`Novo lead em ${etapa.name}`}
                title={`Novo lead em ${etapa.name}`}
                onClick={() => acoes.novoNaEtapa(etapa.id)}
              >
                <Plus size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <div className={styles.linha2} data-coluna-meta="">
          <span className={styles.soma}>{valorCurto(somaDosValores(daEtapa))}</span>
          {etapa.staleAfterDays !== null ? (
            <span className={styles.prazo} title={`O negócio aparece como parado depois de ${etapa.staleAfterDays} dias nesta etapa`}>
              <Clock size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" />
              {etapa.staleAfterDays}d
            </span>
          ) : null}
        </div>
      </header>

      <div ref={corpoRef} className={styles.corpo} data-corpo-etapa role="region" aria-label={`Negócios em ${etapa.name}`} tabIndex={0}>
        {daEtapa.length > 0 ? (
          daEtapa.map((negocio) => (
            <Fragment key={negocio.id}>
              {alvoDaEtapa && alvo.antesDeId === negocio.id ? espaco : null}
              <div
                data-cartao-id={negocio.id}
                className={`${styles.cartao} plg-lift${arrasto?.negocio.id === negocio.id ? ` ${styles.origem}` : ""}`}
                style={arrasto?.negocio.id === negocio.id ? { width: arrasto.largura } : undefined}
              >
                <CartaoDeNegocio
                  pessoas={responsaveis}
                  negocio={negocio}
                  pipeline={pipeline}
                  acoes={acoes}
                  arrastando={arrasto?.negocio.id === negocio.id}
                  aoComecarArrasto={(elemento) => comecar(negocio, elemento)}
                  aoTerminarArrasto={terminar}
                />
              </div>
            </Fragment>
          ))
        ) : (
          !alvoDaEtapa ? <p className={styles.vazia}>{arrasto ? "Solte aqui" : "Sem negócios nesta etapa"}</p> : null
        )}
        {alvoDaEtapa && alvo.antesDeId === null ? espaco : null}
      </div>
    </section>
  );
}

/**
 * Kanban: uma coluna por etapa, com contagem e soma dos valores.
 * Arrastar um card entre colunas altera sua etapa.
 */
export function KanbanDoPipeline({
  pipeline,
  responsaveis = [],
  negocios,
  acoes,
  colunasRef,
}: {
  pipeline: Pipeline;
  responsaveis?: PipelinePerson[];
  negocios: Deal[];
  acoes: AcoesDoNegocio;
  colunasRef?: RefObject<HTMLDivElement | null>;
}) {
  const internoRef = useRef<HTMLDivElement>(null);
  const refEfetivo = colunasRef ?? internoRef;
  const { arrasto, alvo, comecar, terminar } = useArrastoKanban(refEfetivo);
  const areaRef = useRef<HTMLDivElement>(null);
  // Entrada (PLU-325): topo das colunas, cartões em onda diagonal (coluna +
  // posição, com teto) e as contagens saltando no fim. Só na montagem.
  useEntrada(areaRef, (passos) => {
    passos.itens("[data-coluna-topo], [data-coluna-meta]", COREOGRAFIA.kanban.colunas);
    passos.cartoesEmOnda(passos.alvos("[data-coluna-etapa]").flatMap((coluna, indiceDaColuna) =>
      [...coluna.querySelectorAll<HTMLElement>("[data-cartao-id]")].map((el, posicao) => ({ el, onda: indiceDaColuna + posicao }))), COREOGRAFIA.kanban.cartoes);
    passos.pilulas("[data-coluna-quantidade]", COREOGRAFIA.kanban.pilulas);
  });

  return (
    <div className={styles.areaColunas} ref={areaRef} data-quadro-area="" data-plg-raiz="">
      <div
        className={`${styles.colunas}${arrasto ? ` ${styles.rolando}` : ""}`}
        ref={refEfetivo}
        data-quadro-colunas=""
        tabIndex={0}
        role="region"
        aria-label="Etapas do pipeline"
      >
        {pipeline.stages.map((etapa) => (
          <ColunaDaEtapa
            key={etapa.id}
            etapa={etapa}
            daEtapa={negocios.filter((n) => n.stageId === etapa.id)}
            pipeline={pipeline}
            responsaveis={responsaveis}
            acoes={acoes}
            arrasto={arrasto}
            alvo={alvo}
            comecar={comecar}
            terminar={terminar}
          />
        ))}
      </div>
    </div>
  );
}
