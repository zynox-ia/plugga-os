"use client";

import {
  Activity, ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Banknote, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, Clock, Copy, Download, Ellipsis, Eye, FolderOpen,
  Minus, Package, Pencil, Tag, Trash2, Users, type LucideIcon,
} from "lucide-react";
import type { ModeloDeRelatorio } from "@plugga/shared";
import type { MouseEvent } from "react";

import {
  riscosDosLados, tamanhoDoValor, textoDoRodape, textoDoTotal, valorDoCentro, type CardDoRelatorio, type IconeDoTotal, type LinhaDoResumo,
} from "../../../lib/relatorios-tela";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./pecas-dos-relatorios.module.css";

export const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const ICONE_DO_MODELO: Record<ModeloDeRelatorio, LucideIcon> = {
  categorias: Tag, impostos: Banknote, fornecedor: Package, cliente: Users, projeto: FolderOpen, fluxo: Activity, abertas: Clock, comparativo: ChartNoAxesCombined,
};

/** O ícone do modelo do relatório (o mesmo na linha da Lista e no subtítulo do card). */
export function IconeDoTipoDeRelatorio({ modelo, size }: { modelo: ModeloDeRelatorio; size: number }) {
  const Icone = ICONE_DO_MODELO[modelo];
  return <Icone size={size} {...ICONE} />;
}

/** A caixa de marcar das linhas, dos cards e do "marcar todos" (traço no meio quando só parte está marcada). */
export function CaixaDeMarcar({ marcada, parcial = false, rotulo, aoMudar }: { marcada: boolean; parcial?: boolean; rotulo: string; aoMudar: () => void }) {
  return <label className={estilos.caixa} onClick={(e: MouseEvent) => e.stopPropagation()}>
    <input type="checkbox" checked={marcada} ref={(el) => { if (el) el.indeterminate = parcial && !marcada; }} aria-label={rotulo} onChange={aoMudar} />
    <span aria-hidden="true">{parcial && !marcada ? <Minus size={10} strokeWidth={2} absoluteStrokeWidth /> : <Check size={10} strokeWidth={2} absoluteStrokeWidth />}</span>
  </label>;
}

// ---------------------------------------------------------------- riscos e total

/**
 * O gráfico em riscos da linha: com gasto e recebido, o que o recebido cobre do gasto (petróleo), a sobra (verde) ou a falta (vermelha); com o maior item,
 * a parte dele (petróleo escuro) sobre o resto apagado. O texto alternativo diz os números.
 */
export function RiscosDoResumo({ linha }: { linha: LinhaDoResumo }) {
  const parte = (tipo: string, fatia: number) => fatia > 0 ? <span key={tipo} className={estilos.risco} data-parte={tipo} style={{ flexGrow: Math.round(fatia * 1000) }} /> : null;
  if (linha.tipo === "lados") {
    const r = riscosDosLados(linha.saidas, linha.entradas);
    const saldo = linha.entradas - linha.saidas;
    const texto = r === null ? "Sem movimento: nada recebido nem gasto."
      : `Saídas ${valorDoCentro(linha.saidas)} e entradas ${valorDoCentro(linha.entradas)}: ${saldo >= 0 ? `sobram ${valorDoCentro(saldo)}` : `faltam ${valorDoCentro(-saldo)}`}.`;
    return <span className={estilos.riscos} role="img" aria-label={texto}>
      {r === null ? <span className={estilos.risco} data-parte="vazio" style={{ flexGrow: 1 }} /> : <>{parte("coberto", r.coberto)}{parte("sobra", r.sobra)}{parte("falta", r.falta)}</>}
    </span>;
  }
  const fatia = linha.tipo === "parte" ? Math.min(1, Math.max(0, linha.parte)) : 0;
  const texto = linha.tipo === "parte" ? `${linha.rotulo}: ${Math.round(fatia * 100)}% do total.` : "Sem dados para o resumo.";
  return <span className={estilos.riscos} role="img" aria-label={texto}>
    {parte("parte", fatia)}
    {fatia < 1 ? <span className={estilos.risco} data-parte="resto" style={{ flexGrow: Math.max(1, Math.round((1 - fatia) * 1000)) }} /> : null}
  </span>;
}

const ICONE_DO_TOTAL: Record<IconeDoTotal, LucideIcon> = { resultado: ArrowUpRight, saidas: ArrowUp, entradas: ArrowDown, abertas: Clock };

