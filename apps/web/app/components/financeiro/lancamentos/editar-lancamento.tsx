"use client";

import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import type { PropsDaEdicaoDoLancamento } from "./tipos";

/**
 * Editar lançamento: a janela do Novo lançamento já preenchida (título "Editar lançamento", botão "Salvar"), gravando por
 * `PATCH financeiro/lancamentos/:id`. A empresa e o tipo não mudam; o valor só muda pela correção, com motivo (o campo "Motivo da correção"
 * aparece quando o valor muda). Serve à despesa e à receita. Com `somenteValor`, é o "Corrigir valor" da despesa paga: só Valor e Motivo.
 */
export function EditarLancamento({ lancamento, opcoes, gerente, somenteValor, aoCancelar, aoSalvo, aoGravouParte }: PropsDaEdicaoDoLancamento) {
  return <NovoLancamento opcoes={opcoes} usuario={{ id: lancamento.responsavel?.id ?? "", nome: lancamento.responsavel?.nome ?? "" }} aoCancelar={aoCancelar}
    edicao={{ lancamento, gerente, somenteValor, aoSalvo, aoGravouParte }} />;
}
