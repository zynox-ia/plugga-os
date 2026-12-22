"use client";

import type { CompanyKey, NotaFiscal } from "@plugga/shared";
import { Ban, Check, ChevronLeft, ChevronRight, Download, Ellipsis, Eye, Link2, Minus, Paperclip, Pencil, Plus, Trash2, Upload, type LucideIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { acoesDaNota, podeAnexar, podeVincular, statusDoLancamentoDaNota, textoMostrando, type AcaoDaNota } from "../../../lib/notas-fiscais-tela";
import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./pecas-das-notas.module.css";

export const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const ROTULO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze" };
/** "NFS-e", "NF-e" ou "Nota", como o Figma põe acima do número. */
export const ROTULO_DO_MODELO: Record<NotaFiscal["modelo"], string> = { nfe: "NF-e", nfse: "NFS-e", outra: "Nota" };

/** A caixa de seleção do Figma: 14 px, verde marcada, com traço quando só parte da página está marcada. */
export function CaixaDeSelecao({ marcada, parcial = false, rotulo, aoMudar }: { marcada: boolean; parcial?: boolean; rotulo: string; aoMudar: () => void }) {
  return <label className={estilos.caixaDeSelecao} onClick={(e: MouseEvent) => e.stopPropagation()}>
    <input type="checkbox" checked={marcada} ref={(el) => { if (el) el.indeterminate = parcial && !marcada; }} aria-label={rotulo} onChange={aoMudar} />
    <span aria-hidden="true">{parcial && !marcada ? <Minus size={10} strokeWidth={2} absoluteStrokeWidth /> : <Check size={10} strokeWidth={2} absoluteStrokeWidth />}</span>
  </label>;
}

export function EmpresaDaNota({ empresa }: { empresa: CompanyKey }) {
  return <span className={estilos.empresa} data-empresa={empresa}><i aria-hidden="true" />{ROTULO_DA_EMPRESA[empresa]}</span>;
}

/** O selo "PDF" ou "XML" com o clipe; "Anexar" no lugar dele quando falta o arquivo e a pessoa pode anexar. */
export function ArquivoDaNota({ nota, aoAnexar }: { nota: NotaFiscal; aoAnexar: (nota: NotaFiscal) => void }) {
  if (nota.arquivo) return <span className={estilos.arquivo} title={nota.arquivo.nome}><Paperclip size={13} {...ICONE} />{nota.arquivo.formato.toUpperCase()}</span>;
  if (!podeAnexar(nota)) return <span className={estilos.semArquivo}>Sem arquivo</span>;
  return <button type="button" className={estilos.acaoVerde} onClick={(e) => { e.stopPropagation(); aoAnexar(nota); }} aria-label={`Anexar arquivo à nota nº ${nota.numero}`}><Upload size={14} {...ICONE} />Anexar</button>;
}

export function SeloDeCancelada() {
  return <span className={estilos.selo}><i aria-hidden="true" />Cancelada</span>;
}

/** "CR-0016 Pendente", o "+ Vincular" quando falta o lançamento da emitida, ou o selo Cancelada. `separador` põe o ponto entre o código e o status (Cards). */
export function LancamentoDaNota({ nota, aoVincular, separador = false }: { nota: NotaFiscal; aoVincular: (nota: NotaFiscal) => void; separador?: boolean }) {
  if (nota.estado === "cancelada") return <SeloDeCancelada />;
  if (nota.lancamento) return <span className={estilos.lancamento}><b>{nota.lancamento.codigo}</b><span>{separador ? "· " : ""}{statusDoLancamentoDaNota(nota, nota.lancamento)}</span></span>;
  if (podeVincular(nota)) return <button type="button" className={estilos.acaoVerde} onClick={(e) => { e.stopPropagation(); aoVincular(nota); }} aria-label={`Vincular a nota nº ${nota.numero} a um lançamento`}><Plus size={14} {...ICONE} />Vincular</button>;
  return <span className={estilos.semVinculo}>Sem lançamento</span>;
}

/** Barras decorativas do card, sempre as mesmas para a mesma nota. */
export function CodigoDeBarras({ semente }: { semente: string }) {
  let estado = 0;
  for (let i = 0; i < semente.length; i++) estado = (Math.imul(estado, 31) + semente.charCodeAt(i)) >>> 0;
  const proximo = () => { estado ^= estado << 13; estado >>>= 0; estado ^= estado >>> 17; estado ^= estado << 5; estado >>>= 0; return estado; };
  const barras: { x: number; w: number }[] = [];
  for (let x = 0; x < 92;) {
    const w = 1 + (proximo() % 3 === 0 ? 1 : 0);
    if (x + w > 92) break;
    barras.push({ x, w });
    x += w + 1 + (proximo() % 4 === 0 ? 1 : 0);
  }
  return <svg className={estilos.codigoDeBarras} viewBox="0 0 92 26" aria-hidden="true" focusable="false">{barras.map((b) => <rect key={b.x} x={b.x} y="0" width={b.w} height="26" fill="currentColor" />)}</svg>;
}

export type AcoesDaNota = {
  aoVer: (nota: NotaFiscal) => void;
  aoBaixar: (nota: NotaFiscal) => void;
  aoVincular: (nota: NotaFiscal) => void;
  aoEditar: (nota: NotaFiscal) => void;
  aoCancelar: (nota: NotaFiscal) => void;
  aoExcluir: (nota: NotaFiscal) => void;
};

const ITEM_DO_MENU: Record<AcaoDaNota, { rotulo: string; icone: LucideIcon; perigo?: boolean }> = {
  ver: { rotulo: "Ver detalhes", icone: Eye },
  baixar: { rotulo: "Baixar arquivo", icone: Download },
  vincular: { rotulo: "Vincular lançamento", icone: Link2 },
  editar: { rotulo: "Editar", icone: Pencil },
  cancelar: { rotulo: "Cancelar nota", icone: Ban, perigo: true },
  excluir: { rotulo: "Excluir nota", icone: Trash2, perigo: true },
};
const DESTINO_DA_ACAO: Record<AcaoDaNota, keyof AcoesDaNota> = { ver: "aoVer", baixar: "aoBaixar", vincular: "aoVincular", editar: "aoEditar", cancelar: "aoCancelar", excluir: "aoExcluir" };

/** O menu "…": só o que a API deixa esta pessoa fazer com esta nota (`nota.pode`) e o estado dela permitem; as ações de perigo ficam separadas no fim. */
export function itensDoMenuDaNota(nota: NotaFiscal, a: AcoesDaNota): ItemDoMenu[] {
  let separou = false;
  return acoesDaNota(nota).map((acao) => {
    const { rotulo, icone, perigo = false } = ITEM_DO_MENU[acao];
    const divisorAntes = perigo && !separou;
    if (perigo) separou = true;
    return { rotulo, icone, perigo, divisorAntes, aoEscolher: () => a[DESTINO_DA_ACAO[acao]](nota) };
  });
}

export function MenuDaNota({ nota, acoes, classe }: { nota: NotaFiscal; acoes: AcoesDaNota; classe?: string }) {
  const nome = `a nota nº ${nota.numero}`;
  return <MenuDeAcoes rotulo={`Ações d${nome}`} gatilho={<button type="button" className={classe ?? estilos.iconeDeAcao} aria-label={`Mais ações d${nome}`} onClick={(e) => e.stopPropagation()}><Ellipsis size={16} {...ICONE} /></button>} itens={itensDoMenuDaNota(nota, acoes)} />;
}

/** "Mostrando 1–8 de 18" e a troca de página. `solto` é o rodapé dos Cards, num vidro próprio. */
export function RodapeDaLista({ pagina, paginas, mostradas, total, tamanho, solto = false, aoMudarPagina }: {
  pagina: number; paginas: number; mostradas: number; total: number; tamanho: number; solto?: boolean; aoMudarPagina: (pagina: number) => void;
}) {
  return <nav className={estilos.rodape} data-solto={solto ? "true" : undefined} aria-label="Paginação das notas fiscais">
    <span role="status">{textoMostrando(pagina, mostradas, total, tamanho)}</span>
    <span className={estilos.paginas}>
      <button type="button" aria-label="Página anterior" disabled={pagina <= 1} onClick={() => aoMudarPagina(pagina - 1)}><ChevronLeft size={16} {...ICONE} /></button>
      <b aria-current="page">{pagina} de {Math.max(paginas, 1)}</b>
      <button type="button" aria-label="Próxima página" disabled={pagina >= paginas} onClick={() => aoMudarPagina(pagina + 1)}><ChevronRight size={16} {...ICONE} /></button>
    </span>
  </nav>;
}
