"use client";

import type { AtendimentoPeloEstoque } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";

/** A cobertura do estoque do pedido: `null` enquanto não chega, "erro" se a consulta falhou. */
export type EstadoDaCobertura = AtendimentoPeloEstoque | "erro" | null;

/**
 * Uma consulta só da cobertura para a análise inteira (PLU-328): a lista e o
 * botão "atender pelo estoque" leem o mesmo resultado e não se contradizem.
 * Consulta de novo quando `versao` muda (o pedido mudou) e em `tentarDeNovo`.
 */
export function useCobertura(pedidoId: string, versao: string): { dados: EstadoDaCobertura; tentarDeNovo: () => void } {
  const [estado, setEstado] = useState<{ chave: string; dados: AtendimentoPeloEstoque | "erro" } | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const chave = `${pedidoId}:${versao}:${tentativa}`;
  useEffect(() => {
    const controle = new AbortController();
    void enviar<AtendimentoPeloEstoque>(`/api/suprimentos/compras/pedidos/${encodeURIComponent(pedidoId)}/atendimento`, "GET", undefined, controle.signal)
      .then((r) => { if (!controle.signal.aborted) setEstado({ chave, dados: r.ok ? r.dados : "erro" }); });
    return () => controle.abort();
  }, [pedidoId, chave]);
  const tentarDeNovo = useCallback(() => setTentativa((t) => t + 1), []);
  return { dados: estado?.chave === chave ? estado.dados : null, tentarDeNovo };
}
