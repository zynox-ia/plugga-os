import { Prisma } from "@prisma/client";
import {
  agruparOutros,
  centavosDoDecimal,
  decimalDosCentavos,
  fluxoDoResultado,
  LIMITE_DE_LANCAMENTOS_DO_COMPLETO,
  LIMITE_DE_PARTES_DA_LISTA_DO_COMPLETO,
  LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO,
  LIMITE_DOS_MAIORES_DO_COMPLETO,
  LIMITE_DOS_PENDENTES_DO_COMPLETO,
  LINHAS_DOS_LANCAMENTOS_POR_PAGINA,
  margemDoResultado,
  partesDoLado,
  unidadeDasPartes,
  type CompanyKey,
  type FormatoDaPagina,
  type ItemPendente,
  type LadoDoResultado,
  type LadoPendente,
  type LancamentoDoCompleto,
  type PaginaDoLado,
  type PaginaDoRelatorioCompleto,
  type PaginaDosLancamentos,
  type ParteAgrupada,
  type ParteDoFluxo,
  type RelatorioCompleto,
  type ResultadoDoRelatorio,
  type SerieDoRelatorio,
  type TipoDeLancamento,
} from "@plugga/shared";

import { codigoDoLancamento } from "./financeiro.rules";
import { empresasCurtas, nomeDoModelo, type LancamentoDoBanco } from "./relatorios-exportacao.rules";
import type { LinhaDoMotor } from "./relatorios.rules";

/**
 * O relatório completo para folhear e para o PDF (Entrega 7, 07O a 07Q): regras puras que montam as páginas, como dados, a
 * partir do resultado do motor, da série por semana, do que está vencido e dos lançamentos. Nada aqui vai ao banco, e nenhum
 * nome é fixo: grupos, categorias, clientes e fornecedores vêm do que o motor leu do cadastro.
 */

const ZERO = new Prisma.Decimal(0);

/** O que o montador recebe: tudo já lido. `lancamentos.linhas` é `null` quando o relatório passou do teto da exportação (só se sabe quantos são). */
export type EntradaDoCompleto = {
  pagina: FormatoDaPagina;
  nome: string;
  autor: string | null;
  geradoEm: Date;
  empresas: readonly CompanyKey[];
  resultado: ResultadoDoRelatorio;
  /** A série por semana (ou mês); só a das entradas vai para a página. */
  serie: SerieDoRelatorio | null;
  /** O que está vencido, por lado (decimais com 2 casas). */
  vencido: Readonly<Record<TipoDeLancamento, string>>;
  lancamentos: { linhas: readonly LancamentoDoBanco[] | null; total: number };
  /** O teto de lançamentos que a leitura aceitou (o do aviso); sem ele, o da exportação. */
  limiteDeLancamentos?: number;
};

/** A soma do vencido por lado, a partir das somas do banco com a situação "vencida". */
export function vencidoDasLinhas(linhas: readonly LinhaDoMotor[]): Record<TipoDeLancamento, string> {
  const soma = (lado: TipoDeLancamento) => linhas.filter((l) => l.lado === lado).reduce((total, l) => total.add(l.total), ZERO).toFixed(2);
  return { entrada: soma("entrada"), saida: soma("saida") };
}

export const SEM_VENCIDO: Readonly<Record<TipoDeLancamento, string>> = { entrada: "0.00", saida: "0.00" };

const doBanco = (l: LancamentoDoBanco, base: ResultadoDoRelatorio["base"]): LancamentoDoCompleto => ({
  codigo: codigoDoLancamento(l.tipo, l.numero),
  tipo: l.tipo,
  empresa: l.empresa,
  descricao: l.descricao,
  favorecido: l.favorecido,
  categoria: l.catNome,
  situacao: l.situacao,
  dia: l.dia,
  vencimento: base === "vencimento" ? l.dia : null,
  valor: l.valor.toFixed(2),
});

/** Do mais recente para o mais antigo: o dia na base, depois o número do lançamento. */
const maisRecentesPrimeiro = (a: LancamentoDoBanco, b: LancamentoDoBanco): number => b.dia.localeCompare(a.dia) || b.numero - a.numero || b.id.localeCompare(a.id);
const maioresPrimeiro = (a: LancamentoDoBanco, b: LancamentoDoBanco): number => b.valor.comparedTo(a.valor) || maisRecentesPrimeiro(a, b);

