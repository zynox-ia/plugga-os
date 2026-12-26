"use client";

import type { LancamentoResumo, OrdemDaListaDeLancamentos } from "@plugga/shared";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronLeft, ChevronRight, Ellipsis, Eye, ListChecks, Minus, Undo2, User } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import {
  statusDoLancamento,
  tituloEApoio,
  valorComSinal,
  vencimentoDaLinha,
  responsavelDaLinha,
  type FiltrosDaTela,
  ordemEfetiva,
} from "../../../lib/lancamentos-tela";
import { ROTULO_CURTO_DA_EMPRESA } from "./pecas-de-lancamentos";
import { SetaDoTipo } from "./pecas-de-lancamentos";
import estilos from "./lancamentos-tela.module.css";

const ICONE = { strokeWidth: 1.2, absoluteStrokeWidth: true, "aria-hidden": true } as const;

type Coluna = { ordem: OrdemDaListaDeLancamentos; rotulo: string; alinhar: "inicio" | "centro" | "fim" };
const COLUNAS_ORDENAVEIS: readonly Coluna[] = [
  { ordem: "lancamento", rotulo: "Lançamento", alinhar: "inicio" },
  { ordem: "vencimento", rotulo: "Vencimento", alinhar: "centro" },
  { ordem: "status", rotulo: "Status", alinhar: "centro" },
  { ordem: "responsavel", rotulo: "Responsável", alinhar: "inicio" },
  { ordem: "valor", rotulo: "Valor", alinhar: "fim" },
];
const coluna = (o: OrdemDaListaDeLancamentos) => COLUNAS_ORDENAVEIS.find((c) => c.ordem === o)!;

function CabecalhoOrdenavel({ c, filtros, aoOrdenar }: { c: Coluna; filtros: Pick<FiltrosDaTela, "ordem" | "direcao" | "status">; aoOrdenar: (o: OrdemDaListaDeLancamentos) => void }) {
  const atual = ordemEfetiva(filtros);
  const ativa = atual.ordem === c.ordem;
  const Seta = !ativa ? ArrowUpDown : atual.direcao === "asc" ? ArrowUp : ArrowDown;
  const proxima = !ativa ? "crescente" : atual.direcao === "asc" ? "decrescente" : "a ordem de sempre";
  return <button type="button" className={estilos.ordenar} data-alinhar={c.alinhar} data-ativa={ativa ? "true" : undefined} onClick={() => aoOrdenar(c.ordem)}
    aria-label={`${c.rotulo}: ordenar, próximo clique ${proxima}`} aria-sort={ativa ? (atual.direcao === "asc" ? "ascending" : "descending") : undefined}>
    <span>{c.rotulo}</span><Seta size={12} {...ICONE} />
  </button>;
}

/** A caixa de seleção do Figma: 14 px, verde marcada, com traço quando só parte da página está marcada. */
export function CaixaDeSelecao({ marcada, parcial = false, rotulo, aoMudar }: { marcada: boolean; parcial?: boolean; rotulo: string; aoMudar: () => void }) {
  return <label className={estilos.caixaDeSelecao} onClick={(e: MouseEvent) => e.stopPropagation()}>
    <input type="checkbox" checked={marcada} ref={(el) => { if (el) el.indeterminate = parcial && !marcada; }} aria-label={rotulo} onChange={aoMudar} />
    <span aria-hidden="true">{parcial && !marcada ? <Minus size={10} strokeWidth={2} absoluteStrokeWidth /> : <Check size={10} strokeWidth={2} absoluteStrokeWidth />}</span>
  </label>;
}

export function StatusDaLinha({ l }: { l: Pick<LancamentoResumo, "tipo" | "etapa" | "cancelado" | "prazo"> }) {
  const s = statusDoLancamento(l);
  return <span className={estilos.status} data-tom={s.tom}><i aria-hidden="true" />{s.rotulo}</span>;
}

export function EmpresaDaLinha({ empresa }: { empresa: LancamentoResumo["empresa"] }) {
  return <span className={estilos.empresa} data-empresa={empresa}><i aria-hidden="true" />{ROTULO_CURTO_DA_EMPRESA[empresa]}</span>;
}

export function ResponsavelDaLinha({ l }: { l: Pick<LancamentoResumo, "responsavel"> }) {
  const nome = responsavelDaLinha(l);
  if (!nome) return <span className={estilos.semResponsavel} aria-label="Sem responsável">—</span>;
  return <span className={estilos.responsavel}><span className={estilos.avatar} aria-hidden="true"><User size={12} strokeWidth={1.2} absoluteStrokeWidth /></span><span>{nome}</span></span>;
}

