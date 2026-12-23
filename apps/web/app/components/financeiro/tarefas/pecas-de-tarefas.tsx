"use client";

import type { OcorrenciaDeTarefa } from "@plugga/shared";
import { Banknote, ClipboardList, CreditCard, FileText, Landmark, Mail, User, Users, type LucideIcon } from "lucide-react";

import styles from "./pecas-de-tarefas.module.css";

/** A barra de checklist: um segmento por item (marcados em verde). Sem itens, nada. */
export function BarraDoChecklist({ total, feitos, fina = false }: { total: number; feitos: number; fina?: boolean }) {
  if (total === 0) return null;
  return <span className={`${styles.barra} ${fina ? styles.barraFina : ""}`} role="img" aria-label={`${feitos} de ${total} itens do checklist`}>
    {Array.from({ length: total }, (_, i) => <i key={i} data-feito={i < feitos ? "true" : undefined} />)}
  </span>;
}

/** O quadradinho da pessoa (ícone, nunca iniciais). */
export function AvatarDePessoa({ tamanho = 22 }: { tamanho?: 22 | 30 | 28 }) {
  return <span className={styles.avatar} style={{ width: tamanho, height: tamanho, borderRadius: tamanho === 30 ? 9 : 7 }} aria-hidden="true"><User size={tamanho === 30 ? 15 : 14} strokeWidth={1.3} absoluteStrokeWidth /></span>;
}

const ICONES_POR_PALAVRA: readonly [RegExp, LucideIcon][] = [
  [/fiscal|nota|imposto|iss|tribut/i, FileText],
  [/cobran|clien|receb/i, Users],
  [/banco|conta|extrat|concili/i, CreditCard],
  [/caixa|previs|fluxo/i, Landmark],
  [/boleto|pagament|pagar/i, Banknote],
  [/e-?mail|mensag|comunic/i, Mail],
];

/** O ícone do card pela categoria (texto livre do departamento); categoria que não reconhecemos ganha o ícone genérico. */
export const iconeDaCategoria = (categoria: string | null): LucideIcon => ICONES_POR_PALAVRA.find(([padrao]) => categoria && padrao.test(categoria))?.[1] ?? ClipboardList;

export const ROTULO_DA_EMPRESA_DO_CARD: Record<OcorrenciaDeTarefa["empresa"], string> = { plugga: "Plugga", waze: "Waze", ambas: "Plugga e Waze" };
