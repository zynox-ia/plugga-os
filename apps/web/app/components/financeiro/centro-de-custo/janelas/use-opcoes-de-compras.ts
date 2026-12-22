"use client";

import type { OpcoesDeCompraResposta } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { enviar } from "../../../../lib/clientes";

export type LeituraDasOpcoesDeCompras = { tipo: "lendo" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; opcoes: OpcoesDeCompraResposta };

/**
 * As opções de Compras (fornecedores ativos, projetos ativos e as pessoas com acesso a Compras) que a Nova cotação e o Pedir compra oferecem,
 * lidas quando a janela abre, por `GET /api/suprimentos/compras/opcoes`. A falha vira estado de erro com nova tentativa, nunca menus vazios.
 */
export function useOpcoesDeCompras(): { leitura: LeituraDasOpcoesDeCompras; tentarDeNovo: () => void } {
  const [leitura, setLeitura] = useState<LeituraDasOpcoesDeCompras>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ tipo: "lendo" });
    void enviar<OpcoesDeCompraResposta>("/api/suprimentos/compras/opcoes", "GET", undefined, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      setLeitura(r.ok ? { tipo: "pronto", opcoes: r.dados } : { tipo: "erro", mensagem: r.erro.mensagem });
    });
    return () => controle.abort();
  }, [tentativa]);
  return { leitura, tentarDeNovo: useCallback(() => setTentativa((n) => n + 1), []) };
}
