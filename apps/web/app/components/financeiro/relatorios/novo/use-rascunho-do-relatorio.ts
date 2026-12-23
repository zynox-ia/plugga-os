"use client";

import type { OpcoesDosRelatorios } from "@plugga/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ajustarFiltros, filtrosIniciais, idsDasListas, opcoesConhecidas, type FiltrosEmEdicao } from "../../../../lib/relatorios-filtros";
import { corpoDaGravacao, errosDaApi, filtroDeEmpresa, type EscolhaDeEmpresa, type ErrosDaJanela, type Gravacao, type Rascunho } from "../../../../lib/relatorios-novo";
import { useOpcoesDoRelatorio } from "./use-opcoes-do-relatorio";

const SEM_OPCOES: OpcoesDosRelatorios = { plano: [], fornecedores: { itens: [], total: 0 }, clientes: { itens: [], total: 0 }, projetos: { itens: [], total: 0 }, contas: { itens: [], total: 0 } };

/**
 * O que as janelas de relatório decidem em comum: o rascunho, as opções dos filtros, o nome sugerido (que acompanha o período e o tipo
 * até a pessoa digitar o seu), a limpeza dos filtros que deixam de valer, a espera pela leitura dos ids salvos e a conferência do
 * corpo antes de gravar. A janela só desenha e grava.
 */
export function useRascunhoDoRelatorio(inicial: Rascunho, opcoes: { sugerirNome?: (r: Rascunho) => string } = {}) {
  const { sugerirNome } = opcoes;
  const [rascunho, setRascunho] = useState<Rascunho>(() => (sugerirNome && !inicial.nome ? { ...inicial, nome: sugerirNome(inicial) } : inicial));
  const nomeTocado = useRef(!sugerirNome || Boolean(inicial.nome));
  const sugerir = useRef(sugerirNome);
  sugerir.current = sugerirNome;
  const [erros, setErros] = useState<ErrosDaJanela>({});

  const busca = useOpcoesDoRelatorio(rascunho.filtros.empresa ?? []);
  const conhecidas = useMemo(() => (busca.opcoes ? opcoesConhecidas(busca.opcoes, busca.conhecidos) : SEM_OPCOES), [busca.opcoes, busca.conhecidos]);
  const conhecidasRef = useRef(conhecidas);
  conhecidasRef.current = conhecidas;

  const idsSalvos = idsDasListas(rascunho.filtros).join(",");
  // Ao abrir um relatório ou modelo salvo, lê os ids que ficaram fora do lote de 500 (nome e empresa); a gravação espera por isso.
  const { resolver } = busca;
  useEffect(() => { if (idsSalvos) resolver(idsSalvos.split(",")); }, [idsSalvos, resolver]);
  const leituraDosIds = busca.situacaoDosIds(idsDasListas(rascunho.filtros));

  const comSugestao = useCallback((r: Rascunho): Rascunho => (!nomeTocado.current && sugerir.current ? { ...r, nome: sugerir.current(r) } : r), []);

  // Com o cadastro (ou as empresas) mudado, sai o que o recorte não permite mais.
  useEffect(() => {
    if (!busca.opcoes) return;
    setRascunho((atual) => {
      const ajustados = ajustarFiltros(atual.modelo, atual.filtros, conhecidas);
      return JSON.stringify(ajustados) === JSON.stringify(atual.filtros) ? atual : { ...atual, filtros: ajustados };
    });
  }, [conhecidas, busca.opcoes]);

  const limpar = useCallback((campos: readonly string[]) => setErros((atuais) => Object.fromEntries(Object.entries(atuais).filter(([campo]) => !campos.includes(campo))) as ErrosDaJanela), []);

  /** Muda campos do rascunho; mexer no nome encerra a sugestão automática. */
  const mudar = useCallback((parcial: Partial<Rascunho>) => {
    if (parcial.nome !== undefined) nomeTocado.current = true;
    setRascunho((atual) => comSugestao({ ...atual, ...parcial }));
    limpar([...Object.keys(parcial), ...(parcial.atalho || parcial.de || parcial.ate ? ["periodo"] : [])]);
  }, [comSugestao, limpar]);

  /** Muda filtros: a empresa, o agrupamento, o lado e o resto, já sem o que deixou de valer. */
  const mudarFiltros = useCallback((parcial: FiltrosEmEdicao) => {
    setRascunho((atual) => comSugestao({ ...atual, filtros: ajustarFiltros(atual.modelo, { ...atual.filtros, ...parcial }, conhecidasRef.current) }));
    limpar(Object.keys(parcial));
  }, [comSugestao, limpar]);

  const mudarEmpresa = useCallback((escolha: EscolhaDeEmpresa) => {
    setRascunho((atual) => {
      const resto: FiltrosEmEdicao = { ...atual.filtros };
      delete resto.empresa;
      return comSugestao({ ...atual, filtros: ajustarFiltros(atual.modelo, { ...resto, ...filtroDeEmpresa(escolha) }, conhecidasRef.current) });
    });
    limpar(["empresa"]);
  }, [comSugestao, limpar]);

  /** Outro tipo: os filtros recomeçam (só a empresa fica) e a janela e o período seguem o que a pessoa já escolheu. */
  const mudarModelo = useCallback((modelo: Rascunho["modelo"]) => {
    setRascunho((atual) => comSugestao({
      ...atual, modelo,
      filtros: ajustarFiltros(modelo, { ...filtrosIniciais(modelo), ...(atual.filtros.empresa ? { empresa: atual.filtros.empresa } : {}) }, conhecidasRef.current),
    }));
    setErros({});
  }, [comSugestao]);

  /** Troca o rascunho inteiro (outro modelo no passo 1): a sugestão do nome volta a valer. */
  const trocarRascunho = useCallback((proximo: Rascunho) => {
    nomeTocado.current = !sugerir.current || Boolean(proximo.nome);
    setRascunho(!nomeTocado.current && sugerir.current ? { ...proximo, nome: sugerir.current(proximo) } : proximo);
    setErros({});
  }, []);

  /** O corpo conferido para gravar (os filtros já ajustados), ou os avisos de cada campo. */
  function conferir(especie: Gravacao["especie"], periodoDoRascunho: Gravacao["periodo"]) {
    const filtros = ajustarFiltros(rascunho.modelo, rascunho.filtros, conhecidas);
    const resultado = corpoDaGravacao({ especie, nome: rascunho.nome, modelo: rascunho.modelo, filtros, periodo: periodoDoRascunho });
    setErros(resultado.erros);
    return resultado.corpo;
  }

  /** O erro da API: cada aviso no campo certo; devolve o texto do alto da janela (o geral, ou "Confira os campos destacados."). */
  function mostrarErroDaApi(erro: { mensagem: string; porCampo: Record<string, string> }): string | null {
    const { porCampo, geral } = errosDaApi(erro);
    setErros(porCampo);
    return geral ?? (Object.keys(porCampo).length ? "Confira os campos destacados." : null);
  }

  const aguardando = busca.leitura.estado === "lendo" || leituraDosIds.lendo;
  const falhou = busca.leitura.estado === "erro" || leituraDosIds.falhou;

  return {
    rascunho, mudar, mudarFiltros, mudarEmpresa, mudarModelo, trocarRascunho, erros, setErros, conferir, mostrarErroDaApi,
    busca, conhecidas, aguardando, falhou, idsSalvos,
  };
}

export type EstadoDoRascunho = ReturnType<typeof useRascunhoDoRelatorio>;
