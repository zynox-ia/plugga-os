"use client";

import type { ColunaDaListaDeNotas, NotaFiscal } from "@plugga/shared";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, FileText } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { diaDaEmissao, podeVincular, statusDoLancamentoDaNota, type FiltrosDaTela } from "../../../lib/notas-fiscais-tela";
import { valorEmReais } from "../../../lib/compras";
import { ArquivoDaNota, CaixaDeSelecao, EmpresaDaNota, ICONE, LancamentoDaNota, MenuDaNota, ROTULO_DO_MODELO, RodapeDaLista, SeloDeCancelada, type AcoesDaNota } from "./pecas-das-notas";
import pecas from "./pecas-das-notas.module.css";
import estilos from "./tabela-de-notas.module.css";

type Alinhar = "inicio" | "centro" | "fim";

function CabecalhoOrdenavel({ coluna, rotulo, alinhar, filtros, aoOrdenar }: { coluna: ColunaDaListaDeNotas; rotulo: string; alinhar: Alinhar; filtros: Pick<FiltrosDaTela, "ordem" | "direcao">; aoOrdenar: (c: ColunaDaListaDeNotas) => void }) {
  const ativa = filtros.ordem === coluna;
  const Seta = !ativa ? ArrowUpDown : filtros.direcao === "asc" ? ArrowUp : ArrowDown;
  const proxima = !ativa ? "crescente" : filtros.direcao === "asc" ? "decrescente" : "a ordem de sempre";
  return <button type="button" className={estilos.ordenar} data-alinhar={alinhar} data-ativa={ativa ? "true" : undefined} onClick={() => aoOrdenar(coluna)}
    aria-label={`${rotulo}: ordenar, próximo clique ${proxima}`} aria-sort={ativa ? (filtros.direcao === "asc" ? "ascending" : "descending") : undefined}>
    <span>{rotulo}</span><Seta size={12} {...ICONE} />
  </button>;
}

/** A tabela da Lista (Figma 05A e 05C): ordena por Nota, Emissão e Valor, seleção com caixa e o rodapé com a paginação. */
export function TabelaDeNotas({ notas, total, pagina, paginas, tamanho, filtros, selecionando, selecionadas, acoes, aoAlternar, aoAlternarPagina, aoOrdenar, aoAnexar, aoMudarPagina }: {
  notas: readonly NotaFiscal[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  filtros: Pick<FiltrosDaTela, "ordem" | "direcao">;
  selecionando: boolean;
  selecionadas: readonly string[];
  acoes: AcoesDaNota;
  aoAlternar: (id: string) => void;
  aoAlternarPagina: () => void;
  aoOrdenar: (c: ColunaDaListaDeNotas) => void;
  aoAnexar: (nota: NotaFiscal) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  const todas = notas.length > 0 && notas.every((n) => selecionadas.includes(n.id));
  const algumas = notas.some((n) => selecionadas.includes(n.id));
  return <div className={estilos.tabela} data-selecionando={selecionando ? "true" : undefined} role="table" aria-label="Notas fiscais" aria-rowcount={total}>
    <div className={estilos.cabecalho} role="row">
      {selecionando ? <div role="columnheader" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todas as notas da página" aoMudar={aoAlternarPagina} /></div> : null}
      <div role="columnheader"><CabecalhoOrdenavel coluna="numero" rotulo="Nota" alinhar="inicio" filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader"><span className={estilos.rotuloDaColuna}>Empresa</span></div>
      <div role="columnheader"><CabecalhoOrdenavel coluna="emissao" rotulo="Emissão" alinhar="centro" filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader"><span className={estilos.rotuloDaColuna}>Lançamento</span></div>
      <div role="columnheader" className={estilos.centro}><span className={estilos.rotuloDaColuna}>Arquivo</span></div>
      <div role="columnheader"><CabecalhoOrdenavel coluna="valor" rotulo="Valor" alinhar="fim" filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.centro}><span className={estilos.rotuloDaColuna}>Ações</span></div>
    </div>
    {selecionando ? <label className={estilos.selecionarTodas}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todas as notas da página (celular)" aoMudar={aoAlternarPagina} /><span>Selecionar todas</span></label> : null}
    {notas.map((n, i) => {
      const marcada = selecionadas.includes(n.id);
      const modelo = ROTULO_DO_MODELO[n.modelo];
      const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(n.id); else acoes.aoVer(n); };
      return <div key={n.id} className={estilos.linha} role="row" data-nota={n.id} data-selecionada={marcada ? "true" : undefined} data-cancelada={n.estado === "cancelada" ? "true" : undefined} style={{ "--i": i } as CSSProperties} onClick={abrir}>
        {selecionando ? <div role="cell" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={marcada} rotulo={`Selecionar a nota nº ${n.numero}`} aoMudar={() => aoAlternar(n.id)} /></div> : null}
        <div role="cell" className={estilos.celulaDaNota}>
          <span className={estilos.icone} data-lado={n.tipo}><FileText size={16} {...ICONE} /></span>
          <span className={estilos.textos}>
            <button type="button" className={estilos.titulo} title={n.contraparte.nome} onClick={() => (selecionando ? aoAlternar(n.id) : acoes.aoVer(n))}>{n.contraparte.nome}</button>
            <span className={estilos.apoio}>
              <span className={estilos.apoioDoDesktop}>{modelo} nº {n.numero}</span>
              <span className={estilos.apoioDoCelular}>{modelo} {n.numero} · {n.empresa === "plugga" ? "Plugga" : "Waze"}</span>
            </span>
          </span>
        </div>
        <div role="cell" className={estilos.colEmpresa}><EmpresaDaNota empresa={n.empresa} /></div>
        <div role="cell" className={`${estilos.emissao} ${estilos.colEmissao}`}>{diaDaEmissao(n.emitidaEm)}</div>
        <div role="cell" className={estilos.colLancamento}><LancamentoDaNota nota={n} aoVincular={acoes.aoVincular} /></div>
        <div role="cell" className={estilos.celulaDoArquivo}><ArquivoDaNota nota={n} aoAnexar={aoAnexar} /></div>
        <div role="cell" className={estilos.valor} data-lado={n.tipo}>{valorEmReais(n.valor)}</div>
        <div role="cell" className={estilos.acoes}>
          <button type="button" className={pecas.iconeDeAcao} aria-label={`Ver a nota nº ${n.numero}`} title="Ver detalhes" onClick={() => acoes.aoVer(n)}><Eye size={16} {...ICONE} /></button>
          <MenuDaNota nota={n} acoes={acoes} />
        </div>
        <div className={estilos.detalheDoCelular}>
          <span>{diaDaEmissao(n.emitidaEm)}</span>
          {n.estado === "cancelada" ? <SeloDeCancelada />
            : n.lancamento ? <span>· {n.lancamento.codigo} · {statusDoLancamentoDaNota(n, n.lancamento)}</span>
            : podeVincular(n) ? <LancamentoDaNota nota={n} aoVincular={acoes.aoVincular} /> : null}
        </div>
      </div>;
    })}
    <RodapeDaLista pagina={pagina} paginas={paginas} mostradas={notas.length} total={total} tamanho={tamanho} aoMudarPagina={aoMudarPagina} />
  </div>;
}
