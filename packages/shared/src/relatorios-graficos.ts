import { z } from "zod";

import { decimalString } from "./primitivas.js";
import {
  faixasDeAtraso,
  LIMITE_DE_PARTES_DA_MINIATURA,
  LIMITE_DE_PONTOS_DA_MINIATURA,
  LIMITE_DE_PROJETOS_DA_MINIATURA,
  type GrupoDoResultado,
  type LadoDaMiniatura,
  type LadoDoResultado,
  type MiniaturaDoRelatorio,
  type ResultadoDoRelatorio,
} from "./relatorios-do-financeiro.js";

/**
 * Os números dos gráficos dos Relatórios do Financeiro (PLU-360, Entrega 7): as fatias de um lado, o fluxo "de onde veio, para
 * onde foi" (o Sankey da Visão geral e do PDF) e a miniatura de cada card. Funções puras sobre o `ResultadoDoRelatorio` que a
 * API já devolve (`GET /financeiro/relatorios/resultado`), na aritmética de centavos (nada de ponto flutuante), para a API (card
 * e PDF) e a web (detalhes) mostrarem os mesmos números. Os nomes vêm sempre do resultado, que os leu do cadastro.
 */

// ---------------------------------------------------------------- aritmética de centavos

/** "1234.50" ou "-1234.50" em centavos. */
export function centavosDoDecimal(valor: string): bigint {
  const negativo = valor.startsWith("-");
  const [inteiro = "0", casas = ""] = (negativo ? valor.slice(1) : valor).split(".");
  const centavos = BigInt(inteiro) * 100n + BigInt(`${casas}00`.slice(0, 2));
  return negativo ? -centavos : centavos;
}

/** O inverso: centavos em "1234.50" (com "-" no negativo). */
export function decimalDosCentavos(centavos: bigint): string {
  const negativo = centavos < 0n;
  const absoluto = negativo ? -centavos : centavos;
  return `${negativo ? "-" : ""}${absoluto / 100n}.${String(absoluto % 100n).padStart(2, "0")}`;
}

/** A parte sobre o total, em porcentagem com uma casa ("27.7"; "-12.5" para a parte negativa; "0.0" sobre total nulo ou negativo). */
export function percentualDosCentavos(parte: bigint, total: bigint): string {
  if (total <= 0n) return "0.0";
  const negativo = parte < 0n;
  const modulo = negativo ? -parte : parte;
  const decimos = (modulo * 2000n + total) / (2n * total);
  return `${negativo && decimos > 0n ? "-" : ""}${decimos / 10n}.${decimos % 10n}`;
}

// ---------------------------------------------------------------- as fatias de um lado

/** Uma fatia de um lado: um grupo (ou uma categoria) com o total, a quantidade e o percentual sobre o total do lado. */
export type ParteDoLado = { chave: string; nome: string; total: string; quantidade: number; percentual: string };
export type ParteAgrupada = ParteDoLado & { outros: boolean };

/**
 * A unidade das fatias: o grupo do resultado (o grupo do plano, o fornecedor, o cliente, o projeto), ou a categoria (as linhas,
 * somando a mesma categoria dos grupos) quando o grupo não diz nada: no agrupamento por período e por faixa de atraso, e no
 * modelo Impostos (a modalidade é a categoria: ISS, ICMS...).
 */
export function unidadeDasPartes(resultado: Pick<ResultadoDoRelatorio, "modelo" | "agrupamento">): "grupo" | "categoria" {
  if (resultado.agrupamento === "periodo" || resultado.agrupamento === "atraso") return "categoria";
  return resultado.modelo === "impostos" && resultado.agrupamento === "categorias" ? "categoria" : "grupo";
}

const SEM = "sem";

