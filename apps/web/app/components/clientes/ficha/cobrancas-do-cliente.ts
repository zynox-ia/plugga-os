"use client";

import type { CobrancasDoCliente } from "@plugga/shared";
import { useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";

/** Cobranças em aberto do cliente (`GET /api/financeiro/clientes/:id/cobrancas`); `"erro"` quando falha ou falta a permissão do financeiro. */
export function useCobrancasDoCliente(clienteId: string) {
  const [cobrancas, setCobrancas] = useState<CobrancasDoCliente | "erro" | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const resposta = await enviar<CobrancasDoCliente>(`/api/financeiro/clientes/${encodeURIComponent(clienteId)}/cobrancas`, "GET", undefined, controle.signal);
      if (!controle.signal.aborted) setCobrancas(resposta.ok ? resposta.dados : "erro");
    })();
    return () => controle.abort();
  }, [clienteId]);
  return cobrancas;
}