/** A tabela da Lista (Figma 02A e 02B): cabeçalho que ordena, linhas de 62 px, seleção com caixa e rodapé com a paginação. */
export function TabelaDeLancamentos({ itens, total, pagina, paginas, tamanho, filtros, selecionando, selecionadas, aoAlternar, aoAlternarPagina, aoOrdenar, aoAbrir, aoEstornar, aoSelecionarLinha, aoMudarPagina }: {
  itens: readonly LancamentoResumo[];
  total: number;
  pagina: number;
  paginas: number;
  tamanho: number;
  filtros: Pick<FiltrosDaTela, "ordem" | "direcao" | "status">;
  selecionando: boolean;
  selecionadas: readonly string[];
  aoAlternar: (id: string) => void;
  aoAlternarPagina: () => void;
  aoOrdenar: (o: OrdemDaListaDeLancamentos) => void;
  aoAbrir: (id: string) => void;
  aoEstornar: (l: LancamentoResumo) => void;
  aoSelecionarLinha: (id: string) => void;
  aoMudarPagina: (pagina: number) => void;
}) {
  const todas = itens.length > 0 && itens.every((l) => selecionadas.includes(l.id));
  const algumas = itens.some((l) => selecionadas.includes(l.id));
  const inicio = (pagina - 1) * tamanho + 1;
  return <div className={estilos.tabela} data-selecionando={selecionando ? "true" : undefined} role="table" aria-label="Lançamentos" aria-rowcount={total}>
    <div className={estilos.cabecalhoDaTabela} role="row">
      {selecionando ? <div role="columnheader" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todos os lançamentos da página" aoMudar={aoAlternarPagina} /></div> : null}
      <div role="columnheader"><CabecalhoOrdenavel c={coluna("lancamento")} filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.colEmpresa}><span className={estilos.rotuloDaColuna}>Empresa</span></div>
      <div role="columnheader"><CabecalhoOrdenavel c={coluna("vencimento")} filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader"><CabecalhoOrdenavel c={coluna("status")} filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.colResponsavel}><CabecalhoOrdenavel c={coluna("responsavel")} filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader"><CabecalhoOrdenavel c={coluna("valor")} filtros={filtros} aoOrdenar={aoOrdenar} /></div>
      <div role="columnheader" className={estilos.colAcoes}><span className={estilos.rotuloDaColuna} data-alinhar="centro">Ações</span></div>
    </div>
    {selecionando ? <label className={estilos.selecionarTodosNoCelular}><CaixaDeSelecao marcada={todas} parcial={algumas} rotulo="Selecionar todos os lançamentos da página (celular)" aoMudar={aoAlternarPagina} /><span>Selecionar todos</span></label> : null}
    {itens.map((l, i) => {
      const { titulo, apoio } = tituloEApoio(l);
      const v = vencimentoDaLinha(l);
      const marcada = selecionadas.includes(l.id);
      const abrir = (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, a, label, input")) return; if (selecionando) aoAlternar(l.id); else aoAbrir(l.id); };
      return <div key={l.id} className={estilos.linha} role="row" data-estorno={l.pagamentoVisto ? "true" : undefined} data-selecionada={marcada ? "true" : undefined} style={{ "--i": i } as CSSProperties} onClick={abrir}>
        {selecionando ? <div role="cell" className={estilos.celulaDeSelecao}><CaixaDeSelecao marcada={marcada} rotulo={`Selecionar ${titulo}`} aoMudar={() => aoAlternar(l.id)} /></div> : null}
        <div role="cell" className={estilos.celulaDoLancamento}>
          <span className={estilos.icone} data-tipo={l.tipo}><SetaDoTipo tipo={l.tipo} tamanho={16} /></span>
          <span className={estilos.textos}>
            <button type="button" className={estilos.titulo} title={titulo} onClick={() => (selecionando ? aoAlternar(l.id) : aoAbrir(l.id))}>{titulo}</button>
            <span className={estilos.apoio} data-codigo={l.codigo} title={`${l.codigo}${apoio ? ` · ${apoio}` : ""}`}>{l.codigo}{apoio ? <span className={estilos.textoDoApoio}> · {apoio}</span> : null}<span className={estilos.empresaNoApoio}> · {ROTULO_CURTO_DA_EMPRESA[l.empresa]}</span></span>
          </span>
        </div>
        <div role="cell" className={estilos.colEmpresa}><EmpresaDaLinha empresa={l.empresa} /></div>
        <div role="cell" className={estilos.celulaDoVencimento} data-tom={v.tom ?? undefined}><strong>{v.data}</strong>{v.relativo ? <small>{v.relativo}</small> : null}</div>
        <div role="cell" className={estilos.celulaDoStatus}><StatusDaLinha l={l} /></div>
        <div role="cell" className={estilos.colResponsavel}><ResponsavelDaLinha l={l} /></div>
        <div role="cell" className={estilos.valor} data-tipo={l.tipo}>{valorComSinal(l)}</div>
        <div role="cell" className={estilos.acoesDaLinha}>
          <button type="button" className={estilos.iconeDeAcao} aria-label={`Ver ${titulo}`} title="Ver detalhes" onClick={() => aoAbrir(l.id)}><Eye size={16} {...ICONE} strokeWidth={1.3} /></button>
          <MenuDeAcoes rotulo={`Ações de ${titulo}`} gatilho={<button type="button" className={estilos.iconeDeAcao} aria-label={`Mais ações de ${titulo}`}><Ellipsis size={16} {...ICONE} strokeWidth={1.3} /></button>}
            itens={[
              { rotulo: "Ver detalhes", icone: Eye, aoEscolher: () => aoAbrir(l.id) },
              ...(l.pagamentoVisto ? [{ rotulo: "Estornar pagamento", icone: Undo2, perigo: true, aoEscolher: () => aoEstornar(l) }] : []),
              { rotulo: marcada ? "Tirar da seleção" : "Selecionar", icone: ListChecks, aoEscolher: () => aoSelecionarLinha(l.id) },
            ]} />
        </div>
      </div>;
    })}
    <nav className={estilos.rodapeDaLista} aria-label="Paginação dos lançamentos">
      <span role="status">Mostrando {itens.length === 0 ? 0 : `${inicio}–${inicio + itens.length - 1}`} de {total}</span>
      <span className={estilos.paginas}>
        <button type="button" aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)}><ChevronLeft size={16} {...ICONE} strokeWidth={1.3} /></button>
        <b aria-current="page">{pagina} de {Math.max(paginas, 1)}</b>
        <button type="button" aria-label="Próxima página" disabled={pagina >= paginas} onClick={() => aoMudarPagina(pagina + 1)}><ChevronRight size={16} {...ICONE} strokeWidth={1.3} /></button>
      </span>
    </nav>
  </div>;
}