/** Do maior total para o menor, o nome no empate, e o "Sem X" por último (a mesma ordem do motor). */
function porTotal(a: { chave: string; nome: string; centavos: bigint }, b: { chave: string; nome: string; centavos: bigint }): number {
  const semA = a.chave === SEM ? 1 : 0;
  const semB = b.chave === SEM ? 1 : 0;
  if (semA !== semB) return semA - semB;
  if (a.centavos !== b.centavos) return a.centavos < b.centavos ? 1 : -1;
  return a.nome.localeCompare(b.nome, "pt-BR") || a.chave.localeCompare(b.chave);
}

/** Todas as fatias do lado na unidade pedida, ordenadas (maior primeiro), com o percentual sobre o total do lado. */
export function partesDoLado(lado: LadoDoResultado, unidade: "grupo" | "categoria"): ParteDoLado[] {
  const somas = new Map<string, { chave: string; nome: string; centavos: bigint; quantidade: number }>();
  const somar = (chave: string, nome: string, total: string, quantidade: number) => {
    const atual = somas.get(chave) ?? { chave, nome, centavos: 0n, quantidade: 0 };
    atual.centavos += centavosDoDecimal(total);
    atual.quantidade += quantidade;
    somas.set(chave, atual);
  };
  for (const grupo of lado.grupos) {
    if (unidade === "grupo") somar(grupo.chave, grupo.nome, grupo.total, grupo.quantidade);
    else for (const linha of grupo.linhas) somar(linha.chave, linha.nome, linha.total, linha.quantidade);
  }
  const totalDoLado = centavosDoDecimal(lado.total);
  return [...somas.values()]
    .sort(porTotal)
    .map((s) => ({ chave: s.chave, nome: s.nome, total: decimalDosCentavos(s.centavos), quantidade: s.quantidade, percentual: percentualDosCentavos(s.centavos, totalDoLado) }));
}

/** As `maximo` maiores fatias e, se houver mais, uma última "Outros" com a soma do resto. */
export function agruparOutros(partes: readonly ParteDoLado[], maximo: number, totalDoLado: string): ParteAgrupada[] {
  const maiores = partes.slice(0, maximo).map((p) => ({ ...p, outros: false }));
  const resto = partes.slice(maximo);
  if (resto.length === 0) return maiores;
  const centavos = resto.reduce((soma, p) => soma + centavosDoDecimal(p.total), 0n);
  const quantidade = resto.reduce((soma, p) => soma + p.quantidade, 0);
  return [...maiores, { chave: "outros", nome: "Outros", total: decimalDosCentavos(centavos), quantidade, percentual: percentualDosCentavos(centavos, centavosDoDecimal(totalDoLado)), outros: true }];
}

// ---------------------------------------------------------------- o fluxo "de onde veio, para onde foi" (07D, 07P e 07Q)

export const parteDoFluxoSchema = z.object({
  chave: z.string(),
  nome: z.string(),
  total: decimalString,
  quantidade: z.number().int().nonnegative(),
  /** Sobre o fluxo (`base`), com uma casa. */
  percentual: z.string().regex(/^\d{1,3}\.\d$/),
  /** `parte` é um grupo; `outros` soma o resto; `sobra` (destino) e `falta` (origem) fecham a conta quando entradas e saídas diferem. */
  especie: z.enum(["parte", "outros", "sobra", "falta"]),
});
export type ParteDoFluxo = z.infer<typeof parteDoFluxoSchema>;

export const fluxoDoRelatorioSchema = z.object({
  entradas: decimalString,
  saidas: decimalString,
  /** Entradas menos saídas, com sinal. */
  resultado: z.string().regex(/^-?\d+\.\d{2}$/),
  /** O resultado sobre as entradas, com uma casa e sinal ("27.7", "-8.0"); nulo sem entradas. */
  margem: z.string().regex(/^-?\d{1,3}\.\d$/).nullable(),
  /** O que passa pelo meio do desenho: o maior entre entradas e saídas, a base dos percentuais. */
  base: decimalString,
  /** O que entrou: as maiores fatias das entradas (mais "Outros") e, se saiu mais do que entrou, a "Falta". */
  origens: z.array(parteDoFluxoSchema),
  /** Para onde foi: as maiores fatias das saídas (mais "Outros") e, se entrou mais do que saiu, a "Sobra". */
  destinos: z.array(parteDoFluxoSchema),
});
export type FluxoDoRelatorio = z.infer<typeof fluxoDoRelatorioSchema>;

