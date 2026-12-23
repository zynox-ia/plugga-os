"use client";

import { useState } from "react";

/**
 * A falha da API que a tela guarda (`erro`) fica no alto da janela até a pessoa mexer em algo: depois disso ela é velha e some. Ao enviar de novo,
 * `mostrar` a libera para a próxima falha (a tela limpa o `erro` ao começar o envio e o devolve se falhar).
 */
export function useErroDaJanela(erro: string | null | undefined): { erroVisivel: string | null; esconder: () => void; mostrar: () => void } {
  const [escondido, setEscondido] = useState(false);
  return { erroVisivel: erro && !escondido ? erro : null, esconder: () => setEscondido(true), mostrar: () => setEscondido(false) };
}
