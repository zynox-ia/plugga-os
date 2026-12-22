import type { FaixaDeAtraso, JanelaDoRelatorio, LadoDaMiniatura, MiniaturaDoRelatorio } from "@plugga/shared";

import { centavosDoDecimalDaApi } from "./centro-de-custo.ts";

/**
 * A miniatura de cada relatório (Figma 07A): o gráfico do card. O contrato da API manda `resumo.miniatura`, uma união por `modelo`, e a web escolhe a
 * forma do gráfico pelo modelo: barras (categorias e projeto), anel (impostos), ranking (fornecedor e cliente), colunas semanais (fluxo), colunas por
 * faixa (abertas) e linha (comparativo). Aqui o contrato vira centavos inteiros e a forma de desenhar. Dado fora do contrato não é escondido: a leitura
 * da lista já recusa o corpo (o estado de erro da tela), e esta conversão não inventa valor. Regra pura, sem React.
 */

export type ParteDaMiniatura = { nome: string; valor: number };
export type ItemDoRanking = { nome: string; valor: number; parte: number };
export type FaixaDaMiniatura = { faixa: FaixaDeAtraso; aReceber: number; aPagar: number };
export type ColunaDaSemana = { inicio: string; entradas: number; saidas: number };
export type PontoDoMes = { inicio: string; entradas: number; saidas: number };

export type Miniatura =
  /** `totalDasEntradas`/`totalDasSaidas`: o total do lado NO RELATÓRIO (o contrato traz), não a soma do que o card desenha. */
  | { tipo: "barras"; entradas: ParteDaMiniatura[] | null; saidas: ParteDaMiniatura[] | null; totalDasEntradas: number; totalDasSaidas: number }
  | { tipo: "anel"; partes: ParteDaMiniatura[] }
  | { tipo: "ranking"; itens: ItemDoRanking[] }
  | { tipo: "semanas"; semanas: ColunaDaSemana[] }
  | { tipo: "faixas"; faixas: FaixaDaMiniatura[] }
  | { tipo: "meses"; janela: JanelaDoRelatorio | null; pontos: PontoDoMes[] }
  | { tipo: "vazia" };

export const MINIATURA_VAZIA: Miniatura = { tipo: "vazia" };

export const FAIXAS_DA_MINIATURA: readonly FaixaDeAtraso[] = ["a_vencer", "ate_30", "de_31_a_60", "mais_de_60"];
export const ROTULO_DA_FAIXA: Record<FaixaDeAtraso, string> = { a_vencer: "A vencer", ate_30: "Até 30 dias", de_31_a_60: "31 a 60", mais_de_60: "Mais de 60" };

/** Quantas colunas semanais o card cabe (o Figma desenha 8). Mais pontos que isso são agrupados, somando: o total não muda. */
export const COLUNAS_DO_FLUXO = 8;

const c = (decimal: string | null): number => (decimal === null ? 0 : centavosDoDecimalDaApi(decimal));

const partesDoLado = (lado: LadoDaMiniatura): ParteDaMiniatura[] => lado.partes.map((p) => ({ nome: p.nome, valor: c(p.total) })).filter((p) => p.valor > 0);

/** O lado que o relatório lê e que tem movimento; sem partes, o lado conta como sem movimento. */
function ladoComMovimento(lado: LadoDaMiniatura | null): ParteDaMiniatura[] | null {
  if (!lado) return null;
  const partes = partesDoLado(lado);
  return partes.length ? partes : null;
}

/** Agrupa pontos consecutivos em até `maximo` colunas, somando entradas e saídas: o card cabe e os totais não mudam. */
export function agruparPontos<T extends { entradas: number; saidas: number; inicio: string }>(pontos: readonly T[], maximo: number): { inicio: string; entradas: number; saidas: number }[] {
  const tamanho = Math.max(1, Math.ceil(pontos.length / maximo));
  const grupos: { inicio: string; entradas: number; saidas: number }[] = [];
  for (let i = 0; i < pontos.length; i += tamanho) {
    const fatia = pontos.slice(i, i + tamanho);
    grupos.push({ inicio: fatia[0]!.inicio, entradas: fatia.reduce((s, p) => s + p.entradas, 0), saidas: fatia.reduce((s, p) => s + p.saidas, 0) });
  }
  return grupos;
}