export const LIMITE_DE_PARTES_DO_FLUXO = 4;

/**
 * O fluxo do resultado: as entradas por fatia à esquerda, as saídas por fatia à direita e a "Sobra" (ou a "Falta"), com o
 * percentual de cada uma sobre o que passa pelo meio. Só existe com os dois lados e algum valor; senão, `null`.
 */
export function fluxoDoResultado(resultado: ResultadoDoRelatorio, maximoDePartes: number = LIMITE_DE_PARTES_DO_FLUXO): FluxoDoRelatorio | null {
  if (!resultado.entradas || !resultado.saidas) return null;
  const e = centavosDoDecimal(resultado.entradas.total);
  const s = centavosDoDecimal(resultado.saidas.total);
  const base = e > s ? e : s;
  if (base <= 0n) return null;
  const unidade = unidadeDasPartes(resultado);
  const paraFluxo = (partes: ParteAgrupada[]): ParteDoFluxo[] =>
    partes.map((p) => ({
      chave: p.chave, nome: p.nome, total: p.total, quantidade: p.quantidade, percentual: percentualDosCentavos(centavosDoDecimal(p.total), base), especie: p.outros ? "outros" : "parte",
    }));
  const origens = paraFluxo(agruparOutros(partesDoLado(resultado.entradas, unidade), maximoDePartes, resultado.entradas.total));
  const destinos = paraFluxo(agruparOutros(partesDoLado(resultado.saidas, unidade), maximoDePartes, resultado.saidas.total));
  if (s > e) origens.push({ chave: "falta", nome: "Falta", total: decimalDosCentavos(s - e), quantidade: 0, percentual: percentualDosCentavos(s - e, base), especie: "falta" });
  if (e > s) destinos.push({ chave: "sobra", nome: "Sobra", total: decimalDosCentavos(e - s), quantidade: 0, percentual: percentualDosCentavos(e - s, base), especie: "sobra" });
  return {
    entradas: decimalDosCentavos(e),
    saidas: decimalDosCentavos(s),
    resultado: decimalDosCentavos(e - s),
    margem: e > 0n ? percentualDosCentavos(e - s, e) : null,
    base: decimalDosCentavos(base),
    origens,
    destinos,
  };
}

/** A margem do resultado sobre as entradas ("27.7"); nula sem os dois lados ou sem entradas. */
export function margemDoResultado(resultado: Pick<ResultadoDoRelatorio, "entradas" | "saidas">): string | null {
  if (!resultado.entradas || !resultado.saidas) return null;
  const e = centavosDoDecimal(resultado.entradas.total);
  return e > 0n ? percentualDosCentavos(e - centavosDoDecimal(resultado.saidas.total), e) : null;
}

// ---------------------------------------------------------------- a miniatura do card (07A)

const ZERO = "0.00";

function ladoDaMiniatura(lado: LadoDoResultado | null, unidade: "grupo" | "categoria"): LadoDaMiniatura | null {
  if (!lado) return null;
  const partes = agruparOutros(partesDoLado(lado, unidade), LIMITE_DE_PARTES_DA_MINIATURA, lado.total);
  return { total: lado.total, partes: partes.map((p) => ({ nome: p.nome, total: p.total, percentual: p.percentual, outros: p.outros })) };
}

const totalDoGrupo = (lado: LadoDoResultado | null, chave: string): string | null => (lado ? lado.grupos.find((g) => g.chave === chave)?.total ?? ZERO : null);

