"use client";

import { ArrowDown, ArrowUp, User } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { acimaDoOrcamento, consumoDoOrcamento, rotuloDoProjeto, semMovimento, valorDoCentro, type FormatoDoResumo } from "../../../lib/centro-de-custo-tela";
import type { Projeto } from "../../../lib/centro-de-custo";
import { CaixaDeSelecao } from "../notas-fiscais/pecas-das-notas";
import estilos from "./cards-dos-projetos.module.css";
import { AcoesDoProjeto, ICONE, IconeDoTipo, RodapeDaLista, SeloDaSituacao, TipoEEmpresa } from "./pecas-do-centro";

/** Onde o "Fundo · Formas" da Plugga cai em cada capa (as seis posições do Figma 06A, em rodízio): cada card fica com um recorte diferente. */
const FORMAS = ["-440px -600px", "-760px -380px", "-250px -420px", "-600px -250px", "-120px -560px", "-900px -300px"] as const;

export type AcoesDosCards = {
  aoVer: (p: Projeto) => void;
  aoExportar: (p: Projeto, formato: FormatoDoResumo) => void;
};

function BarraDoOrcamento({ projeto }: { projeto: Projeto }) {
  const c = consumoDoOrcamento(projeto.resumo);
  if (!c) return <div className={estilos.consumo}>
    <span className={estilos.trilho} data-vazio="true" aria-hidden="true" />
    <div className={estilos.legenda}><span>Sem orçamento definido</span></div>
  </div>;
  const r = projeto.resumo;
  const rotulo = `Orçamento de ${valorDoCentro(c.orcamento)}: ${c.percentual}% comprometido, ${valorDoCentro(r.gasto)} já saiu${r.aPagar ? ` e ${valorDoCentro(r.aPagar)} a pagar` : ""}.`;
  return <div className={estilos.consumo}>
    <span className={estilos.trilho} data-estourou={c.estourou ? "true" : undefined} role="img" aria-label={rotulo}>
      <span className={estilos.aPagar} style={{ width: `${c.comprometido}%` }} />
      <span className={estilos.saiu} style={{ width: `${c.saiu}%` }} />
    </span>
    <div className={estilos.legenda} aria-hidden="true"><span data-estourou={c.estourou ? "true" : undefined}>{c.percentual}% do orçamento</span><span>{valorDoCentro(c.orcamento)}</span></div>
  </div>;
}

/** A visão em Cards (Figma 06A): cada projeto é um card com a capa, o resultado, o orçamento consumido e o responsável. A página é de 6 (3 no celular). */
export function CardsDosProjetos({ projetos, total, pagina, paginas, tamanho, selecionando, marcados, acoes, aoAlternar, aoMudarPagina }: {
  projetos: readonly Projeto[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  selecionando: boolean;
  marcados: readonly string[];
  acoes: AcoesDosCards;
  aoAlternar: (id: string) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  return <div className={estilos.conjunto}>
    <ul className={estilos.grade} aria-label="Projetos">
      {projetos.map((p, i) => {
        const r = p.resumo;
        const marcado = marcados.includes(p.id);
        const parado = semMovimento(p);
        const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(p.id); else acoes.aoVer(p); };
        return <li key={p.id} className={estilos.item} style={{ "--i": i, "--forma": FORMAS[i % FORMAS.length] } as CSSProperties}>
          <article className={estilos.card} data-projeto={p.id} data-selecionado={marcado ? "true" : undefined} aria-label={rotuloDoProjeto(p)} onClick={abrir}>
            <div className={estilos.capa}>
              {selecionando ? <CaixaDeSelecao marcada={marcado} rotulo={`Selecionar o projeto ${p.nome}`} aoMudar={() => aoAlternar(p.id)} /> : null}
              <span className={estilos.icone} aria-hidden="true"><IconeDoTipo projeto={p} size={22} /></span>
              <SeloDaSituacao situacao={p.situacao} tom="claro" />
            </div>
            <div className={estilos.conteudo}>
              <div className={estilos.nome}>
                <button type="button" className={estilos.titulo} title={p.nome} onClick={() => (selecionando ? aoAlternar(p.id) : acoes.aoVer(p))}>{p.nome}</button>
                <TipoEEmpresa projeto={p} />
              </div>
              <div className={estilos.resultado}>
                <div className={estilos.valor}>
                  <span>Resultado</span>
                  {/* Sem movimento o card fica limpo: um traço discreto e o texto no lugar do valor, e nada de recebido e gasto zerados. */}
                  {parado
                    ? <p className={estilos.semMovimento}><span className={estilos.traco} aria-hidden="true" />Sem movimento</p>
                    : <strong data-tom={r.resultado < 0 ? "negativo" : undefined}>{valorDoCentro(r.resultado)}</strong>}
                </div>
                {parado ? null : <dl className={estilos.fluxo}>
                  <div><dt className="sr-only">Recebido</dt><dd><ArrowDown size={12} {...ICONE} />{valorDoCentro(r.recebido)}</dd></div>
                  <div><dt className="sr-only">Gasto</dt><dd><ArrowUp size={12} {...ICONE} />{valorDoCentro(r.gasto)}</dd></div>
                </dl>}
              </div>
              <BarraDoOrcamento projeto={p} />
              {acimaDoOrcamento(p) ? <span className="sr-only">Acima do orçamento</span> : null}
              <div className={estilos.rodape}>
                <span className={estilos.responsavel} title={p.responsavel ?? undefined}><span className={estilos.avatar} aria-hidden="true"><User size={12} {...ICONE} /></span><span>{p.responsavel ?? "Sem responsável"}</span></span>
                <AcoesDoProjeto projeto={p} acoes={acoes} classe={estilos.acoesDoCard} />
              </div>
            </div>
          </article>
        </li>;
      })}
    </ul>
    <RodapeDaLista solto pagina={pagina} paginas={paginas} mostradas={projetos.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
