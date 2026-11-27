"use client";

import { useEffect } from "react";

import { modalidadeApos, type ModalidadeDeEntrada } from "../lib/modalidade-de-entrada";

/**
 * Marca no <html> como a pessoa está usando a tela (`data-entrada="mouse"` ou `"teclado"`), para o CSS
 * (ui.css) apagar o anel de foco depois de um clique e mantê-lo com Tab e setas. Não renderiza nada.
 */
export function ModalidadeDeEntrada() {
  useEffect(() => {
    const raiz = document.documentElement;
    const mudar = (evento: { tipo: "pointerdown" | "keydown"; tecla?: string }) => {
      const atual = raiz.dataset.entrada as ModalidadeDeEntrada | undefined;
      const proxima = modalidadeApos(evento, atual);
      if (proxima && proxima !== atual) raiz.dataset.entrada = proxima;
    };
    const aoTocar = () => mudar({ tipo: "pointerdown" });
    const aoTeclar = (e: KeyboardEvent) => mudar({ tipo: "keydown", tecla: e.key });
    document.addEventListener("pointerdown", aoTocar, true);
    document.addEventListener("keydown", aoTeclar, true);
    return () => {
      document.removeEventListener("pointerdown", aoTocar, true);
      document.removeEventListener("keydown", aoTeclar, true);
      delete raiz.dataset.entrada;
    };
  }, []);
  return null;
}
