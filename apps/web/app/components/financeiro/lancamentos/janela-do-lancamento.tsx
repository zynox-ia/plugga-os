"use client";

import { DetalhesDaDespesa } from "./detalhes-da-despesa";
import { DetalhesDaReceita } from "./detalhes-da-receita";
import type { PropsDaJanelaDoLancamento } from "./tipos";

/** A janela de um lançamento: os detalhes da despesa (Figma 02D) ou os da receita (02I). */
export function JanelaDoLancamento(props: PropsDaJanelaDoLancamento) {
  return props.lancamento.tipo === "saida" ? <DetalhesDaDespesa {...props} /> : <DetalhesDaReceita {...props} />;
}
