import type { CompanyKey } from "@plugga/shared";

import type { CidadeDaProposta, LeadParaProposta } from "./propostas.ts";
import {
  consumoDasContas,
  contaNova,
  validarContas,
  type ContaDeEnergia,
  type TipoDeInstalacao,
} from "./propostas-contas.ts";
import { ITENS_DE_PRECO_PADRAO, itensComMargemTotal, validarItensDePreco, type ItemDePreco } from "./propostas-preco.ts";
import { SIMULTANEIDADE_PADRAO } from "./propostas-premissas.ts";
import {
  consumoDosMeses,
  cotacaoMaisBarata,
  dimensionar,
  inversorSugerido,
  kitSugerido,
  potenciaDaInstalacao,
  PREMISSAS_PADRAO,
  validarKit,
  type CondicaoDePagamento,
  type CotacaoDeFornecedor,
  type EntradasDaProposta,
  type Premissas,
  type ResultadoDaProposta,
} from "./propostas-solar.ts";

/**
 * Um material que não é do kit que as contas sugerem (Figma 07D): do estoque (com saldo), de um distribuidor ou de um item sem cadastro.
 * Sem preço, entra "a cotar" e segue para a etapa Cotação; com preço, o custo (quantidade × unitário) soma ao preço da proposta.
 */
export type MaterialAvulso = {
  id: string;
  descricao: string;
  /** O código do estoque ou o nome do distribuidor, para a segunda linha da tabela. */
  detalhe: string;
  origem: "estoque" | "distribuidor" | "acotar";
  /** O saldo (estoque) ou o nome do distribuidor, que aparece no selo de origem. */
  selo: string;
  unidade: string;
  quantidade: number;
  /** Centavos por unidade; nulo é "a cotar". */
  unitario: number | null;
};

/** Uma cotação de fornecedor para os itens a cotar (Figma 07E · Cotação): registrada com o valor, ou pedida e ainda sem resposta. */
export type CotacaoAvulsa = { id: string; fornecedor: string; estado: "registrada" | "aguardando"; /** Centavos. */ total: number | null; prazoDias: number | null; em: string };

export const custoDosMateriais = (materiais: readonly MaterialAvulso[]) => materiais.reduce((s, m) => s + (m.unitario === null ? 0 : Math.round(m.quantidade * m.unitario)), 0);
export const itensACotar = (materiais: readonly MaterialAvulso[]) => materiais.filter((m) => m.unitario === null);

/**
 * O que a pessoa digita na Nova proposta (protótipo, PLU-315), antes de virar as
 * entradas das contas. A proposta parte de um lead (ou cliente) do CRM, que traz o
 * projeto, a cidade, o tipo de instalação e as contas de energia. O que ela não
 * mexeu fica nulo e vale a sugestão (módulos, inversor, cotação mais barata, mão de
 * obra), que muda junto com as contas e as premissas; mexeu uma vez, vale o que ela pôs.
 */
export type RascunhoDaProposta = {
  empresa: CompanyKey;
  leadId: string;
  /** Quem cuida da proposta (o responsável do card). */
  responsavel: string;
  cidadeId: string;
  tipoDeInstalacao: TipoDeInstalacao;
  tipoDeTelhado: string;
  contas: ContaDeEnergia[];
  premissas: Premissas;
  modulos: number | null;
  inversorKw: number | null;
  ajustes: { inversores?: number; estruturas?: number; protecoes?: number };
  cotacaoId: string | null;
  /** Centavos; nulo é a sugestão (R$ 600 por kWp). */
  maoDeObra: number | null;
  itensDePreco: ItemDePreco[];
  /** Outros custos da venda (Figma 07J), em centavos: entram no preço como um item de valor fixo. */
  outrosCustos: number;
  /** Materiais além do kit sugerido, e as cotações dos que ficaram sem preço (e qual delas vale). */
  materiais: MaterialAvulso[];
  cotacoesAvulsas: CotacaoAvulsa[];
  cotacaoAvulsaId: string | null;
  condicao: CondicaoDePagamento;
  validadeDias: number;
};

/** A mão de obra sugerida: R$ 600 por kWp instalado, em centavos. */
export const MAO_DE_OBRA_POR_KWP = 60_000;
export const VALIDADE_PADRAO_DIAS = 15;
/** Quem assina o que a pessoa cria no protótipo, enquanto não há usuário logado nas Propostas. */
export const RESPONSAVEL_PADRAO = "Você";

export const ID_OUTROS_CUSTOS = "outros-custos";
export const ID_MATERIAIS_AVULSOS = "materiais-avulsos";

/** O que os materiais avulsos custam: os com preço mais a cotação escolhida para os que ficaram a cotar. */
export function custoDosAvulsos(r: Pick<RascunhoDaProposta, "materiais" | "cotacoesAvulsas" | "cotacaoAvulsaId">): number {
  const escolhida = r.cotacoesAvulsas.find((c) => c.id === r.cotacaoAvulsaId && c.estado === "registrada");
  return custoDosMateriais(r.materiais) + (itensACotar(r.materiais).length ? escolhida?.total ?? 0 : 0);
}

