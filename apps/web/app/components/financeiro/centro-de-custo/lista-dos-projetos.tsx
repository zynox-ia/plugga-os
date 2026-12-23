"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { acimaDoOrcamento, semMovimento, valorDoCentro, type ColunaDaLista, type FiltrosDaTela, type FormatoDoResumo } from "../../../lib/centro-de-custo-tela";
import type { Projeto } from "../../../lib/centro-de-custo";
import { CaixaDeSelecao } from "../notas-fiscais/pecas-das-notas";
import estilos from "./lista-dos-projetos.module.css";
import { AcoesDoProjeto, AvisoAcimaDoOrcamento, ICONE, IconeDoTipo, RiscosDoResultado, RodapeDaLista, SeloDaSituacao, SeloDoResultado, TipoEEmpresa } from "./pecas-do-centro";

type Alinhar = "inicio" | "centro" | "fim";

function CabecalhoOrdenavel({ coluna, rotulo, alinhar, filtros, aoOrdenar }: { coluna: ColunaDaLista; rotulo: string; alinhar: Alinhar; filtros: Pick<FiltrosDaTela, "ordenar" | "direcao">; aoOrdenar: (c: ColunaDaLista) => void }) {
  const ativa = filtros.ordenar === coluna;
  const Seta = !ativa ? ArrowUpDown : filtros.direcao === "asc" ? ArrowUp : ArrowDown;
  const proxima = !ativa ? "crescente" : filtros.direcao === "asc" ? "decrescente" : "a ordem de sempre";
  return <button type="button" className={estilos.ordenar} data-alinhar={alinhar} data-ativa={ativa ? "true" : undefined} onClick={() => aoOrdenar(coluna)}
    aria-label={`${rotulo}: ordenar, próximo clique ${proxima}`}>
    <span>{rotulo}</span><Seta size={12} {...ICONE} />
  </button>;
}

export type AcoesDaLista = { aoVer: (p: Projeto) => void; aoExportar: (p: Projeto, formato: FormatoDoResumo) => void };

/** A tabela da Lista (Figma 06B e 06D): ordena por Projeto, Gasto, Recebido e Resultado, seleção com caixa e o rodapé com a paginação. */
export function ListaDosProjetos({ projetos, total, pagina, paginas, tamanho, filtros, selecionando, marcados, acoes, aoAlternar, aoAlternarPagina, aoOrdenar, aoMudarPagina }: {
  projetos: readonly Projeto[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  filtros: Pick<FiltrosDaTela, "ordenar" | "direcao">;
  selecionando: boolean;
  marcados: readonly string[];
  acoes: AcoesDaLista;
  aoAlternar: (id: string) => void;
  aoAlternarPagina: () => void;
  aoOrdenar: (c: ColunaDaLista) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  const todas = projetos.length > 0 && projetos.every((p) => marcados.includes(p.id));
  const algumas = projetos.some((p) => marcados.includes(p.id));
  return <div className={estilos.tabela} data-selecionando={selecionando ? "true" : undefined} role="table" aria-label="Projetos" aria-rowcount={total}>
    <div className={estilos.cabecalho} role="row">
      {selecionando ? <div role="columnheader" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todos os projetos da página" aoMudar={aoAlternarPagina} /></div> : null}
      <div role="columnheader"><CabecalhoOrdenavel coluna="projeto" rotulo="Projeto" alinhar="inicio" filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.colSituacao}><span className={estilos.rotuloDaColuna}>Situação</span></div>
      <div role="columnheader" className={estilos.colResultado}>
        <span className={estilos.cabecalhoDoResultado}>
          <span className={estilos.cabecalhoDosValores}>
            <CabecalhoOrdenavel coluna="gasto" rotulo="Gasto" alinhar="inicio" filtros={filtros} aoOrdenar={aoOrdenar} />
            <CabecalhoOrdenavel coluna="recebido" rotulo="Recebido" alinhar="fim" filtros={filtros} aoOrdenar={aoOrdenar} />
          </span>
          <span className={estilos.cabecalhoDoSelo}><CabecalhoOrdenavel coluna="resultado" rotulo="Resultado" alinhar="centro" filtros={filtros} aoOrdenar={aoOrdenar} /></span>
        </span>
      </div>
      <div role="columnheader" className={estilos.colAcoes}><span className={estilos.rotuloDaColuna}>Ações</span></div>
    </div>
    {selecionando ? <label className={estilos.selecionarTodos}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todos os projetos da página (celular)" aoMudar={aoAlternarPagina} /><span>Selecionar todos</span></label> : null}
    {projetos.map((p, i) => {
      const r = p.resumo;
      const marcado = marcados.includes(p.id);
      const parado = semMovimento(p);
      const acima = acimaDoOrcamento(p);
      const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(p.id); else acoes.aoVer(p); };
      return <div key={p.id} className={estilos.linha} role="row" data-projeto={p.id} data-selecionado={marcado ? "true" : undefined} style={{ "--i": i } as CSSProperties} onClick={abrir}>
        {selecionando ? <div role="cell" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={marcado} rotulo={`Selecionar o projeto ${p.nome}`} aoMudar={() => aoAlternar(p.id)} /></div> : null}
        <div role="cell" className={estilos.celulaDoProjeto}>
          <span className={estilos.icone} aria-hidden="true"><IconeDoTipo projeto={p} size={16} /></span>
          <span className={estilos.textos}>
            <button type="button" className={estilos.titulo} title={p.nome} onClick={() => (selecionando ? aoAlternar(p.id) : acoes.aoVer(p))}>{p.nome}</button>
            <TipoEEmpresa projeto={p} />
            {acima ? <span className={estilos.acimaNoCelular}><AvisoAcimaDoOrcamento /></span> : null}
          </span>
        </div>
        <div role="cell" className={estilos.colSituacao}><SeloDaSituacao situacao={p.situacao} /></div>
        <div role="cell" className={estilos.celulaDoResultado}>
          {/* Sem movimento a linha fica limpa: um traço discreto e o texto, sem riscos apagados nem selo de resultado. */}
          {parado
            ? <div className={estilos.barra}><span className={estilos.vazioDoMovimento}><span className={estilos.traco} aria-hidden="true" />Sem movimento</span></div>
            : <>
              <div className={estilos.barra}>
                <span className={estilos.valores}>
                  <span className={estilos.gasto}><ArrowUp size={14} {...ICONE} />{valorDoCentro(r.gasto)}</span>
                  <span className={estilos.recebido}><ArrowDown size={14} {...ICONE} />{valorDoCentro(r.recebido)}</span>
                </span>
                <RiscosDoResultado resumo={r} />
              </div>
              <div className={estilos.selo}>
                <SeloDoResultado centavos={r.resultado} semMovimento={false} />
                {acima ? <span className={estilos.acimaNoDesktop}><AvisoAcimaDoOrcamento /></span> : null}
              </div>
            </>}
        </div>
        <div role="cell" className={estilos.colAcoes}><AcoesDoProjeto projeto={p} acoes={acoes} /></div>
      </div>;
    })}
    <RodapeDaLista pagina={pagina} paginas={paginas} mostradas={projetos.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
