"use client";

import {
  listarRelatoriosSalvosRespostaSchema, opcoesDosRelatoriosSchema,
  type CompanyKey, type OpcoesDosRelatorios, type RelatorioSalvo,
} from "@plugga/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ItemComEmpresa } from "../../../../lib/relatorios-filtros";
import { criarResolvedorDeIds, type ResolvedorDeIds, type SituacaoDosIds } from "../../../../lib/relatorios-ids";

/** As leituras das janelas Novo relatório e Novo modelo: as opções dos filtros e os modelos da equipe, pela API do próprio site. */

export type Leitura<T> = { estado: "lendo" } | { estado: "erro" } | { estado: "pronto"; dados: T };

/** Lê um JSON da API e o confere no contrato; `null` quando a resposta é de erro, vem fora do contrato ou falta conexão. */
async function ler<T>(endereco: string, conferir: (corpo: unknown) => T | null, sinal?: AbortSignal): Promise<T | null> {
  try {
    const resposta = await fetch(endereco, { cache: "no-store", ...(sinal ? { signal: sinal } : {}) });
    if (!resposta.ok) return null;
    return conferir(await resposta.json().catch(() => null));
  } catch {
    return null;
  }
}

function useLeitura<T>(endereco: string, conferir: (corpo: unknown) => T | null): { leitura: Leitura<T>; recarregar: () => void } {
  const [leitura, setLeitura] = useState<Leitura<T>>({ estado: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  const conferirRef = useRef(conferir);
  conferirRef.current = conferir;
  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ estado: "lendo" });
    void ler(endereco, (corpo) => conferirRef.current(corpo), controle.signal).then((dados) => {
      if (controle.signal.aborted) return;
      setLeitura(dados === null ? { estado: "erro" } : { estado: "pronto", dados });
    });
    return () => controle.abort();
  }, [endereco, tentativa]);
  return { leitura, recarregar: () => setTentativa((n) => n + 1) };
}

const confereOpcoes = (corpo: unknown) => { const lido = opcoesDosRelatoriosSchema.safeParse(corpo); return lido.success ? lido.data : null; };
const confereModelos = (corpo: unknown) => {
  const lido = listarRelatoriosSalvosRespostaSchema.safeParse(corpo);
  return lido.success ? lido.data.itens.map(({ relatorio }) => relatorio).filter((r) => r.especie === "modelo") : null;
};

/** Os modelos da equipe (espécie `modelo`), do mais recente ao mais antigo, como a API os devolve. */
export const useModelosDaEquipe = (): { leitura: Leitura<readonly RelatorioSalvo[]>; recarregar: () => void } =>
  useLeitura("/api/financeiro/relatorios/salvos?especie=modelo", confereModelos);

export type ListaDeOpcoes = "clientes" | "fornecedores" | "projetos" | "contas";
type Item = OpcoesDosRelatorios[ListaDeOpcoes]["itens"][number];
type Achados = Partial<Record<ListaDeOpcoes, readonly Item[]>>;
const LISTAS = ["clientes", "fornecedores", "projetos", "contas"] as const;

/** Lê o nome e a empresa dos ids em `/opcoes?ids=`; `null` quando a resposta é de erro ou fora do contrato. */
async function lerOsIds(ids: readonly string[]): Promise<Achados | null> {
  const dados = await ler(`/api/financeiro/relatorios/opcoes?ids=${ids.join(",")}`, confereOpcoes);
  return dados ? { clientes: dados.clientes.itens, fornecedores: dados.fornecedores.itens, projetos: dados.projetos.itens, contas: dados.contas.itens } : null;
}

/**
 * As opções dos filtros (o plano, os clientes, fornecedores, projetos e bancos do cadastro) e o que a tela vê além do primeiro lote
 * de 500: a busca no servidor das listas que passam do teto, os nomes e as empresas já vistos, e a leitura dos ids que um
 * relatório ou modelo salvo guarda (o botão de gravar espera por ela: sem a empresa de cada id, trocar a empresa não os limparia).
 */
export function useOpcoesDoRelatorio(empresas: readonly CompanyKey[]) {
  const { leitura, recarregar } = useLeitura("/api/financeiro/relatorios/opcoes", confereOpcoes);
  const opcoes = leitura.estado === "pronto" ? leitura.dados : null;
  const [achados, setAchados] = useState<Achados>({});
  const [buscando, setBuscando] = useState<ListaDeOpcoes | null>(null);
  const [versao, setVersao] = useState(0);
  const vistos = useRef<Record<ListaDeOpcoes, Map<string, Item>>>({ clientes: new Map(), fornecedores: new Map(), projetos: new Map(), contas: new Map() });
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controle = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { clearTimeout(espera.current); controle.current?.abort(); }, []);

  const guardar = useCallback((lidas: Achados) => {
    let novo = false;
    for (const lista of LISTAS) {
      for (const item of lidas[lista] ?? []) {
        if (!vistos.current[lista].has(item.id)) { vistos.current[lista].set(item.id, item); novo = true; }
      }
    }
    if (novo) setVersao((n) => n + 1);
  }, []);

  /** O nome de cada id visto: do primeiro lote, da busca ou da leitura dos ids salvos. */
  const nomes = useMemo(() => {
    const todos = new Map<string, string>();
    for (const lista of LISTAS) for (const item of [...(opcoes?.[lista].itens ?? []), ...vistos.current[lista].values()]) todos.set(item.id, item.nome);
    return todos;
  }, [opcoes, versao]);

  /** Os projetos e os bancos que a tela viu fora do lote, com a empresa. */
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
      void ler(`/api/financeiro/relatorios/opcoes?${consulta.toString()}`, confereOpcoes, atual.signal).then((dados) => {
        if (atual.signal.aborted) return;
        if (dados) guardar({ [lista]: dados[lista].itens });
        setAchados((atuais) => ({ ...atuais, [lista]: dados ? dados[lista].itens : [] }));
        setBuscando(null);
      });
    }, 250);
  }, [empresas, guardar]);

  const resolvedor = useRef<ResolvedorDeIds | undefined>(undefined);
  resolvedor.current ??= criarResolvedorDeIds(lerOsIds, guardar, () => setVersao((n) => n + 1));
  const conhecido = useCallback((id: string) => LISTAS.some((lista) => vistos.current[lista].has(id) || (opcoes?.[lista].itens.some((item) => item.id === id) ?? false)), [opcoes]);
  /** Lê os ids ainda desconhecidos; `denovo` repete a leitura dos que falharam. Espera as opções chegarem. */
  const resolver = useCallback((ids: readonly string[], denovo = false) => { if (opcoes) void resolvedor.current!.resolver(ids, conhecido, denovo); }, [conhecido, opcoes]);
  const situacaoDosIds = (ids: readonly string[]): SituacaoDosIds => resolvedor.current!.situacao(ids, conhecido);

  return { leitura, opcoes, recarregar, achados, buscando, nomes, conhecidos, buscar, resolver, situacaoDosIds };
}
