import type { CompanyKey } from "@plugga/shared";

import type { CidadeDaProposta, ClienteParaProposta, ProjetoParaProposta } from "./propostas.ts";
import {
  consumoDosMeses,
  cotacaoMaisBarata,
  dimensionar,
  inversorSugerido,
  kitSugerido,
  potenciaDaInstalacao,
  validarKit,
  PREMISSAS_PADRAO,
  type CondicaoDePagamento,
  type CotacaoDeFornecedor,
  type EntradasDaProposta,
  type ResultadoDaProposta,
  type Premissas,
} from "./propostas-solar.ts";

/**
 * O que a pessoa digita na Nova proposta (protótipo, PLU-315), antes de virar as
 * entradas das contas. O que ela não mexeu fica nulo e vale a sugestão (módulos,
 * inversor, cotação mais barata, mão de obra), que muda junto com o consumo e as
 * premissas; mexeu uma vez, vale o que ela pôs.
 */
export type RascunhoDaProposta = {
  empresa: CompanyKey;
  clienteId: string;
  projetoId: string;
  cidadeId: string;
  distribuidora: string;
  tipoDeTelhado: string;
  modoDeConsumo: "media" | "meses";
  consumoMedioKwh: number;
  consumoMeses: number[];
  /** R$ por kWh. */
  tarifa: number;
  premissas: Premissas;
  modulos: number | null;
  inversorKw: number | null;
  ajustes: { inversores?: number; estruturas?: number; protecoes?: number };
  cotacaoId: string | null;
  /** Centavos; nulo é a sugestão (R$ 600 por kWp). */
  maoDeObra: number | null;
  margemBp: number;
  condicao: CondicaoDePagamento;
  validadeDias: number;
};

/** A mão de obra sugerida: R$ 600 por kWp instalado, em centavos. */
export const MAO_DE_OBRA_POR_KWP = 60_000;
export const MARGEM_PADRAO_BP = 2500;
export const VALIDADE_PADRAO_DIAS = 15;

const doze = (valor: number) => Array.from({ length: 12 }, () => valor);

export function trocarTipoDeCondicao(tipo: CondicaoDePagamento["tipo"]): CondicaoDePagamento {
  if (tipo === "avista") return { tipo, descontoBp: 300 };
  if (tipo === "parcelado") return { tipo, entradaBp: 3000, parcelas: 6 };
  return { tipo, entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 };
}

export function rascunhoInicial(empresa: CompanyKey): RascunhoDaProposta {
  return {
    empresa, clienteId: "", projetoId: "", cidadeId: "", distribuidora: "", tipoDeTelhado: "",
    modoDeConsumo: "media", consumoMedioKwh: 0, consumoMeses: doze(0), tarifa: 0,
    premissas: { ...PREMISSAS_PADRAO }, modulos: null, inversorKw: null, ajustes: {}, cotacaoId: null, maoDeObra: null,
    margemBp: MARGEM_PADRAO_BP, condicao: trocarTipoDeCondicao("parcelado"), validadeDias: VALIDADE_PADRAO_DIAS,
  };
}

/** A irradiação média da cidade em kWh/m²/dia, com duas casas. */
export const mediaDaIrradiacao = (cidade: Pick<CidadeDaProposta, "irradiacaoMensal">) => Math.round(consumoDosMeses(cidade.irradiacaoMensal).media * 100) / 100;

export function aoEscolherCidade(r: RascunhoDaProposta, cidade: CidadeDaProposta): RascunhoDaProposta {
  return { ...r, cidadeId: cidade.id, distribuidora: cidade.distribuidora, tarifa: cidade.tarifa, premissas: { ...r.premissas, irradiacao: mediaDaIrradiacao(cidade) } };
}

/** O projeto traz a cidade (com tarifa e irradiação), o telhado e o consumo médio dele. */
export function aoEscolherProjeto(r: RascunhoDaProposta, cliente: ClienteParaProposta, projeto: ProjetoParaProposta, cidades: readonly CidadeDaProposta[]): RascunhoDaProposta {
  const cidade = cidades.find((c) => c.id === projeto.cidadeId);
  const comCidade = cidade ? aoEscolherCidade(r, cidade) : r;
  return { ...comCidade, clienteId: cliente.id, projetoId: projeto.id, tipoDeTelhado: projeto.tipoDeTelhado, consumoMedioKwh: projeto.consumoMedioKwh, consumoMeses: doze(projeto.consumoMedioKwh), modulos: null, inversorKw: null, ajustes: {} };
}

export const consumoDoRascunho = (r: RascunhoDaProposta): number[] => (r.modoDeConsumo === "meses" ? r.consumoMeses : doze(r.consumoMedioKwh));

/** Trocar de modo leva os números junto: da média para os 12 meses, todos iguais; dos 12 meses para a média, a deles. */
export function trocarModoDeConsumo(r: RascunhoDaProposta, modo: RascunhoDaProposta["modoDeConsumo"]): RascunhoDaProposta {
  if (modo === r.modoDeConsumo) return r;
  return modo === "meses"
    ? { ...r, modoDeConsumo: modo, consumoMeses: doze(r.consumoMedioKwh) }
    : { ...r, modoDeConsumo: modo, consumoMedioKwh: Math.round(consumoDosMeses(r.consumoMeses).media) };
}