/** A margem sobre a venda (Figma 07J) é a soma dos itens em percentual do preço, em pontos-base (2500 = 25%). */
export const margemDosItens = (itens: readonly ItemDePreco[]) => itens.filter((i) => i.tipo === "percentual-do-preco").reduce((s, i) => s + i.valor, 0);

/** Pôr uma margem total refaz só os itens em percentual do preço (comissão de até 5%, o resto de lucro); os outros itens ficam. */
export function comMargem(itens: readonly ItemDePreco[], margemBp: number): ItemDePreco[] {
  return [...itensComMargemTotal(Math.max(0, Math.round(margemBp))), ...itens.filter((i) => i.tipo !== "percentual-do-preco")];
}

const doze = (valor: number) => Array.from({ length: 12 }, () => valor);

export function trocarTipoDeCondicao(tipo: CondicaoDePagamento["tipo"]): CondicaoDePagamento {
  if (tipo === "avista") return { tipo, descontoBp: 300 };
  if (tipo === "parcelado") return { tipo, entradaBp: 3000, parcelas: 6 };
  return { tipo, entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 };
}

export function rascunhoInicial(empresa: CompanyKey): RascunhoDaProposta {
  return {
    empresa, leadId: "", responsavel: RESPONSAVEL_PADRAO, cidadeId: "", tipoDeInstalacao: "residencial", tipoDeTelhado: "", contas: [],
    premissas: { ...PREMISSAS_PADRAO }, modulos: null, inversorKw: null, ajustes: {}, cotacaoId: null, maoDeObra: null,
    itensDePreco: ITENS_DE_PRECO_PADRAO.map((i) => ({ ...i })), outrosCustos: 0, materiais: [], cotacoesAvulsas: [], cotacaoAvulsaId: null, condicao: trocarTipoDeCondicao("parcelado"), validadeDias: VALIDADE_PADRAO_DIAS,
  };
}

/** A irradiação média da cidade em kWh/m²/dia, com duas casas. */
export const mediaDaIrradiacao = (cidade: Pick<CidadeDaProposta, "irradiacaoMensal">) => Math.round(consumoDosMeses(cidade.irradiacaoMensal).media * 100) / 100;

/** Trocar a cidade refaz só a irradiação; as contas do lead (tarifa, Fio B, consumo) ficam como estão. */
export function aoEscolherCidade(r: RascunhoDaProposta, cidade: CidadeDaProposta): RascunhoDaProposta {
  return { ...r, cidadeId: cidade.id, premissas: { ...r.premissas, irradiacao: mediaDaIrradiacao(cidade) } };
}

/** Trocar o tipo de instalação refaz a simultaneidade padrão dele (que continua editável nas premissas). */
export function trocarTipoDeInstalacao(r: RascunhoDaProposta, tipo: TipoDeInstalacao): RascunhoDaProposta {
  return { ...r, tipoDeInstalacao: tipo, premissas: { ...r.premissas, simultaneidade: SIMULTANEIDADE_PADRAO[tipo] } };
}

/** O lead traz a empresa, a cidade (com a irradiação), o tipo de instalação, o telhado e as contas de energia dele. */
export function aoEscolherLead(r: RascunhoDaProposta, lead: LeadParaProposta, cidades: readonly CidadeDaProposta[]): RascunhoDaProposta {
  const cidade = cidades.find((c) => c.id === lead.cidadeId);
  const comCidade = cidade ? aoEscolherCidade(r, cidade) : { ...r, cidadeId: "" };
  return {
    ...trocarTipoDeInstalacao(comCidade, lead.tipoDeInstalacao), empresa: lead.empresa, leadId: lead.id, tipoDeTelhado: lead.tipoDeTelhado,
    contas: lead.contas.map((c) => ({ ...c, consumoMeses: [...c.consumoMeses] })), modulos: null, inversorKw: null, ajustes: {},
  };
}

/** Uma conta nova, já com a distribuidora, a tarifa e o Fio B da cidade; o crédito é redistribuído por quem chama. */
export function contaDaCidade(id: string, nome: string, cidade: CidadeDaProposta | undefined): ContaDeEnergia {
  return contaNova({ id, nome, distribuidora: cidade?.distribuidora ?? "", tarifa: cidade?.tarifa ?? 0, fioB: cidade?.fioB ?? 0 });
}

