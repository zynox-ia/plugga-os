"use client";

import { contractListSchema, type ContractSummary } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

export type EstadoDosContratos =
  | { situacao: "carregando" }
  | { situacao: "erro"; mensagem: string }
  | { situacao: "pronto"; contratos: ContractSummary[] };

const SEM_SERVICO = "Não foi possível carregar os contratos agora.";

/** Contratos do cliente (`GET /api/clientes/:id/contratos`, mais recentes primeiro). `recarregar` refaz a busca. */
export function useContratosDoCliente(clienteId: string): { estado: EstadoDosContratos; recarregar: () => void } {
  const [estado, setEstado] = useState<EstadoDosContratos>({ situacao: "carregando" });
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    setEstado((atual) => (atual.situacao === "pronto" ? atual : { situacao: "carregando" }));
    void (async () => {
      try {
        const resposta = await fetch(`/api/clientes/${encodeURIComponent(clienteId)}/contratos`, { signal: controle.signal, cache: "no-store" });
        if (!resposta.ok) throw new Error(String(resposta.status));
        const lista = contractListSchema.parse(await resposta.json());
        const contratos = [...lista.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setEstado({ situacao: "pronto", contratos });
      } catch (erro) {
        if (controle.signal.aborted) return;
        void erro;
        setEstado({ situacao: "erro", mensagem: SEM_SERVICO });
      }
    })();
    return () => controle.abort();
  }, [clienteId, rodada]);

  const recarregar = useCallback(() => setRodada((valor) => valor + 1), []);
  return { estado, recarregar };
}