/** O contrato da miniatura (por modelo) na forma que o card desenha; sem movimento no período, a miniatura vazia. */
export function miniaturaDoContrato(m: MiniaturaDoRelatorio): Miniatura {
  switch (m.modelo) {
    case "categorias": {
      const entradas = ladoComMovimento(m.entradas);
      const saidas = ladoComMovimento(m.saidas);
      return entradas || saidas ? { tipo: "barras", entradas, saidas, totalDasEntradas: c(m.entradas?.total ?? null), totalDasSaidas: c(m.saidas?.total ?? null) } : MINIATURA_VAZIA;
    }
    case "projeto": {
      const entradas = ladoComMovimento(m.entradas);
      const saidas = ladoComMovimento(m.saidas);
      return entradas || saidas ? { tipo: "barras", entradas, saidas, totalDasEntradas: c(m.entradas?.total ?? null), totalDasSaidas: c(m.saidas?.total ?? null) } : MINIATURA_VAZIA;
    }
    case "impostos": {
      const partes = m.lado ? partesDoLado(m.lado) : [];
      return partes.length ? { tipo: "anel", partes } : MINIATURA_VAZIA;
    }
    case "fornecedor":
    case "cliente": {
      // O ranking mostra os três maiores nomeados; a parte "Outros" fica de fora (ela é a soma do resto, não um fornecedor ou cliente).
      const itens = (m.lado?.partes ?? []).filter((p) => !p.outros && c(p.total) > 0).slice(0, 3)
        .map((p) => ({ nome: p.nome, valor: c(p.total), parte: Math.min(1, Number(p.percentual) / 100) }));
      return itens.length ? { tipo: "ranking", itens } : MINIATURA_VAZIA;
    }
    case "fluxo": {
      const pontos = m.pontos.map((p) => ({ inicio: p.inicio, entradas: c(p.entradas), saidas: c(p.saidas) }));
      return pontos.some((p) => p.entradas > 0 || p.saidas > 0) ? { tipo: "semanas", semanas: agruparPontos(pontos, COLUNAS_DO_FLUXO) } : MINIATURA_VAZIA;
    }
    case "abertas": {
      const faixas = FAIXAS_DA_MINIATURA.map((f) => {
        const lida = m.faixas.find((x) => x.faixa === f);
        return { faixa: f, aReceber: c(lida?.aReceber ?? null), aPagar: c(lida?.aPagar ?? null) };
      });
      return faixas.some((f) => f.aReceber > 0 || f.aPagar > 0) ? { tipo: "faixas", faixas } : MINIATURA_VAZIA;
    }
    case "comparativo": {
      const pontos = m.pontos.map((p) => ({ inicio: p.inicio, entradas: c(p.entradas), saidas: c(p.saidas) }));
      return pontos.length && pontos.some((p) => p.entradas > 0 || p.saidas > 0) ? { tipo: "meses", janela: m.janela, pontos } : MINIATURA_VAZIA;
    }
  }
}

// ---------------------------------------------------------------- geometria dos gráficos

const SOMA = (partes: readonly { valor: number }[]) => partes.reduce((s, p) => s + p.valor, 0);

export const totalDasPartes = SOMA;

/** As partes dos dois lados das barras: a largura de cada lado (0–1, o maior lado ocupa tudo) e o `peso` de cada parte no lado. */
export function larguraDosLados(entradas: readonly ParteDaMiniatura[] | null, saidas: readonly ParteDaMiniatura[] | null): { entradas: number; saidas: number } {
  const e = entradas ? SOMA(entradas) : 0;
  const s = saidas ? SOMA(saidas) : 0;
  const maior = Math.max(e, s);
  return maior > 0 ? { entradas: e / maior, saidas: s / maior } : { entradas: 0, saidas: 0 };
}

/** "379 mil", "1,2 mi", "0": o valor curto sobre as colunas das faixas. */
export function valorCompacto(centavos: number): string {
  const reais = Math.abs(centavos) / 100;
  if (reais < 1) return "0";
  if (reais < 1000) return String(Math.round(reais));
  if (reais < 1_000_000) return `${Math.round(reais / 1000)} mil`;
  return `${(reais / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")} mi`;
}

/** A parte do anel de cada modalidade, em inteiros que somam 100 (maior resto): é o que a legenda mostra. */
export function percentuaisDoAnel(partes: readonly { valor: number }[]): number[] {
  const total = SOMA(partes);
  if (total <= 0) return partes.map(() => 0);
  const brutos = partes.map((p) => (p.valor / total) * 100);
  const base = brutos.map(Math.floor);
  let falta = 100 - base.reduce((s, n) => s + n, 0);
  const ordem = brutos.map((b, i) => ({ i, resto: b - Math.floor(b) })).sort((a, b) => b.resto - a.resto);
  for (const { i } of ordem) {
    if (falta <= 0) break;
    base[i]! += 1;
    falta -= 1;
  }
  return base;
}

