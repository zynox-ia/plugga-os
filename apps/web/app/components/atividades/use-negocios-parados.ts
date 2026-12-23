"use client";

import { listStalledDealsResponseSchema } from "@plugga/shared";
import { useEffect, useRef, useState } from "react";

import type { NegocioParado } from "./agenda-de-atividades";
import type { EscopoDaAgenda } from "./use-agenda-de-atividades";

export type EstadoDosParados = { carregando: boolean; erro: string | null; negocios: NegocioParado[] };

/** Negócios parados (10I) vindos da API: abertos, sem atividade por vir e sem movimento há mais de 7 dias. Só busca com `ativo`. */
export function useNegociosParados(ativo: boolean, escopo: EscopoDaAgenda, nomeDaPessoa: (id: string) => string): EstadoDosParados {
  const nome = useRef(nomeDaPessoa);
  nome.current = nomeDaPessoa;
  const [estado, setEstado] = useState<EstadoDosParados>({ carregando: true, erro: null, negocios: [] });
  useEffect(() => {
    if (!ativo) return;
    const controle = new AbortController();
    setEstado({ carregando: true, erro: null, negocios: [] });
    (async () => {
      try {
        const resposta = await fetch(`/api/atividades/negocios-parados?scope=${escopo}&days=7&limit=100`, { cache: "no-store", signal: controle.signal });
        const dados: unknown = await resposta.json().catch(() => null);
        if (controle.signal.aborted) return;
        const lido = resposta.ok ? listStalledDealsResponseSchema.safeParse(dados) : null;
        if (!lido?.success) { setEstado({ carregando: false, erro: "Não foi possível carregar os negócios parados.", negocios: [] }); return; }
        setEstado({
          carregando: false, erro: null,
          negocios: lido.data.deals.map((negocio) => ({
            id: negocio.dealId, titulo: negocio.title, etapa: negocio.stageName, responsavel: negocio.ownerName ?? nome.current(negocio.ownerId), dias: negocio.daysIdle,
          })),
        });
      } catch {
        if (!controle.signal.aborted) setEstado({ carregando: false, erro: "Sem conexão para carregar os negócios parados.", negocios: [] });
      }
    })();
    return () => controle.abort();
  }, [ativo, escopo]);
  return estado;
}
