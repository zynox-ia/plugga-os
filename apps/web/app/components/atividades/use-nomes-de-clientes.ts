"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { enviar } from "../../lib/clientes";

const POR_VEZ = 6;

/** Os nomes que a lista inicial de clientes (limitada pela API) não trouxe, lidos um a um pela ficha. */
export function useNomesDeClientes(faltam: string[], conhecidos: Record<string, string>, pode: boolean): Record<string, string> {
  const [lidos, setLidos] = useState<Record<string, string>>({});
  const pedidos = useRef(new Set<string>());
  const chave = faltam.join(",");
  useEffect(() => {
    const novos = pode && chave ? chave.split(",").filter((id) => !pedidos.current.has(id)) : [];
    if (!novos.length) return;
    novos.forEach((id) => pedidos.current.add(id));
    // Sem cancelamento: o pedido fica marcado, então a resposta precisa ser aproveitada.
    void (async () => {
      for (let inicio = 0; inicio < novos.length; inicio += POR_VEZ) {
        const nomes = await Promise.all(novos.slice(inicio, inicio + POR_VEZ).map(async (id) => {
          const resposta = await enviar<{ name: string }>(`/api/clientes/${id}`, "GET");
          return resposta.ok ? [[id, resposta.dados.name] as const] : [];
        }));
        setLidos((atuais) => ({ ...atuais, ...Object.fromEntries(nomes.flat()) }));
      }
    })();
  }, [chave, pode]);
  return useMemo(() => ({ ...conhecidos, ...lidos }), [conhecidos, lidos]);
}
