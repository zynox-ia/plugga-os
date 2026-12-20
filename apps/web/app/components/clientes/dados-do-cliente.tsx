import type { ClientListItem } from "@plugga/shared";
import { Building, User } from "lucide-react";

import styles from "./tela-de-clientes.module.css";

/** Quadrado de canto arredondado com o ícone do tipo de pessoa (sem foto, nunca iniciais). */
export function AvatarDoCliente({ tipo, grande = false }: { tipo: ClientListItem["personType"]; grande?: boolean }) {
  const Icone = tipo === "pj" ? Building : User;
  return <span className={`${styles.avatar} ${grande ? styles.avatarGrande : ""}`} data-avatar-cliente aria-hidden="true">
    <Icone size={grande ? 20 : 16} strokeWidth={1.3} absoluteStrokeWidth />
  </span>;
}

/** Plugga/Selo de situação: Ativo (verde) ou Inativo (cinza), com ponto. Só informa; a troca fica no menu. */
export function SeloDeSituacao({ ativo }: { ativo: boolean }) {
  return <span className={styles.selo} data-situacao={ativo ? "ativo" : "inativo"}><i aria-hidden="true" />{ativo ? "Ativo" : "Inativo"}</span>;
}

export function ResponsavelDoCliente({ cliente }: { cliente: Pick<ClientListItem, "owner"> }) {
  const nome = cliente.owner?.name ?? "Não atribuído";
  return <span className={styles.responsavel} title={`Responsável: ${nome}`}>
    <span className={styles.avatarPequeno} aria-hidden="true"><User size={12} strokeWidth={1.3} absoluteStrokeWidth /></span>
    <span>{nome}</span>
  </span>;
}

export const ROTULO_TIPO_DE_CLIENTE = { pj: "Pessoa jurídica", pf: "Pessoa física" } as const;

export function localDoCliente(cliente: Pick<ClientListItem, "city" | "state">): string | null {
  return [cliente.city, cliente.state].filter(Boolean).join("/") || null;
}

/** "CNPJ 12.345.678/0001-90 · (92) 3233-4410" (o documento já vem formatado e o telefone mascarado). */
export function documentoETelefone(cliente: Pick<ClientListItem, "personType" | "documentDisplay" | "phoneDisplay">): string {
  const documento = cliente.documentDisplay ? `${cliente.personType === "pj" ? "CNPJ" : "CPF"} ${cliente.documentDisplay}` : null;
  return [documento, cliente.phoneDisplay].filter(Boolean).join(" · ") || "Sem documento ou telefone";
}
