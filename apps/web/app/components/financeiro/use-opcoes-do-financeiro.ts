"use client";

import type { OpcoesDoFinanceiro } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { enviar } from "../../lib/clientes";

export type LeituraDasOpcoes = { tipo: "lendo" } | { tipo: "erro" } | { tipo: "pronto"; opcoes: OpcoesDoFinanceiro };

/**
 * As opções do Financeiro (categorias, contas correntes, fornecedores e projetos ativos) que os formulários do
 * Centro de custo oferecem, lidas quando o formulário abre pelo proxy `GET /api/financeiro/opcoes`, a mesma
 * leitura que Lançamentos faz. A falha vira estado de erro com nova tentativa, nunca menus vazios.
 */
export function useOpcoesDoFinanceiro(): { leitura: LeituraDasOpcoes; tentarDeNovo: () => void } {
  const [leitura, setLeitura] = useState<LeituraDasOpcoes>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ tipo: "lendo" });
    void enviar<OpcoesDoFinanceiro>("/api/financeiro/opcoes", "GET", undefined, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      setLeitura(r.ok ? { tipo: "pronto", opcoes: r.dados } : { tipo: "erro" });
    });
    return () => controle.abort();
  }, [tentativa]);
  return { leitura, tentarDeNovo: useCallback(() => setTentativa((n) => n + 1), []) };
}
