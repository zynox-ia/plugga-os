"use client";

import { opcoesDosRelatoriosSchema, type CompanyKey, type OpcoesDosRelatorios } from "@plugga/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ItemComEmpresa } from "../../lib/relatorios-filtros";

export type ListaDeOpcoes = "clientes" | "fornecedores" | "projetos" | "contas";
type Item = OpcoesDosRelatorios[ListaDeOpcoes]["itens"][number];
type Achados = Partial<Record<ListaDeOpcoes, readonly Item[]>>;
const LISTAS = ["clientes", "fornecedores", "projetos", "contas"] as const;

/**
 * As listas de cliente, fornecedor, projeto e conta chegam até o teto (500); passando dele, o filtro busca no servidor
 * (`GET /api/financeiro/relatorios/opcoes?busca=`). O que a busca achou substitui a lista enquanto há texto. Tudo o que a
 * tela já viu (do lote, da busca e dos ids que o relatório salvo guarda, resolvidos por `resolver`) fica guardado com o
 * nome e a empresa: o resumo do filtro ("3 clientes", ou o nome de um só) não os perde, e a troca de empresa do filtro
 * limpa também as escolhas que vieram de fora do lote.
 */
export function useBuscaDeOpcoesDoRelatorio(opcoes: OpcoesDosRelatorios, empresas: readonly CompanyKey[]) {
  const [achados, setAchados] = useState<Achados>({});
  const [buscando, setBuscando] = useState<ListaDeOpcoes | null>(null);
  const [versao, setVersao] = useState(0);
  const vistos = useRef<Record<ListaDeOpcoes, Map<string, Item>>>({ clientes: new Map(), fornecedores: new Map(), projetos: new Map(), contas: new Map() });
  const pedidos = useRef(new Set<string>());
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controle = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { clearTimeout(espera.current); controle.current?.abort(); }, []);

  const guardar = useCallback((lidas: Partial<Record<ListaDeOpcoes, readonly Item[]>>) => {
    let novo = false;
    for (const lista of LISTAS) {
      for (const item of lidas[lista] ?? []) {
        if (!vistos.current[lista].has(item.id)) { vistos.current[lista].set(item.id, item); novo = true; }
      }
    }
    if (novo) setVersao((n) => n + 1);
  }, []);

  // `versao` avisa que o que a tela viu cresceu: os mapas guardados em `vistos` não são estado do React.
  const nomes = useMemo(() => {
    const todos = new Map<string, string>();
    for (const lista of LISTAS) {
      for (const item of [...opcoes[lista].itens, ...vistos.current[lista].values()]) todos.set(item.id, item.nome);
    }
    return todos;
  }, [opcoes, versao]);

  /** Os projetos e as contas que a tela viu fora do lote, com a empresa. */
  const conhecidos = useMemo(() => ({
    projetos: [...vistos.current.projetos.values()].flatMap((item) => ("empresa" in item ? [item as ItemComEmpresa] : [])),
    contas: [...vistos.current.contas.values()].flatMap((item) => ("empresa" in item ? [item as ItemComEmpresa] : [])),
  }), [versao]);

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
          if (lido?.success) guardar({ [lista]: lido.data[lista].itens });
          setAchados((atuais) => ({ ...atuais, [lista]: lido?.success ? lido.data[lista].itens : [] }));
          setBuscando(null);
        })
        .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) { setAchados((atuais) => ({ ...atuais, [lista]: [] })); setBuscando(null); } });
    }, 250);
  }, [empresas, guardar]);

  /**
   * Resolve os ids que o relatório salvo guarda e que a tela ainda não conhece (nome e empresa), ao abrir a edição: o item
   * que ficou fora do lote de 500 aparece marcado no menu, com o nome, e a troca de empresa o limpa quando não vale mais.
   */
  const resolver = useCallback((ids: readonly string[]) => {
    const conhecido = (id: string) => LISTAS.some((lista) => vistos.current[lista].has(id) || opcoes[lista].itens.some((item) => item.id === id));
    const faltam = ids.filter((id) => !pedidos.current.has(id) && !conhecido(id));
    if (!faltam.length) return;
    for (const id of faltam) pedidos.current.add(id);
    fetch(`/api/financeiro/relatorios/opcoes?ids=${faltam.join(",")}`, { cache: "no-store" })
      .then(async (resposta) => {
        const lido = resposta.ok ? opcoesDosRelatoriosSchema.safeParse(await resposta.json()) : null;
        if (lido?.success) guardar({ clientes: lido.data.clientes.itens, fornecedores: lido.data.fornecedores.itens, projetos: lido.data.projetos.itens, contas: lido.data.contas.itens });
      })
      .catch(() => { for (const id of faltam) pedidos.current.delete(id); });
  }, [opcoes, guardar]);

  return { achados, buscando, nomes, conhecidos, buscar, resolver };
}
