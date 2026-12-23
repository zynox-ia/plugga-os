"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, CircleAlert } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { valorDoCentro, type CardDoRelatorio, type ColunaDaLista, type FiltrosDaTela } from "../../../lib/relatorios-tela";
import estilos from "./lista-dos-relatorios.module.css";
import { AcoesDaLinha, CaixaDeMarcar, ICONE, IconeDoTipoDeRelatorio, RiscosDoResumo, RodapeDaLista, SeloDoTotal, type AcoesDoRelatorio } from "./pecas-dos-relatorios";

function CabecalhoOrdenavel({ coluna, rotulo, filtros, aoOrdenar }: { coluna: ColunaDaLista; rotulo: string; filtros: Pick<FiltrosDaTela, "ordenar" | "direcao">; aoOrdenar: (c: ColunaDaLista) => void }) {
  const ativa = filtros.ordenar === coluna;
  const Seta = !ativa ? ArrowUpDown : filtros.direcao === "asc" ? ArrowUp : ArrowDown;
  const proxima = !ativa ? "crescente" : filtros.direcao === "asc" ? "decrescente" : "a ordem de sempre";
  return <button type="button" className={estilos.ordenar} data-ativa={ativa ? "true" : undefined} onClick={() => aoOrdenar(coluna)} aria-label={`${rotulo}: ordenar, próximo clique ${proxima}`}>
    <span>{rotulo}</span><Seta size={12} {...ICONE} />
  </button>;
}

/** A primeira linha do resumo: gasto e recebido, ou o nome do maior item e a parte dele. */
function ValoresDoResumo({ card }: { card: CardDoRelatorio }) {
  const l = card.linha;
  if (l.tipo === "lados") return <span className={estilos.valores}>
    <span className={estilos.apoio}><ArrowUp size={12} {...ICONE} />{valorDoCentro(l.saidas)}</span>
    <span className={estilos.destaque}><ArrowDown size={12} {...ICONE} />{valorDoCentro(l.entradas)}</span>
  </span>;
  if (l.tipo === "parte") return <span className={estilos.valores}><span className={estilos.apoio} title={l.rotulo}>{l.rotulo}</span><span className={estilos.destaque}>{Math.round(l.parte * 100)}%</span></span>;
  return <span className={estilos.valores}><span className={estilos.apoio}>Sem movimento</span></span>;
}

/** A tabela da Lista (Figma 07B e 07C): ordena por Relatório e Total, seleção com caixa e o rodapé com a paginação. */
export function ListaDosRelatorios({ cards, total, pagina, paginas, tamanho, filtros, selecionando, marcados, acoes, aoAlternar, aoAlternarPagina, aoOrdenar, aoMudarPagina }: {
  cards: readonly CardDoRelatorio[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  filtros: Pick<FiltrosDaTela, "ordenar" | "direcao">;
  selecionando: boolean;
  marcados: readonly string[];
  acoes: AcoesDoRelatorio;
  aoAlternar: (id: string) => void;
  aoAlternarPagina: () => void;
  aoOrdenar: (c: ColunaDaLista) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  const todas = cards.length > 0 && cards.every((c) => marcados.includes(c.id));
  const algumas = cards.some((c) => marcados.includes(c.id));
  return <div className={estilos.tabela} data-selecionando={selecionando ? "true" : undefined} role="table" aria-label="Relatórios" aria-rowcount={total}>
    <div className={estilos.cabecalho} role="row">
      {selecionando ? <div role="columnheader" className={estilos.celulaDeMarca}><CaixaDeMarcar marcada={todas} parcial={algumas} rotulo="Selecionar todos os relatórios da página" aoMudar={aoAlternarPagina} /></div> : null}
      <div role="columnheader"><CabecalhoOrdenavel coluna="relatorio" rotulo="Relatório" filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.colPeriodo}><span className={estilos.rotuloDaColuna}>Período</span></div>
      <div role="columnheader" className={estilos.colResumo}>
        <span className={estilos.cabecalhoDoResumo}>
          <span className={estilos.rotuloDaColuna}>Resumo</span>
          <span className={estilos.cabecalhoDoTotal}><CabecalhoOrdenavel coluna="total" rotulo="Total" filtros={filtros} aoOrdenar={aoOrdenar} /></span>
        </span>
      </div>
      <div role="columnheader" className={estilos.colAcoes}><span className={estilos.rotuloDaColuna}>Ações</span></div>
    </div>
    {selecionando ? <label className={estilos.selecionarTodos}><CaixaDeMarcar marcada={todas} parcial={algumas} rotulo="Selecionar todos os relatórios da página (celular)" aoMudar={aoAlternarPagina} /><span>Selecionar todos</span></label> : null}
    {cards.map((c, i) => {
      const marcado = marcados.includes(c.id);
      const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(c.id); else acoes.aoVer(c.id); };
      return <div key={c.id} className={estilos.linha} role="row" data-relatorio={c.id} data-selecionado={marcado ? "true" : undefined} style={{ "--i": i } as CSSProperties} onClick={abrir}>
        {selecionando ? <div role="cell" className={estilos.celulaDeMarca}><CaixaDeMarcar marcada={marcado} rotulo={`Selecionar o relatório ${c.nome}`} aoMudar={() => aoAlternar(c.id)} /></div> : null}
        <div role="cell" className={estilos.celulaDoRelatorio}>
          <span className={estilos.icone} aria-hidden="true"><IconeDoTipoDeRelatorio modelo={c.modelo} size={16} /></span>
          <span className={estilos.textos}>
            <button type="button" className={estilos.titulo} title={c.nome} onClick={() => (selecionando ? aoAlternar(c.id) : acoes.aoVer(c.id))}>{c.nome}</button>
            <span className={estilos.modelo}>{c.modeloNome}</span>
            <span className={estilos.periodoNoCelular}>{c.erro ? null : c.periodo}</span>
          </span>
        </div>
        <div role="cell" className={estilos.colPeriodo}>
          {c.erro ? null : <><strong>{c.periodo}</strong><span>{c.empresa}</span></>}
        </div>
        <div role="cell" className={estilos.celulaDoResumo}>
          <div className={estilos.barra}>
            {c.erro ? <span className={estilos.erro} role="alert" title={c.erro}><CircleAlert size={14} {...ICONE} />Não foi possível calcular</span> : <><ValoresDoResumo card={c} /><RiscosDoResumo linha={c.linha} /></>}
          </div>
          <div className={estilos.selo}><SeloDoTotal card={c} /></div>
          <div className={estilos.seloNoCelular}><SeloDoTotal card={c} compacto /></div>
        </div>
        <div role="cell" className={estilos.colAcoes}><AcoesDaLinha card={c} acoes={acoes} /></div>
      </div>;
    })}
    <RodapeDaLista pagina={pagina} paginas={paginas} mostradas={cards.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
