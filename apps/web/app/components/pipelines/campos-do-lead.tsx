"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, User, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import styles from "./modal-lead-figma.module.css";

/* Peças de campo dos modais Novo lead e Editar lead (Figma), separadas de `novo-negocio.tsx`. */

/** Ícone do Figma: traço 1.3 de largura fixa, 20 px nos campos. */
export function Icone({ icone: Glifo, tamanho = 20 }: { icone: LucideIcon; tamanho?: number }) {
  return <Glifo size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;
}

export function Campo({
  id,
  rotulo,
  obrigatorio = false,
  compacto = false,
  erro,
  children,
}: {
  id?: string;
  rotulo: string;
  obrigatorio?: boolean;
  /** Rótulo com a entrelinha de 16.8 px do Figma (o do responsável). */
  compacto?: boolean;
  erro?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.campo}>
      <label id={id ? `${id}-rotulo` : undefined} htmlFor={id} className={`${styles.rotulo}${compacto ? ` ${styles.rotuloCompacto}` : ""}`}>
        {rotulo}
        {obrigatorio ? <span className={styles.somenteLeitor}> (obrigatório)</span> : null}
      </label>
      {children}
      {erro ? <p className={styles.erro} role="alert">{erro}</p> : null}
    </div>
  );
}

export function CaixaDeTexto({
  id,
  icone,
  invalido,
  ...entrada
}: { id: string; icone: LucideIcon; invalido?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={styles.caixa} data-invalido={invalido ? "true" : undefined}>
      <span className={styles.iconeDaCaixa}><Icone icone={icone} /></span>
      <input id={id} className={styles.entrada} aria-invalid={invalido ? true : undefined} {...entrada} />
    </div>
  );
}

/** Seletor de uma opção só (Radix Select): gatilho no padrão do campo e lista dentro do `<dialog>`. */
export function Seletor({
  id,
  valor,
  aoMudar,
  icone,
  texto,
  opcoes,
  recipiente,
  invalido,
}: {
  id: string;
  valor: string;
  aoMudar: (valor: string) => void;
  icone: LucideIcon;
  texto: ReactNode;
  opcoes: { valor: string; rotulo: string; icone: LucideIcon; conteudo?: ReactNode }[];
  recipiente: HTMLElement | null;
  invalido?: boolean;
}) {
  return (
    <SelectPrimitive.Root value={valor} onValueChange={aoMudar}>
      <SelectPrimitive.Trigger
        id={id}
        aria-labelledby={`${id}-rotulo`}
        aria-invalid={invalido ? true : undefined}
        className={styles.gatilho}
      >
        <span className={styles.iconeDaCaixa}><Icone icone={icone} /></span>
        <span className={styles.valor}>{texto}</span>
        <span className={styles.seta}><Icone icone={ChevronDown} /></span>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal container={recipiente}>
        <SelectPrimitive.Content className={styles.menu} position="popper" align="start" sideOffset={6} collisionPadding={12}>
          <SelectPrimitive.Viewport className={styles.menuLista}>
            {opcoes.map((opcao) => (
              <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} textValue={opcao.rotulo} className={styles.opcao}>
                <span className={styles.opcaoIcone}><Icone icone={opcao.icone} tamanho={18} /></span>
                <SelectPrimitive.ItemText className={styles.opcaoTexto}>{opcao.conteudo ?? opcao.rotulo}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className={styles.opcaoMarca}><Icone icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function PessoaDoSeletor({ nome, email }: { nome: string; email: string }) {
  return (
    <span className={styles.pessoa}>
      <span className={styles.avatar}><Icone icone={User} tamanho={18} /></span>
      <span className={styles.pessoaTexto}>
        <span className={`ui-member-name ${styles.pessoaNome}`}>{nome}</span>
        <span className={styles.pessoaEmail}>{email}</span>
      </span>
    </span>
  );
}

export function mascaraTelefone(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 11);
  if (!d) return "";
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function mascaraDocumento(valor: string, tipo: "pf" | "pj"): string {
  const d = valor.replace(/\D/g, "");
  if (tipo === "pf") {
    const s = d.slice(0, 11);
    if (s.length <= 3) return s;
    if (s.length <= 6) return `${s.slice(0, 3)}.${s.slice(3)}`;
    if (s.length <= 9) return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6)}`;
    return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
  }
  const s = d.slice(0, 14);
  if (s.length <= 2) return s;
  if (s.length <= 5) return `${s.slice(0, 2)}.${s.slice(2)}`;
  if (s.length <= 8) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5)}`;
  if (s.length <= 12) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8)}`;
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}
