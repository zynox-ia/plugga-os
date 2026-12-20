"use client";

import { ClipboardList, Eye, Pencil, Trash2, UserRound } from "lucide-react";
import type { CSSProperties } from "react";

import { atualizadaEm, diaCurto, formatarReais, primeiroNome, ROTULO_DO_ESTADO, type EstadoDaProposta, type Proposta } from "../../../lib/propostas";
import styles from "./lista-de-propostas.module.css";

export type ResumoDaLinha = { potenciaKwp: number; valor: number };

const ICONE = { size: 16, strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

/** O selo de estado do card (Figma 06B): ponto e texto nas cores de cada estado. */
export const SeloDaProposta = ({ estado }: { estado: EstadoDaProposta }) =>
  <span className={styles.selo} data-estado={estado}><span className={styles.seloPonto} aria-hidden="true" />{ROTULO_DO_ESTADO[estado]}</span>;

/**
 * Os cards das Propostas (Figma 06B · Cards, 245:75690 e mobile 245:76359): código e versão com o selo de estado, o projeto com a
 * data da última atualização, o valor em destaque e, no rodapé, o responsável e as ações (ver, editar e excluir). Editar abre uma
 * nova versão. O card inteiro também abre a ficha.
 */
export function CardsDasPropostas({ propostas, resumos, destaque, aoAbrir, aoEditar, aoExcluir }: {
  propostas: readonly Proposta[]; resumos: ReadonlyMap<string, ResumoDaLinha>; destaque: string | null;
  aoAbrir: (id: string) => void; aoEditar: (id: string) => void; aoExcluir: (id: string) => void;
}) {
  return <div className={styles.grade}>
    {propostas.map((p, indice) => {
      const { valor } = resumos.get(p.id)!;
      return <article key={p.id} data-proposta={p.id} data-selected={destaque === p.id || undefined} aria-label={`${p.projeto}, ${p.lead.nome}: ${formatarReais(valor)}`}
        className={styles.card} style={{ "--i": indice } as CSSProperties}
        onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) aoAbrir(p.id); }}>
        <div className={styles.topo}>
          <span className={styles.codigo}>{p.codigo} · v{p.vigente}</span>
          <SeloDaProposta estado={p.estado} />
        </div>
        <div className={styles.nome}>
          <span className={styles.avatar} aria-hidden="true"><ClipboardList size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={styles.nomeTexto}>
            <h3><button type="button" className={styles.titulo} title={p.projeto} onClick={() => aoAbrir(p.id)}>{p.projeto}</button></h3>
            <p>Atualizada em {diaCurto(atualizadaEm(p))}</p>
          </div>
        </div>
        <strong className={styles.valor}>{formatarReais(valor, true)}</strong>
        <footer className={styles.rodape}>
          <span className={styles.responsavel} title={p.responsavel}><UserRound size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{primeiroNome(p.responsavel)}</span></span>
          <span className={styles.acoes}>
            <button type="button" className={styles.acao} aria-label={`Abrir a proposta ${p.codigo}`} title="Ver" onClick={() => aoAbrir(p.id)}><Eye {...ICONE} aria-hidden="true" /></button>
            <button type="button" className={styles.acao} aria-label={`Editar a proposta ${p.codigo} (nova versão)`} title="Editar" onClick={() => aoEditar(p.id)}><Pencil {...ICONE} aria-hidden="true" /></button>
            <button type="button" className={`${styles.acao} ${styles.excluir}`} aria-label={`Excluir a proposta ${p.codigo}`} title="Excluir" onClick={() => aoExcluir(p.id)}><Trash2 {...ICONE} aria-hidden="true" /></button>
          </span>
        </footer>
      </article>;
    })}
  </div>;
}