/** O sistema que as contas sugerem para o consumo das contas e as premissas do rascunho. */
export function sugestaoDoRascunho(r: RascunhoDaProposta) {
  return dimensionar({ consumoMedioKwh: consumoDosMeses(consumoDasContas(r.contas)).media, irradiacao: r.premissas.irradiacao, rendimento: 1 - r.premissas.perdas, potenciaDoModuloWp: r.premissas.potenciaDoModuloWp });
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
    contas: r.contas,
    tipoDeInstalacao: r.tipoDeInstalacao,
    premissas: r.premissas,
    irradiacaoMensalDaCidade: cidades.find((c) => c.id === r.cidadeId)?.irradiacaoMensal ?? doze(r.premissas.irradiacao),
    kit,
    cotacoes,
    cotacaoVencedoraId: escolhida,
    maoDeObra: r.maoDeObra ?? Math.round(potenciaKwp * MAO_DE_OBRA_POR_KWP),
    itensDePreco: [
      ...r.itensDePreco,
      ...(r.outrosCustos > 0 ? [{ id: ID_OUTROS_CUSTOS, nome: "Outros custos", tipo: "fixo" as const, valor: r.outrosCustos, comissao: false, lucro: false }] : []),
      ...(custoDosAvulsos(r) > 0 ? [{ id: ID_MATERIAIS_AVULSOS, nome: "Materiais avulsos", tipo: "fixo" as const, valor: custoDosAvulsos(r), comissao: false, lucro: false }] : []),
    ],
    condicao: r.condicao,
  };
}

/** O caminho de volta, para a Nova versão partir da vigente: tudo explícito, nada de sugestão. */
export function rascunhoDasEntradas(e: EntradasDaProposta, dados: Pick<RascunhoDaProposta, "empresa" | "leadId" | "cidadeId" | "tipoDeTelhado" | "validadeDias"> & Partial<Pick<RascunhoDaProposta, "responsavel">>): RascunhoDaProposta {
  return {
    empresa: dados.empresa, leadId: dados.leadId, responsavel: dados.responsavel ?? RESPONSAVEL_PADRAO, cidadeId: dados.cidadeId, tipoDeInstalacao: e.tipoDeInstalacao, tipoDeTelhado: dados.tipoDeTelhado,
    contas: e.contas.map((c) => ({ ...c, consumoMeses: [...c.consumoMeses] })), premissas: { ...e.premissas },
    modulos: e.kit.modulos, inversorKw: e.kit.inversorKw, ajustes: { inversores: e.kit.inversores, estruturas: e.kit.estruturas, protecoes: e.kit.protecoes },
    cotacaoId: e.cotacaoVencedoraId, maoDeObra: e.maoDeObra, itensDePreco: e.itensDePreco.filter((i) => i.id !== ID_OUTROS_CUSTOS && i.id !== ID_MATERIAIS_AVULSOS).map((i) => ({ ...i })),
    // Numa nova versão, os materiais avulsos da anterior viram parte dos outros custos (a lista deles não volta).
    outrosCustos: e.itensDePreco.filter((i) => i.id === ID_OUTROS_CUSTOS || i.id === ID_MATERIAIS_AVULSOS).reduce((s, i) => s + i.valor, 0),
    materiais: [], cotacoesAvulsas: [], cotacaoAvulsaId: null, condicao: e.condicao, validadeDias: dados.validadeDias,
  };
}

/** Onde a Nova proposta para e em qual campo cai o foco, quando ainda falta algo para chegar à etapa `ate` (6 é salvar). */
export type Pendencia = { etapa: number; campo: string };

/**
 * A primeira pendência no caminho até a etapa `ate` (índice da etapa que se quer abrir; 6 salva): o lead, as contas
 * de energia (consumo, tarifa, crédito fechando em 100%) e a cidade, módulos e porte do inversor, quantidade e
 * capacidade dos inversores, cotação vencedora. O kit só trava ao sair da etapa Kit (índice 3) para a frente.
 */
export function pendenciaDoRascunho(r: RascunhoDaProposta, entradas: EntradasDaProposta, resultado: Pick<ResultadoDaProposta, "potenciaKwp" | "preco">, ate: number): Pendencia | null {
  if (ate > 0 && !r.leadId) return { etapa: 0, campo: "leadId" };
  const erroDasContas = ate > 1 ? validarContas(r.contas) : null;
  if (erroDasContas) return { etapa: 1, campo: erroDasContas.campo };
  if (ate > 1 && !r.cidadeId) return { etapa: 1, campo: "cidadeId" };
  const erroDoPreco = ate > 4 ? validarItensDePreco(r.itensDePreco) ?? (resultado.preco.erro ? { mensagem: resultado.preco.erro } : null) : null;
  if (erroDoPreco) return { etapa: 4, campo: "itens" };
  if (ate > 2 && !(r.premissas.potenciaDoModuloWp > 0 && Number.isFinite(r.premissas.potenciaDoModuloWp))) return { etapa: 2, campo: "potenciaDoModulo" };
  const erro = validarKit(entradas.kit, resultado.potenciaKwp);
  if (erro && ate > 2 && (erro.campo === "modulos" || erro.campo === "potenciaDoModulo" || erro.campo === "inversorKw")) return { etapa: 2, campo: erro.campo };
  if (erro && ate > 3) return { etapa: 3, campo: erro.campo };
  if (ate > 5 && !entradas.cotacaoVencedoraId) return { etapa: 3, campo: "cotacao" };
  return null;
}
