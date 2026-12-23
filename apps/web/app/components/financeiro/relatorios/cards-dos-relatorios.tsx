"use client";

import { CircleAlert, User } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { tamanhoDoValor, textoDoTotal, type CardDoRelatorio } from "../../../lib/relatorios-tela";
import estilos from "./cards-dos-relatorios.module.css";
import { MiniaturaDoCard } from "./miniaturas";
import { AcoesDaLinha, CaixaDeMarcar, ICONE, IconeDoTipoDeRelatorio, RodapeDaLista, type AcoesDoRelatorio } from "./pecas-dos-relatorios";

/** Onde o "Fundo · Formas" da Plugga cai em cada capa (as seis posições do Figma 07A, em rodízio): cada card fica com um recorte diferente. */
const FORMAS = ["-440px -600px", "-700px -600px", "-200px -600px", "-900px -600px", "-560px -600px", "-320px -600px"] as const;

/** A visão em Cards (Figma 07A): cada relatório é um card com a miniatura do modelo, o resultado, o período e o autor. A página é de 6 (4 no celular). */
export function CardsDosRelatorios({ cards, total, pagina, paginas, tamanho, selecionando, marcados, acoes, aoAlternar, aoMudarPagina }: {
  cards: readonly CardDoRelatorio[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  selecionando: boolean;
  marcados: readonly string[];
  acoes: AcoesDoRelatorio;
  aoAlternar: (id: string) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  return <div className={estilos.conjunto}>
    <ul className={estilos.grade} aria-label="Relatórios">
      {cards.map((c, i) => {
        const marcado = marcados.includes(c.id);
        const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(c.id); else acoes.aoVer(c.id); };
        return <li key={c.id} className={estilos.item} style={{ "--i": i, "--forma": FORMAS[i % FORMAS.length] } as CSSProperties}>
          <article className={estilos.card} data-relatorio={c.id} data-selecionado={marcado ? "true" : undefined} aria-label={`${c.nome}, ${c.modeloNome}`} onClick={abrir}>
            <div className={estilos.capa}>
              {selecionando ? <span className={estilos.marca}><CaixaDeMarcar marcada={marcado} rotulo={`Selecionar o relatório ${c.nome}`} aoMudar={() => aoAlternar(c.id)} /></span> : null}
              {c.erro
                ? <div className={estilos.erro} role="alert"><CircleAlert size={20} {...ICONE} /><span>{c.erro}</span></div>
                : <MiniaturaDoCard miniatura={c.miniatura} relatorioId={c.id} />}
            </div>
            <div className={estilos.conteudo}>
              <div className={estilos.nome}>
                <button type="button" className={estilos.titulo} title={c.nome} onClick={() => (selecionando ? aoAlternar(c.id) : acoes.aoVer(c.id))}>{c.nome}</button>
                <span className={estilos.modelo}><IconeDoTipoDeRelatorio modelo={c.modelo} size={14} /><span>{c.modeloNome}</span></span>
              </div>
              <div className={estilos.resultado}>
                <div className={estilos.valor} data-valor>
                  <span>{c.rotuloDoTotal}</span>
                  <strong data-tom={c.tom === "negativo" ? "negativo" : c.total === null ? "neutro" : undefined} data-tamanho={tamanhoDoValor(textoDoTotal(c.total), [13, 15])}>{textoDoTotal(c.total)}</strong>
                </div>
                {c.erro ? null : <div className={estilos.periodo}><strong>{c.periodo}</strong><span>{c.empresa}</span></div>}
              </div>
              <div className={estilos.rodape}>
                <span className={estilos.autor} title={c.autor}><span className={estilos.avatar} aria-hidden="true"><User size={12} {...ICONE} /></span><span>{c.autor}</span></span>
                <AcoesDaLinha card={c} acoes={acoes} classe={estilos.acoesDoCard} />
              </div>
            </div>
          </article>
        </li>;
      })}
    </ul>
    <RodapeDaLista solto pagina={pagina} paginas={paginas} mostradas={cards.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