/** As alturas (px) das colunas semanais: a mesma escala nas duas pontas, a maior coluna ocupa `alturaMaxima`; valor > 0 nunca some (mínimo de 3 px). */
export function alturasDasSemanas(semanas: readonly { entradas: number; saidas: number }[], alturaMaxima: number): { entradas: number; saidas: number }[] {
  const maior = Math.max(0, ...semanas.flatMap((s) => [s.entradas, s.saidas]));
  const altura = (v: number) => (v <= 0 || maior <= 0 ? 0 : Math.max(3, Math.round((v / maior) * alturaMaxima)));
  return semanas.map((s) => ({ entradas: altura(s.entradas), saidas: altura(s.saidas) }));
}

/** O preenchimento (0–1) de cada coluna das faixas: a maior ocupa 96% da coluna, como no Figma; as outras, na proporção. */
export function preenchimentoDasFaixas(faixas: readonly FaixaDaMiniatura[]): number[] {
  const totais = faixas.map((f) => f.aReceber + f.aPagar);
  const maior = Math.max(0, ...totais);
  return totais.map((t) => (maior > 0 ? (t / maior) * 0.96 : 0));
}

export type PontoDaLinha = { x: number; entradas: number; saidas: number };

/**
 * Os pontos da linha do comparativo no quadro de 314×104 do Figma: x de 4 a 310; y de 84 (zero) a 12 (o maior valor das duas séries).
 * Devolve também o rótulo (mês curto) de cada ponto; a tela só escreve um sim, outro não.
 */
export function pontosDaLinha(meses: readonly { entradas: number; saidas: number }[]): PontoDaLinha[] {
  const maior = Math.max(1, ...meses.flatMap((m) => [m.entradas, m.saidas]));
  const y = (v: number) => 84 - (Math.max(0, v) / maior) * 72;
  const passo = meses.length > 1 ? 306 / (meses.length - 1) : 0;
  return meses.map((m, i) => ({ x: meses.length > 1 ? 4 + i * passo : 157, entradas: y(m.entradas), saidas: y(m.saidas) }));
}

/** O caminho suave do Figma: entre dois pontos, a curva sai e chega na horizontal (controles no meio do passo). */
export function caminhoSuave(pontos: readonly { x: number; y: number }[]): string {
  const n = (v: number) => Number(v.toFixed(2));
  const [primeiro, ...resto] = pontos;
  if (!primeiro) return "";
  let d = `M${n(primeiro.x)} ${n(primeiro.y)}`;
  let anterior = primeiro;
  for (const p of resto) {
    const meio = (anterior.x + p.x) / 2;
    d += `C${n(meio)} ${n(anterior.y)} ${n(meio)} ${n(p.y)} ${n(p.x)} ${n(p.y)}`;
    anterior = p;
  }
  return d;
}

/** O arco de um segmento do anel (meia-rosca): de `de` a `ate` graus (180 = esquerda, 0 = direita, passando por cima), no raio `r` ao redor de (cx, cy). */
export function arcoDoAnel(cx: number, cy: number, r: number, de: number, ate: number): string {
  const rad = (g: number) => (g * Math.PI) / 180;
  const ponto = (g: number) => `${Number((cx + r * Math.cos(rad(g))).toFixed(2))} ${Number((cy - r * Math.sin(rad(g))).toFixed(2))}`;
  return `M${ponto(de)}A${r} ${r} 0 0 1 ${ponto(ate)}`;
}

/** Os segmentos do anel (ângulos em graus, 180 → 0), com uma folga de `folga` graus entre eles. */
export function segmentosDoAnel(valores: readonly number[], folga: number): { de: number; ate: number }[] {
  const total = valores.reduce((s, v) => s + v, 0);
  if (total <= 0) return [];
  const util = 180 - folga * Math.max(0, valores.length - 1);
  let corrente = 180;
  return valores.map((v) => {
    const largura = (v / total) * util;
    const seg = { de: corrente, ate: corrente - largura };
    corrente -= largura + folga;
    return seg;
  });
}

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

/** O rótulo do eixo da linha: o mês curto ("jan") na janela mensal; o dia e o mês ("7/12") nas janelas de dia e de semana. */
export function rotuloDoPonto(inicio: string, janela: JanelaDoRelatorio | null): string {
  const mes = Number(inicio.slice(5, 7));
  return janela === "mes" || janela === null ? MESES_CURTOS[mes - 1]! : `${Number(inicio.slice(8, 10))}/${mes}`;
}

/** Quais pontos levam rótulo no eixo (no máximo uns seis, espaçados igual; o primeiro sempre): 12 meses escrevem jan, mar, mai… como no Figma. */
export function indicesDosRotulos(quantos: number): number[] {
  const passo = Math.max(1, Math.ceil(quantos / 6));
  return Array.from({ length: quantos }, (_, i) => i).filter((i) => i % passo === 0);
}