const paraFatias = (partes: readonly ParteAgrupada[]): ParteDoFluxo[] =>
  partes.map((p) => ({ chave: p.chave, nome: p.nome, total: p.total, quantidade: p.quantidade, percentual: p.percentual, especie: p.outros ? "outros" : "parte" }));

/** O que está em aberto num lado, dividido no que vence daqui para a frente e no que já venceu. */
export function emAbertoDoLado(lado: LadoDoResultado, vencido: string): { emAberto: string; aVencer: string; vencido: string } {
  const emAberto = centavosDoDecimal(lado.emAberto);
  const jaVencido = centavosDoDecimal(vencido) > emAberto ? emAberto : centavosDoDecimal(vencido);
  return { emAberto: decimalDosCentavos(emAberto), aVencer: decimalDosCentavos(emAberto - jaVencido), vencido: decimalDosCentavos(jaVencido) };
}

function paginaDoLado(entrada: EntradaDoCompleto, tipo: "entradas" | "saidas", lado: LadoDoResultado): Omit<PaginaDoLado, "tipo"> {
  const { resultado } = entrada;
  const doTipo: TipoDeLancamento = tipo === "entradas" ? "entrada" : "saida";
  const unidade = unidadeDasPartes(resultado);
  const partes = partesDoLado(lado, unidade);
  const { aVencer, vencido } = emAbertoDoLado(lado, entrada.vencido[doTipo]);
  const maiores = (entrada.lancamentos.linhas ?? []).filter((l) => l.tipo === doTipo).sort(maioresPrimeiro).slice(0, LIMITE_DOS_MAIORES_DO_COMPLETO);
  return {
    total: lado.total,
    quantidade: lado.quantidade,
    realizado: lado.realizado,
    ...(tipo === "entradas" ? { desconto: lado.desconto, impostoRetido: lado.impostoRetido } : {}),
    aVencer,
    vencido,
    agrupamento: resultado.agrupamento,
    quantidadeDePartes: partes.length,
    unidade,
    partes: paraFatias(agruparOutros(partes, LIMITE_DE_PARTES_DA_LISTA_DO_COMPLETO, lado.total)),
    anel: paraFatias(agruparOutros(partes, 4, lado.total)),
    serie: tipo === "entradas" && entrada.serie ? { janela: entrada.serie.janela, pontos: entrada.serie.pontos } : null,
    maiores: maiores.map((l) => doBanco(l, resultado.base)),
  };
}

function ladoPendente(entrada: EntradaDoCompleto, lado: LadoDoResultado, doTipo: TipoDeLancamento): LadoPendente {
  const { emAberto, aVencer, vencido } = emAbertoDoLado(lado, entrada.vencido[doTipo]);
  const itens = (entrada.lancamentos.linhas ?? [])
    .filter((l) => l.tipo === doTipo && l.situacao !== "realizada")
    .sort(maioresPrimeiro)
    .slice(0, LIMITE_DOS_PENDENTES_DO_COMPLETO)
    .map((l): ItemPendente => ({
      codigo: codigoDoLancamento(l.tipo, l.numero),
      descricao: l.descricao,
      favorecido: l.favorecido,
      situacao: l.situacao === "vencida" ? "vencida" : "aberta",
      vencimento: entrada.resultado.base === "vencimento" ? l.dia : null,
      valor: l.valor.toFixed(2),
    }));
  return { total: emAberto, aVencer, vencido, itens };
}

