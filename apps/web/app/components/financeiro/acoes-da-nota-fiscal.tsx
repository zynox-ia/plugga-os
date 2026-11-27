"use client";

import { ArrowUpRight, Ban, Eye, Pencil, Trash2 } from "lucide-react";

import { podeAlterarNota } from "../../lib/notas-fiscais-acoes";
import type { NotaFiscal } from "../../lib/notas-fiscais";
import { Button, DropdownMenu } from "../ui";
import type { MenuItem } from "../ui/dropdown-menu";
import styles from "./notas-fiscais.module.css";

/**
 * As ações de uma nota (PLU-361, protótipo), iguais nos cards e na lista: o botão "Ver nota" e o menu
 * de três pontos com Ver detalhes, Editar, Cancelar nota e Excluir. A nota cancelada não se edita nem
 * se cancela de novo: essas duas somem do menu. Excluir é sempre possível (nota registrada por engano).
 */
export function AcoesDaNotaFiscal({ nota, aoVer, aoEditar, aoCancelar, aoExcluir }: {
  nota: NotaFiscal;
  aoVer: () => void;
  aoEditar: () => void;
  aoCancelar: () => void;
  aoExcluir: () => void;
}) {
  const itens: MenuItem[] = [
    { id: "detalhes", label: "Ver detalhes", icon: <Eye />, onSelect: aoVer },
    ...(podeAlterarNota(nota) ? [
      { id: "editar", label: "Editar", icon: <Pencil />, onSelect: aoEditar },
      { id: "cancelar", label: "Cancelar nota", icon: <Ban />, onSelect: aoCancelar },
    ] : []),
    { id: "excluir", label: "Excluir", icon: <Trash2 />, onSelect: aoExcluir, danger: true },
  ];
  return <div className={styles.acoesDaNota}>
    <Button variant="secondary" size="sm" icon={<ArrowUpRight size={14} />} aria-label={`Ver nota nº ${nota.numero}`} onClick={aoVer}>Ver nota</Button>
    <DropdownMenu variant="icon" label={`Mais ações da nota nº ${nota.numero}`} items={itens} />
  </div>;
}
