"use client";

import { opcoesDosRelatoriosSchema, type CompanyKey, type OpcoesDosRelatorios } from "@plugga/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ListaDeOpcoes = "clientes" | "fornecedores" | "projetos" | "contas";
type Achados = Partial<Record<ListaDeOpcoes, OpcoesDosRelatorios[ListaDeOpcoes]["itens"]>>;

/**
 * As listas de cliente, fornecedor, projeto e conta chegam até o teto (500); passando dele, o filtro busca no servidor
 * (`GET /api/financeiro/relatorios/opcoes?busca=`). O que a busca achou substitui a lista enquanto há texto, e os
 * nomes vistos ficam guardados para o resumo do filtro ("3 clientes", ou o nome de um só) não os perder.
 */
export function useBuscaDeOpcoesDoRelatorio(opcoes: OpcoesDosRelatorios, empresas: readonly CompanyKey[]) {
  const [achados, setAchados] = useState<Achados>({});
  const [buscando, setBuscando] = useState<ListaDeOpcoes | null>(null);
  const conhecidos = useRef(new Map<string, string>());
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controle = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { clearTimeout(espera.current); controle.current?.abort(); }, []);

  const nomes = useMemo(() => {
    for (const lista of ["clientes", "fornecedores", "projetos", "contas"] as const) {
      for (const item of [...opcoes[lista].itens, ...(achados[lista] ?? [])]) conhecidos.current.set(item.id, item.nome);
    }
    return new Map(conhecidos.current);
  }, [opcoes, achados]);

  const buscar = useCallback((lista: ListaDeOpcoes, texto: string) => {
    clearTimeout(espera.current);
    controle.current?.abort();
    const termo = texto.trim();
    if (!termo) { setBuscando(null); setAchados((atuais) => ({ ...atuais, [lista]: undefined })); return; }
    setBuscando(lista);
    espera.current = setTimeout(() => {
      const atual = new AbortController();
      controle.current = atual;
      const consulta = new URLSearchParams({ busca: termo, ...(empresas.length ? { empresa: empresas.join(",") } : {}) });
      fetch(`/api/financeiro/relatorios/opcoes?${consulta.toString()}`, { signal: atual.signal, cache: "no-store" })
        .then(async (resposta) => {
          const lido = resposta.ok ? opcoesDosRelatoriosSchema.safeParse(await resposta.json()) : null;
          setAchados((atuais) => ({ ...atuais, [lista]: lido?.success ? lido.data[lista].itens : [] }));
          setBuscando(null);
        })
        .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) { setAchados((atuais) => ({ ...atuais, [lista]: [] })); setBuscando(null); } });
    }, 250);
  }, [empresas]);

  return { achados, buscando, nomes, buscar };
}
