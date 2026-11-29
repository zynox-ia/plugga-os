"use client";

import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { versaoVigente, type Proposta } from "../../../lib/propostas";
import { calcularProposta } from "../../../lib/propostas-solar";
import { imprimirFolha } from "./imprimir-folha";
import { PreviaDaProposta } from "./previa-da-proposta";

/**
 * "Baixar PDF" sem abrir a ficha: desenha a folha da versão vigente fora da tela, imprime só ela
 * (no diálogo, "Salvar como PDF") e a desmonta. Não envia nada ao cliente nem muda o estado.
 */
export function baixarPdfDaProposta(proposta: Proposta): void {
  const fora = document.createElement("div");
  const raiz = createRoot(fora);
  flushSync(() => raiz.render(<PreviaDaProposta proposta={proposta} resultado={calcularProposta(versaoVigente(proposta).entradas)} />));
  const folha = fora.firstElementChild;
  if (folha instanceof HTMLElement) imprimirFolha(folha);
  raiz.unmount();
}
