import { ArrowRight, Copy, Download, Eye, Pencil, Save, Trash2 } from "lucide-react";

import type { ItemDoMenu } from "../../../clientes/base/menu-de-acoes";

/**
 * Os menus "…" do relatório (Figma 07K): quatro formas conforme onde o menu está. Só entra o item cuja ação foi passada (e que a
 * pessoa pode fazer): nada de item que finge funcionar.
 *
 * - `lista`, relatório seu: Ver relatório, Editar, Duplicar, Exportar, e Excluir relatório depois de um divisor.
 *   De outra pessoa: Ver relatório, Duplicar, Exportar (sem Editar nem Excluir: o banco recusa).
 * - `detalhes`: Editar, Duplicar, Salvar como modelo e Excluir relatório.
 * - `modelo`: Usar modelo, Editar e Excluir modelo.
 */
export type ContextoDoMenuDoRelatorio = "lista" | "detalhes" | "modelo";

export type AcoesDoMenuDoRelatorio = {
  ver?: () => void;
  usarModelo?: () => void;
  editar?: () => void;
  duplicar?: () => void;
  exportar?: () => void;
  salvarComoModelo?: () => void;
  excluir?: () => void;
};

export function itensDoMenuDoRelatorio(contexto: ContextoDoMenuDoRelatorio, acoes: AcoesDoMenuDoRelatorio, pode: { editar: boolean; excluir: boolean }): ItemDoMenu[] {
  const itens: (ItemDoMenu | null)[] = [];
  const com = (aoEscolher: (() => void) | undefined, item: Omit<ItemDoMenu, "aoEscolher">): ItemDoMenu | null => (aoEscolher ? { ...item, aoEscolher } : null);

  if (contexto === "modelo") {
    itens.push(com(acoes.usarModelo, { rotulo: "Usar modelo", icone: ArrowRight }));
    itens.push(pode.editar ? com(acoes.editar, { rotulo: "Editar", icone: Pencil }) : null);
  } else if (contexto === "lista") {
    itens.push(com(acoes.ver, { rotulo: "Ver relatório", icone: Eye }));
    itens.push(pode.editar ? com(acoes.editar, { rotulo: "Editar", icone: Pencil }) : null);
    itens.push(com(acoes.duplicar, { rotulo: "Duplicar", icone: Copy }));
    itens.push(com(acoes.exportar, { rotulo: "Exportar", icone: Download }));
  } else {
    itens.push(pode.editar ? com(acoes.editar, { rotulo: "Editar", icone: Pencil }) : null);
    itens.push(com(acoes.duplicar, { rotulo: "Duplicar", icone: Copy }));
    itens.push(com(acoes.salvarComoModelo, { rotulo: "Salvar como modelo", icone: Save }));
  }

  const lista = itens.filter((item): item is ItemDoMenu => item !== null);
  const excluir = pode.excluir ? com(acoes.excluir, { rotulo: contexto === "modelo" ? "Excluir modelo" : "Excluir relatório", icone: Trash2, perigo: true, divisorAntes: lista.length > 0 }) : null;
  return excluir ? [...lista, excluir] : lista;
}