/** O selo do total (Lista): seta ou relógio e o valor; o resultado negativo fica vermelho, com a seta para baixo. */
export function SeloDoTotal({ card, compacto = false }: { card: Pick<CardDoRelatorio, "icone" | "tom" | "total" | "rotuloDoTotal" | "erro">; compacto?: boolean }) {
  const Icone = card.icone === "resultado" && card.tom === "negativo" ? ArrowDownRight : ICONE_DO_TOTAL[card.icone];
  const tamanho = compacto ? 14 : 16;
  const texto = textoDoTotal(card.total);
  return <span className={estilos.total} data-tom={card.tom} data-tamanho={tamanhoDoValor(texto, [11, 13])} data-compacto={compacto ? "true" : undefined} data-vazio={card.total === null ? "true" : undefined} title={card.erro ?? card.rotuloDoTotal}>
    {card.total === null ? null : <Icone size={tamanho} {...ICONE} />}<b>{texto}</b>
  </span>;
}

// ---------------------------------------------------------------- ações da linha e do card

export type AcoesDoRelatorio = {
  aoVer: (id: string) => void;
  aoEditar: (id: string) => void;
  aoDuplicar: (id: string) => void;
  aoExportar: (id: string) => void;
  aoExcluir: (id: string) => void;
  /** Só o autor e a gerência editam e apagam. */
  podeMexer: (id: string) => boolean;
};

/** O menu "…" do relatório (Figma 07K): Ver, Editar, Duplicar, Exportar e Excluir; quem não é autor nem gerência não vê Editar nem Excluir. */
export function itensDoMenuDoRelatorio(id: string, a: AcoesDoRelatorio): ItemDoMenu[] {
  const mexe = a.podeMexer(id);
  return [
    { rotulo: "Ver relatório", icone: Eye, aoEscolher: () => a.aoVer(id) },
    ...(mexe ? [{ rotulo: "Editar", icone: Pencil, aoEscolher: () => a.aoEditar(id) }] : []),
    { rotulo: "Duplicar", icone: Copy, aoEscolher: () => a.aoDuplicar(id) },
    { rotulo: "Exportar", icone: Download, aoEscolher: () => a.aoExportar(id) },
    ...(mexe ? [{ rotulo: "Excluir relatório", icone: Trash2, aoEscolher: () => a.aoExcluir(id), perigo: true, divisorAntes: true }] : []),
  ];
}

/** O olho (abre o relatório) e o menu "…" da linha ou do card. */
export function AcoesDaLinha({ card, acoes, classe }: { card: Pick<CardDoRelatorio, "id" | "nome">; acoes: AcoesDoRelatorio; classe?: string | undefined }) {
  return <span className={`${estilos.acoes} ${classe ?? ""}`}>
    <button type="button" className={estilos.iconeDeAcao} aria-label={`Ver o relatório ${card.nome}`} title="Ver relatório" onClick={(e) => { e.stopPropagation(); acoes.aoVer(card.id); }}><Eye size={16} {...ICONE} /></button>
    <MenuDeAcoes rotulo={`Ações de ${card.nome}`} gatilho={<button type="button" className={estilos.iconeDeAcao} aria-label={`Mais ações de ${card.nome}`} onClick={(e) => e.stopPropagation()}><Ellipsis size={16} {...ICONE} /></button>}
      itens={itensDoMenuDoRelatorio(card.id, acoes)} />
  </span>;
}

// ---------------------------------------------------------------- rodapé com a paginação

/** "Mostrando 1–6 de 8" e a troca de página (só quando há mais de uma). `solto` é o rodapé dos Cards, num vidro próprio. */
export function RodapeDaLista({ pagina, paginas, mostradas, total, tamanho, solto = false, aoMudarPagina }: {
  pagina: number; paginas: number; mostradas: number; total: number; tamanho: number; solto?: boolean; aoMudarPagina: (pagina: number) => void;
}) {
  return <nav className={estilos.rodape} data-solto={solto ? "true" : undefined} aria-label="Paginação dos relatórios">
    <span role="status">{textoDoRodape(pagina, mostradas, total, tamanho)}</span>
    {paginas > 1 ? <span className={estilos.paginas}>
      <button type="button" aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)}><ChevronLeft size={16} {...ICONE} /></button>
      <b aria-current="page">{pagina} de {paginas}</b>
      <button type="button" aria-label="Próxima página" disabled={pagina >= paginas} onClick={() => aoMudarPagina(pagina + 1)}><ChevronRight size={16} {...ICONE} /></button>
    </span> : null}
  </nav>;
}