function paginasDosLancamentos(entrada: EntradaDoCompleto): PaginaDosLancamentos[] {
  const { linhas, total } = entrada.lancamentos;
  const porPagina = LINHAS_DOS_LANCAMENTOS_POR_PAGINA[entrada.pagina];
  if (linhas === null) {
    const aviso = `O relatório tem mais de ${(entrada.limiteDeLancamentos ?? LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO).toLocaleString("pt-BR")} lançamentos e eles não cabem aqui. Reduza o período ou use filtros para listá-los.`;
    return [{ tipo: "lancamentos", total, de: 0, ate: 0, omitidos: total, aviso, linhas: [] }];
  }
  const mostradas = [...linhas].sort(maisRecentesPrimeiro).slice(0, LIMITE_DE_LANCAMENTOS_DO_COMPLETO).map((l) => doBanco(l, entrada.resultado.base));
  const omitidos = Math.max(0, total - mostradas.length);
  const aviso = omitidos > 0 ? `Mostrando os ${mostradas.length} lançamentos mais recentes de ${total}. O CSV traz todos.` : null;
  const paginas: PaginaDosLancamentos[] = [];
  for (let inicio = 0; inicio < mostradas.length || paginas.length === 0; inicio += porPagina) {
    const fatia = mostradas.slice(inicio, inicio + porPagina);
    paginas.push({ tipo: "lancamentos", total, de: fatia.length ? inicio + 1 : 0, ate: inicio + fatia.length, omitidos, aviso: null, linhas: fatia });
  }
  const ultima = paginas[paginas.length - 1];
  if (ultima) ultima.aviso = aviso;
  return paginas;
}

/** O relatório completo, em páginas: capa, resumo, entradas, saídas, o que falta receber e pagar, e os lançamentos. */
export function montarRelatorioCompleto(entrada: EntradaDoCompleto): RelatorioCompleto {
  const { resultado } = entrada;
  const margem = margemDoResultado(resultado);
  const paginas: PaginaDoRelatorioCompleto[] = [];

  paginas.push({
    tipo: "capa",
    titulo: entrada.nome,
    subtitulo: nomeDoModelo(resultado.modelo),
    periodo: resultado.periodo,
    empresas: empresasCurtas(entrada.empresas),
    base: resultado.base,
    autor: entrada.autor,
    geradoEm: entrada.geradoEm.toISOString(),
    resultado: resultado.saldo,
    entradas: resultado.entradas?.total ?? null,
    saidas: resultado.saidas?.total ?? null,
    margem,
  });

  const umLado = resultado.entradas && !resultado.saidas ? resultado.entradas : !resultado.entradas && resultado.saidas ? resultado.saidas : null;
  paginas.push({
    tipo: "resumo",
    periodo: resultado.periodo,
    base: resultado.base,
    hoje: resultado.hoje,
    agrupamento: resultado.agrupamento,
    resultado: resultado.saldo,
    entradas: resultado.entradas?.total ?? null,
    saidas: resultado.saidas?.total ?? null,
    margem,
    fluxo: fluxoDoResultado(resultado),
    partes: umLado ? paraFatias(agruparOutros(partesDoLado(umLado, unidadeDasPartes(resultado)), LIMITE_DE_PARTES_DA_LISTA_DO_COMPLETO, umLado.total)) : [],
  });

  if (resultado.entradas) paginas.push({ ...paginaDoLado(entrada, "entradas", resultado.entradas), tipo: "entradas" });
  if (resultado.saidas) paginas.push({ ...paginaDoLado(entrada, "saidas", resultado.saidas), tipo: "saidas" });

  const aReceber = resultado.entradas ? ladoPendente(entrada, resultado.entradas, "entrada") : null;
  const aPagar = resultado.saidas ? ladoPendente(entrada, resultado.saidas, "saida") : null;
  const algoEmAberto = [aReceber, aPagar].some((lado) => lado !== null && centavosDoDecimal(lado.total) > 0n);
  if (algoEmAberto) {
    const e = resultado.entradas;
    const s = resultado.saidas;
    paginas.push({
      tipo: "pendencias",
      hoje: resultado.hoje,
      aReceber,
      aPagar,
      fechamento: e && s && resultado.saldo !== null
        ? {
            jaRealizado: decimalDosCentavos(centavosDoDecimal(e.realizado) - centavosDoDecimal(s.realizado)),
            aReceber: e.emAberto,
            aPagar: s.emAberto,
            previsto: resultado.saldo,
          }
        : null,
    });
  }

  paginas.push(...paginasDosLancamentos(entrada));
  return { pagina: entrada.pagina, nome: entrada.nome, hoje: resultado.hoje, geradoEm: entrada.geradoEm.toISOString(), paginas };
}
