"use client";

import { ArrowUpRight, Ban, Eye, Pencil, Trash2 } from "lucide-react";

import type { NotaFiscal } from "../../lib/notas-fiscais";
import { Button, DropdownMenu } from "../ui";
import type { MenuItem } from "../ui/dropdown-menu";
import styles from "./notas-fiscais.module.css";

/**
 * As ações de uma nota (PLU-361), iguais nos cards e na lista: o botão "Ver nota" e o menu de três pontos com
 * Ver detalhes, Editar, Cancelar nota e Excluir. Quem pode o quê é da API (`nota.pode`: corrigir, cancelar e excluir
 * são da gerência do Financeiro; a nota cancelada não se edita nem se cancela de novo): o que a pessoa não pode some do menu.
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
    ...(nota.pode.corrigir ? [{ id: "editar", label: "Editar", icon: <Pencil />, onSelect: aoEditar }] : []),
    ...(nota.pode.cancelar ? [{ id: "cancelar", label: "Cancelar nota", icon: <Ban />, onSelect: aoCancelar }] : []),
    ...(nota.pode.excluir ? [{ id: "excluir", label: "Excluir", icon: <Trash2 />, onSelect: aoExcluir, danger: true }] : []),
  ];
  return <div className={styles.acoesDaNota}>
    <Button variant="secondary" size="sm" icon={<ArrowUpRight size={14} />} aria-label={`Ver nota nº ${nota.numero}`} onClick={aoVer}>Ver nota</Button>
    <DropdownMenu variant="icon" label={`Mais ações da nota nº ${nota.numero}`} items={itens} />
  </div>;
}