/** Os grupos das duas lados, união por chave (a janela, o projeto), na ordem em que `ordenar` os põe. */
function gruposDosDoisLados(resultado: ResultadoDoRelatorio): GrupoDoResultado[] {
  const porChave = new Map<string, GrupoDoResultado>();
  for (const lado of [resultado.entradas, resultado.saidas]) for (const grupo of lado?.grupos ?? []) if (!porChave.has(grupo.chave)) porChave.set(grupo.chave, grupo);
  return [...porChave.values()];
}

/**
 * A miniatura do card do relatório (07A), do modelo dele, a partir do resultado já calculado: as mesmas somas do resumo, uma
 * consulta só por relatório. Sem dados, vazia (ver `miniaturaDoRelatorioSchema`).
 */
export function miniaturaDoResultado(resultado: ResultadoDoRelatorio): MiniaturaDoRelatorio {
  const unidade = unidadeDasPartes(resultado);
  switch (resultado.modelo) {
    case "categorias":
      return { modelo: "categorias", entradas: ladoDaMiniatura(resultado.entradas, unidade), saidas: ladoDaMiniatura(resultado.saidas, unidade) };
    case "impostos":
    case "fornecedor":
      return { modelo: resultado.modelo, lado: ladoDaMiniatura(resultado.saidas ?? resultado.entradas, unidade) };
    case "cliente":
      return { modelo: "cliente", lado: ladoDaMiniatura(resultado.entradas ?? resultado.saidas, unidade) };
    case "projeto": {
      if (resultado.agrupamento !== "projeto") return { modelo: "projeto", projetos: [] };
      const projetos = gruposDosDoisLados(resultado).map((grupo) => {
        const entradas = totalDoGrupo(resultado.entradas, grupo.chave);
        const saidas = totalDoGrupo(resultado.saidas, grupo.chave);
        return { chave: grupo.chave, nome: grupo.nome, entradas, saidas, centavos: centavosDoDecimal(entradas ?? ZERO) + centavosDoDecimal(saidas ?? ZERO) };
      });
      return {
        modelo: "projeto",
        projetos: projetos.sort(porTotal).slice(0, LIMITE_DE_PROJETOS_DA_MINIATURA).map(({ nome, entradas, saidas }) => ({ nome, entradas, saidas })),
      };
    }
    case "fluxo":
    case "comparativo": {
      const janela = resultado.janela;
      const grupos = resultado.agrupamento === "periodo" ? gruposDosDoisLados(resultado).filter((g) => g.inicio !== null) : [];
      grupos.sort((a, b) => (a.inicio ?? "").localeCompare(b.inicio ?? ""));
      const pontos = grupos.slice(-LIMITE_DE_PONTOS_DA_MINIATURA).map((grupo) => ({
        inicio: grupo.inicio ?? "",
        entradas: totalDoGrupo(resultado.entradas, grupo.chave),
        saidas: totalDoGrupo(resultado.saidas, grupo.chave),
      }));
      if (resultado.modelo === "fluxo") return { modelo: "fluxo", janela, pontos };
      return {
        modelo: "comparativo",
        janela,
        pontos: pontos.map((p) => ({ ...p, resultado: p.entradas !== null && p.saidas !== null ? decimalDosCentavos(centavosDoDecimal(p.entradas) - centavosDoDecimal(p.saidas)) : null })),
      };
    }
    case "abertas": {
      const quantidade = (resultado.entradas?.quantidade ?? 0) + (resultado.saidas?.quantidade ?? 0);
      if (resultado.agrupamento !== "atraso" || quantidade === 0) return { modelo: "abertas", faixas: [] };
      return { modelo: "abertas", faixas: faixasDeAtraso.map((faixa) => ({ faixa, aReceber: totalDoGrupo(resultado.entradas, faixa), aPagar: totalDoGrupo(resultado.saidas, faixa) })) };
    }
  }
}