/** O sistema que as contas sugerem para o consumo e as premissas do rascunho. */
export function sugestaoDoRascunho(r: RascunhoDaProposta) {
  return dimensionar({ consumoMedioKwh: consumoDosMeses(consumoDoRascunho(r)).media, irradiacao: r.premissas.irradiacao, rendimento: r.premissas.rendimento, potenciaDoModuloWp: r.premissas.potenciaDoModuloWp });
}

export function entradasDoRascunho(r: RascunhoDaProposta, { cidades, cotacoes }: { cidades: readonly CidadeDaProposta[]; cotacoes: readonly CotacaoDeFornecedor[] }): EntradasDaProposta {
  const sugerido = sugestaoDoRascunho(r);
  const modulos = r.modulos ?? sugerido.modulos;
  const potenciaDoSistema = potenciaDaInstalacao(modulos, r.premissas.potenciaDoModuloWp);
  // Sem inversor escolhido, ele acompanha a potência dos módulos (e não só a do consumo); com o porte escolhido,
  // a quantidade mínima que aceita a potência. A quantidade editada (ajustes) vale por cima.
  const inversor = r.inversorKw === null ? inversorSugerido(potenciaDoSistema) : { kw: r.inversorKw, quantidade: inversorSugerido(potenciaDoSistema, [r.inversorKw]).quantidade };
  const base = kitSugerido({ modulos, inversorKw: inversor.kw, inversores: inversor.quantidade });
  const kit = { ...base, ...r.ajustes };
  const maisBarata = cotacaoMaisBarata(kit, cotacoes) ?? "";
  const escolhida = r.cotacaoId && cotacoes.some((c) => c.id === r.cotacaoId) ? r.cotacaoId : maisBarata;
  const potenciaKwp = potenciaDaInstalacao(kit.modulos, r.premissas.potenciaDoModuloWp);
  return {
    consumoMensalKwh: consumoDoRascunho(r),
    tarifa: r.tarifa,
    premissas: r.premissas,
    irradiacaoMensalDaCidade: cidades.find((c) => c.id === r.cidadeId)?.irradiacaoMensal ?? doze(r.premissas.irradiacao),
    kit,
    cotacoes,
    cotacaoVencedoraId: escolhida,
    maoDeObra: r.maoDeObra ?? Math.round(potenciaKwp * MAO_DE_OBRA_POR_KWP),
    margemBp: r.margemBp,
    condicao: r.condicao,
  };
}

/** O caminho de volta, para a Nova versão partir da vigente: tudo explícito, nada de sugestão. */
export function rascunhoDasEntradas(e: EntradasDaProposta, dados: Pick<RascunhoDaProposta, "empresa" | "clienteId" | "projetoId" | "cidadeId" | "distribuidora" | "tipoDeTelhado" | "validadeDias">): RascunhoDaProposta {
  const media = Math.round(consumoDosMeses(e.consumoMensalKwh).media);
  return {
    empresa: dados.empresa, clienteId: dados.clienteId, projetoId: dados.projetoId, cidadeId: dados.cidadeId, distribuidora: dados.distribuidora, tipoDeTelhado: dados.tipoDeTelhado,
    modoDeConsumo: "meses", consumoMedioKwh: media, consumoMeses: [...e.consumoMensalKwh], tarifa: e.tarifa, premissas: { ...e.premissas },
    modulos: e.kit.modulos, inversorKw: e.kit.inversorKw, ajustes: { inversores: e.kit.inversores, estruturas: e.kit.estruturas, protecoes: e.kit.protecoes },
    cotacaoId: e.cotacaoVencedoraId, maoDeObra: e.maoDeObra, margemBp: e.margemBp, condicao: e.condicao, validadeDias: dados.validadeDias,
  };
}

/** Onde a Nova proposta para e em qual campo cai o foco, quando ainda falta algo para chegar à etapa `ate` (6 é salvar). */
export type Pendencia = { etapa: number; campo: string };

/**
 * A primeira pendência no caminho até a etapa `ate` (índice da etapa que se quer abrir; 6 salva): cliente e projeto,
 * consumo, tarifa e cidade, módulos e porte do inversor, quantidade e capacidade dos inversores, cotação vencedora.
 * O kit só trava ao sair da etapa Kit (índice 3) para a frente, para dar tempo de corrigir lá.
 */
export function pendenciaDoRascunho(r: RascunhoDaProposta, entradas: EntradasDaProposta, resultado: Pick<ResultadoDaProposta, "consumoMedioKwh" | "potenciaKwp">, ate: number): Pendencia | null {
  if (ate > 0 && !r.clienteId) return { etapa: 0, campo: "clienteId" };
  if (ate > 0 && !r.projetoId) return { etapa: 0, campo: "projetoId" };
  if (ate > 1 && !(resultado.consumoMedioKwh > 0)) return { etapa: 1, campo: "consumo" };
  if (ate > 1 && !(r.tarifa > 0)) return { etapa: 1, campo: "tarifa" };
  if (ate > 1 && !r.cidadeId) return { etapa: 1, campo: "cidadeId" };
  const erro = validarKit(entradas.kit, resultado.potenciaKwp);
  if (erro && ate > 2 && (erro.campo === "modulos" || erro.campo === "inversorKw")) return { etapa: 2, campo: erro.campo };
  if (erro && ate > 3) return { etapa: 3, campo: erro.campo };
  if (ate > 5 && !entradas.cotacaoVencedoraId) return { etapa: 3, campo: "cotacao" };
  return null;
}
