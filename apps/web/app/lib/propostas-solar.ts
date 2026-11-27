/**
 * Contas da proposta de energia solar (protótipo da tela de Propostas, PLU-315):
 * dimensionamento, geração, kit e cotação, preço, condições de pagamento, economia
 * e payback. Lib pura: sem React, sem API, sem relógio. Dinheiro em centavos
 * inteiros; energia em kWh e potência em kWp, como números comuns.
 *
 * Premissas (todas editáveis na tela; os valores padrão são um ponto de partida
 * para o André validar):
 * - potência sugerida (kWp) = consumo médio mensal ÷ (irradiação média × 30 × rendimento);
 * - rendimento é o desempenho global do sistema (perdas de temperatura, cabos, inversor, sujeira);
 * - a taxa mínima da distribuidora (30, 50 ou 100 kWh) não se compensa: a economia vale só
 *   sobre o consumo que passa dela, e os créditos do ano se somam;
 * - a margem é sobre o preço de venda: valor = custo ÷ (1 − margem);
 * - na economia de 25 anos, o módulo perde `degradacaoAnual` por ano e a tarifa sobe `reajusteAnual`;
 * - o payback simples ignora os dois: investimento ÷ economia do primeiro ano.
 */

import type { ContaDeEnergia, TipoDeInstalacao } from "./propostas-contas.ts";

export const DIAS_DO_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
export const ROTULO_DO_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
/** Potências nominais de inversor (kW) que o catálogo costuma ter, da menor à maior. */
export const INVERSORES_KW = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50, 75] as const;
/** Quanto a potência dos módulos (kWp) pode passar da nominal do inversor (kW). */
export const RELACAO_MAXIMA_CC_CA = 1.3;
export const ANOS_DA_ECONOMIA = 25;

export type Premissas = {
  /** Irradiação média no plano dos módulos, em kWh/m²/dia. */
  irradiacao: number;
  /** Desempenho global do sistema, de 0 a 1 (0,80 = 80%). */
  rendimento: number;
  potenciaDoModuloWp: number;
  /** Perda de geração do módulo por ano, em fração (0,007 = 0,7%). */
  degradacaoAnual: number;
  /** Reajuste anual da tarifa, em fração. */
  reajusteAnual: number;
  /** Taxa mínima da distribuidora, em kWh por mês. */
  taxaMinimaKwh: number;
};

export const PREMISSAS_PADRAO: Premissas = { irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550, degradacaoAnual: 0.007, reajusteAnual: 0.05, taxaMinimaKwh: 50 };

const soma = (valores: readonly number[]) => valores.reduce((s, v) => s + v, 0);
const arredondar = (n: number, casas: number) => Math.round(n * 10 ** casas) / 10 ** casas;

// ---------------------------------------------------------------- números em pt-BR

/** "1.234,56" → 1234.56; "0,80" → 0.8; vazio, negativo ou texto → nulo. */
export function lerDecimal(texto: string): number | null {
  const t = texto.trim();
  let n: number | null = null;
  if (/^\d+(,\d+)?$/.test(t)) n = Number(t.replace(",", "."));
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) n = Number(t.replace(/\./g, "").replace(",", "."));
  else if (/^\d+\.\d{1,2}$/.test(t)) n = Number(t);
  // Uma sequência enorme de algarismos vira Infinity: não é um número que a conta aceite.
  return n !== null && Number.isFinite(n) ? n : null;
}

export function formatarDecimal(valor: number, casas = 2): string {
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(valor);
}

/** O dia (AAAA-MM-DD) daqui a `dias` dias, no calendário civil (sem fuso). */
export function somarDias(dia: string, dias: number): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- consumo e dimensionamento

export function consumoDosMeses(meses: readonly number[]): { media: number; total: number } {
  const total = soma(meses);
  return { media: meses.length ? total / meses.length : 0, total };
}

/** A potência (kW) que `quantidade` inversores de `kw` aceitam do sistema, pela relação CC/CA. */
export const potenciaMaximaDoInversor = (kw: number, quantidade: number) => kw * quantidade * RELACAO_MAXIMA_CC_CA;

/**
 * O inversor para a potência do sistema: o menor da lista que a aceita sozinho (relação CC/CA de até 1,3);
 * se nem o maior aceita, vários do maior, na quantidade mínima que a aceita. Nunca devolve um conjunto que
 * viole a relação. Sem sistema, nada.
 */
export function inversorSugerido(potenciaKwp: number, tamanhos: readonly number[] = INVERSORES_KW): { kw: number; quantidade: number } {
  if (!(potenciaKwp > 0) || !Number.isFinite(potenciaKwp)) return { kw: 0, quantidade: 0 };
  const unico = tamanhos.find((kw) => potenciaKwp <= potenciaMaximaDoInversor(kw, 1) + 1e-9);
  if (unico !== undefined) return { kw: unico, quantidade: 1 };
  const maior = tamanhos[tamanhos.length - 1] ?? 0;
  return maior > 0 ? { kw: maior, quantidade: Math.ceil(arredondar(potenciaKwp / potenciaMaximaDoInversor(maior, 1), 9)) } : { kw: 0, quantidade: 0 };
}

export type Dimensionamento = { potenciaSugeridaKwp: number; modulos: number; potenciaKwp: number; inversorKw: number; inversores: number };

const finitoPositivo = (n: number) => n > 0 && Number.isFinite(n);

/** Potência sugerida, número de módulos (para cima), potência instalada e inversores. Premissa inválida, infinita ou sem consumo: tudo zero. */
export function dimensionar({ consumoMedioKwh, irradiacao, rendimento, potenciaDoModuloWp }: { consumoMedioKwh: number; irradiacao: number; rendimento: number; potenciaDoModuloWp: number }): Dimensionamento {
  if (![consumoMedioKwh, irradiacao, rendimento, potenciaDoModuloWp].every(finitoPositivo)) return { potenciaSugeridaKwp: 0, modulos: 0, potenciaKwp: 0, inversorKw: 0, inversores: 0 };
  const potenciaSugeridaKwp = consumoMedioKwh / (irradiacao * 30 * rendimento);
  const modulos = Math.ceil(arredondar((potenciaSugeridaKwp * 1000) / potenciaDoModuloWp, 6));
  const potenciaKwp = potenciaDaInstalacao(modulos, potenciaDoModuloWp);
  const { kw, quantidade } = inversorSugerido(potenciaKwp);
  return { potenciaSugeridaKwp, modulos, potenciaKwp, inversorKw: kw, inversores: quantidade };
}

export const potenciaDaInstalacao = (modulos: number, potenciaDoModuloWp: number) => Math.round(modulos * potenciaDoModuloWp) / 1000;

// ---------------------------------------------------------------- geração

/** A curva mensal da cidade, reescalada para a média ser a irradiação da premissa. */
export function perfilDeIrradiacao(mensalDaCidade: readonly number[], media: number): number[] {
  const atual = consumoDosMeses(mensalDaCidade).media;
  if (!(atual > 0)) return Array.from({ length: 12 }, () => media);
  return mensalDaCidade.map((v) => (v * media) / atual);
}

/** kWh por mês: potência × irradiação do mês × dias do mês × rendimento. */
export function geracaoMensalKwh(potenciaKwp: number, irradiacaoMensal: readonly number[], rendimento: number): number[] {
  return DIAS_DO_MES.map((dias, i) => potenciaKwp * (irradiacaoMensal[i] ?? 0) * dias * rendimento);
}

// ---------------------------------------------------------------- economia e retorno

/**
 * Economia do ano em centavos: a energia compensada vezes a tarifa. Só o consumo
 * acima da taxa mínima se compensa, e a geração do ano inteiro cobre o do ano
 * inteiro (os créditos de um mês abatem os outros).
 */
export function economiaAnual({ geracaoKwh, consumoKwh, taxaMinimaKwh, tarifa }: { geracaoKwh: readonly number[]; consumoKwh: readonly number[]; taxaMinimaKwh: number; tarifa: number }): number {
  return Math.round(Math.min(soma(geracaoKwh), consumoCompensavelKwh(consumoKwh, taxaMinimaKwh)) * tarifa * 100);
}

/** Anos para o investimento se pagar com a economia do primeiro ano, com uma casa; nulo sem os dois valores. */
export function paybackEmAnos(investimento: number, economiaDoAno: number): number | null {
  if (!(investimento > 0 && economiaDoAno > 0)) return null;
  return Math.round((investimento / economiaDoAno) * 10) / 10;
}

/** O consumo que se pode compensar no ano: o de cada mês acima da taxa mínima. */
export const consumoCompensavelKwh = (consumoKwh: readonly number[], taxaMinimaKwh: number) => soma(consumoKwh.map((c) => Math.max(0, c - taxaMinimaKwh)));

/**
 * A economia de cada ano. A geração perde `degradacaoAnual` por ano, mas a economia só cai quando a geração
 * degradada fica abaixo do consumo compensável: enquanto ainda sobra geração, o que muda é só a tarifa, que sobe
 * `reajusteAnual` por ano.
 */
export function economiaAcumulada({ geracaoAnualKwh, consumoCompensavelKwh: compensavel, tarifa, anos = ANOS_DA_ECONOMIA, degradacaoAnual, reajusteAnual }: {
  geracaoAnualKwh: number; consumoCompensavelKwh: number; tarifa: number; anos?: number; degradacaoAnual: number; reajusteAnual: number;
}): { porAno: number[]; total: number } {
  const porAno = Array.from({ length: anos }, (_, k) => Math.round(Math.min(geracaoAnualKwh * (1 - degradacaoAnual) ** k, compensavel) * tarifa * (1 + reajusteAnual) ** k * 100));
  return { porAno, total: soma(porAno) };
}

// ---------------------------------------------------------------- kit e cotações

export type KitQuantidades = { modulos: number; inversorKw: number; inversores: number; estruturas: number; protecoes: number };
export type CategoriaDoKit = "modulos" | "inversor" | "estrutura" | "protecao" | "frete";
export type LinhaDoKit = { categoria: CategoriaDoKit; descricao: string; quantidade: number; unitario: number; total: number };

/** O preço de cada item numa cotação de fornecedor, em centavos. */
export type CotacaoDeFornecedor = {
  id: string;
  fornecedor: string;
  prazoDias: number;
  frete: number;
  /** Por módulo. */
  modulo: number;
  /** Por kW nominal do inversor. */
  inversorPorKw: number;
  /** Por módulo (perfis, grampos e fixadores). */
  estrutura: number;
  /** Por conjunto (string box, DPS, disjuntores, cabos e conectores). */
  protecao: number;
};

/** Os inversores sugeridos (um, se não se disser), uma estrutura por módulo e um conjunto de proteção: o kit que as contas sugerem. */
export function kitSugerido({ modulos, inversorKw, inversores }: { modulos: number; inversorKw: number; inversores?: number }): KitQuantidades {
  return { modulos, inversorKw, inversores: inversores ?? (inversorKw > 0 ? 1 : 0), estruturas: modulos, protecoes: modulos > 0 ? 1 : 0 };
}

export type ErroDoKit = { campo: "modulos" | "inversorKw" | "inversores"; mensagem: string };

/** O kit pode ir à proposta? Ao menos um módulo, um inversor com potência, e a capacidade total aceita a potência do sistema (CC/CA de até 1,3). */
export function validarKit(kit: KitQuantidades, potenciaKwp: number): ErroDoKit | null {
  if (!(kit.modulos > 0)) return { campo: "modulos", mensagem: "Informe ao menos um módulo." };
  if (!(kit.inversorKw > 0)) return { campo: "inversorKw", mensagem: "Escolha a potência do inversor." };
  if (!(kit.inversores >= 1)) return { campo: "inversores", mensagem: "Informe ao menos um inversor." };
  const capacidade = potenciaMaximaDoInversor(kit.inversorKw, kit.inversores);
  if (potenciaKwp > capacidade + 1e-9) {
    const minimo = inversorSugerido(potenciaKwp, [kit.inversorKw]).quantidade;
    return { campo: "inversores", mensagem: `${kit.inversores} × ${kit.inversorKw} kW aceitam até ${formatarDecimal(capacidade, 1)} kWp, e o sistema tem ${formatarDecimal(potenciaKwp, 2)} kWp. Use ao menos ${minimo} inversores desse porte ou um maior.` };
  }
  return null;
}

/** As linhas do kit pelos preços da cotação; quantidade zero fica de fora, e o frete só entra se há o que entregar. */
export function linhasDoKit(kit: KitQuantidades, cotacao: CotacaoDeFornecedor): LinhaDoKit[] {
  const linhas: LinhaDoKit[] = [
    { categoria: "modulos", descricao: "Módulos fotovoltaicos", quantidade: kit.modulos, unitario: cotacao.modulo, total: kit.modulos * cotacao.modulo },
    { categoria: "inversor", descricao: `Inversor de ${kit.inversorKw} kW`, quantidade: kit.inversores, unitario: Math.round(cotacao.inversorPorKw * kit.inversorKw), total: kit.inversores * Math.round(cotacao.inversorPorKw * kit.inversorKw) },
    { categoria: "estrutura", descricao: "Estrutura de fixação", quantidade: kit.estruturas, unitario: cotacao.estrutura, total: kit.estruturas * cotacao.estrutura },
    { categoria: "protecao", descricao: "Cabos e proteção", quantidade: kit.protecoes, unitario: cotacao.protecao, total: kit.protecoes * cotacao.protecao },
  ].filter((l) => l.quantidade > 0) as LinhaDoKit[];
  return linhas.length ? [...linhas, { categoria: "frete", descricao: "Frete", quantidade: 1, unitario: cotacao.frete, total: cotacao.frete }] : [];
}

export const totalDaCotacao = (kit: KitQuantidades, cotacao: CotacaoDeFornecedor) => soma(linhasDoKit(kit, cotacao).map((l) => l.total));

/** A cotação de menor total; no empate, a primeira. Nulo sem cotações. */
export function cotacaoMaisBarata(kit: KitQuantidades, cotacoes: readonly CotacaoDeFornecedor[]): string | null {
  let melhor: { id: string; total: number } | null = null;
  for (const c of cotacoes) {
    const total = totalDaCotacao(kit, c);
    if (!melhor || total < melhor.total) melhor = { id: c.id, total };
  }
  return melhor?.id ?? null;
}

// ---------------------------------------------------------------- preço e condições

export type PrecoDaProposta = { custoDoKit: number; maoDeObra: number; custo: number; margem: number; margemBp: number; valor: number };

/** Valor = (kit + mão de obra) ÷ (1 − margem). `margemBp` em pontos-base (2500 = 25%); de 100% para cima, a margem não existe. */
export function precoDaProposta({ custoDoKit, maoDeObra, margemBp }: { custoDoKit: number; maoDeObra: number; margemBp: number }): PrecoDaProposta {
  const custo = custoDoKit + maoDeObra;
  const valor = margemBp > 0 && margemBp < 10_000 ? Math.round((custo * 10_000) / (10_000 - margemBp)) : custo;
  return { custoDoKit, maoDeObra, custo, margem: valor - custo, margemBp, valor };
}

export type CondicaoDePagamento =
  | { tipo: "avista"; descontoBp: number }
  | { tipo: "parcelado"; entradaBp: number; parcelas: number }
  | { tipo: "financiamento"; entradaBp: number; parcelas: number; taxaMensalBp: number };

export type PlanoDePagamento = { tipo: CondicaoDePagamento["tipo"]; entrada: number; parcelas: number; valorDaParcela: number; totalAPagar: number };

export function planoDePagamento(valor: number, condicao: CondicaoDePagamento): PlanoDePagamento {
  const pontos = (bp: number) => Math.round((valor * bp) / 10_000);
  if (condicao.tipo === "avista") {
    const total = valor - pontos(condicao.descontoBp);
    return { tipo: "avista", entrada: total, parcelas: 0, valorDaParcela: 0, totalAPagar: total };
  }
  const n = Math.max(0, Math.floor(condicao.parcelas));
  if (n === 0) return { tipo: condicao.tipo, entrada: valor, parcelas: 0, valorDaParcela: 0, totalAPagar: valor };
  const entradaPrevista = pontos(condicao.entradaBp);
  const saldo = valor - entradaPrevista;
  if (condicao.tipo === "parcelado") {
    // Parcelas iguais, sem juros: os centavos que sobram da divisão ficam na entrada.
    const parcela = Math.floor(saldo / n);
    return { tipo: "parcelado", entrada: valor - parcela * n, parcelas: n, valorDaParcela: parcela, totalAPagar: valor };
  }
  const i = condicao.taxaMensalBp / 10_000;
  if (!(i > 0)) {
    // Sem juros é como o parcelado: parcelas iguais e os centavos que sobram da divisão ficam na entrada, para a soma fechar no valor.
    const parcela = Math.floor(saldo / n);
    return { tipo: "financiamento", entrada: valor - parcela * n, parcelas: n, valorDaParcela: parcela, totalAPagar: valor };
  }
  const parcela = Math.round((saldo * i) / (1 - (1 + i) ** -n));
  return { tipo: "financiamento", entrada: entradaPrevista, parcelas: n, valorDaParcela: parcela, totalAPagar: entradaPrevista + parcela * n };
}

// ---------------------------------------------------------------- a proposta inteira

export type EntradasDaProposta = {
  /** As contas de energia da proposta; `consumoMensalKwh` e `tarifa` abaixo vêm delas. */
  contas: readonly ContaDeEnergia[];
  tipoDeInstalacao: TipoDeInstalacao;
  consumoMensalKwh: readonly number[];
  /** R$ por kWh. */
  tarifa: number;
  premissas: Premissas;
  /** A curva mensal da cidade (kWh/m²/dia); a média vem da premissa. */
  irradiacaoMensalDaCidade: readonly number[];
  kit: KitQuantidades;
  cotacoes: readonly CotacaoDeFornecedor[];
  cotacaoVencedoraId: string;
  maoDeObra: number;
  margemBp: number;
  condicao: CondicaoDePagamento;
};

export type ResultadoDaProposta = {
  consumoMedioKwh: number;
  consumoAnualKwh: number;
  sugerido: Dimensionamento;
  potenciaKwp: number;
  geracaoMensalKwh: number[];
  geracaoAnualKwh: number;
  /** Geração anual sobre o consumo anual, de 0 a 1. */
  cobertura: number;
  linhasDoKit: LinhaDoKit[];
  custoDoKit: number;
  preco: PrecoDaProposta;
  plano: PlanoDePagamento;
  economiaAnual: number;
  economiaMensal: number;
  paybackAnos: number | null;
  economiaPorAno: number[];
  economia25Anos: number;
};

export function calcularProposta(e: EntradasDaProposta): ResultadoDaProposta {
  const { media: consumoMedioKwh, total: consumoAnualKwh } = consumoDosMeses(e.consumoMensalKwh);
  const { premissas: p } = e;
  const sugerido = dimensionar({ consumoMedioKwh, irradiacao: p.irradiacao, rendimento: p.rendimento, potenciaDoModuloWp: p.potenciaDoModuloWp });
  const potenciaKwp = potenciaDaInstalacao(e.kit.modulos, p.potenciaDoModuloWp);
  const geracao = geracaoMensalKwh(potenciaKwp, perfilDeIrradiacao(e.irradiacaoMensalDaCidade, p.irradiacao), p.rendimento);
  const vencedora = e.cotacoes.find((c) => c.id === e.cotacaoVencedoraId);
  const linhas = vencedora ? linhasDoKit(e.kit, vencedora) : [];
  const custoDoKit = soma(linhas.map((l) => l.total));
  const preco = precoDaProposta({ custoDoKit, maoDeObra: e.maoDeObra, margemBp: e.margemBp });
  const economia = economiaAnual({ geracaoKwh: geracao, consumoKwh: e.consumoMensalKwh, taxaMinimaKwh: p.taxaMinimaKwh, tarifa: e.tarifa });
  const acumulada = economiaAcumulada({ geracaoAnualKwh: soma(geracao), consumoCompensavelKwh: consumoCompensavelKwh(e.consumoMensalKwh, p.taxaMinimaKwh), tarifa: e.tarifa, degradacaoAnual: p.degradacaoAnual, reajusteAnual: p.reajusteAnual });
  const geracaoAnualKwh = Math.round(soma(geracao));
  return {
    consumoMedioKwh,
    consumoAnualKwh,
    sugerido,
    potenciaKwp,
    geracaoMensalKwh: geracao,
    geracaoAnualKwh,
    cobertura: consumoAnualKwh > 0 ? Math.min(1, soma(geracao) / consumoAnualKwh) : 0,
    linhasDoKit: linhas,
    custoDoKit,
    preco,
    plano: planoDePagamento(preco.valor, e.condicao),
    economiaAnual: economia,
    economiaMensal: Math.round(economia / 12),
    paybackAnos: paybackEmAnos(preco.valor, economia),
    economiaPorAno: acumulada.porAno,
    economia25Anos: acumulada.total,
  };
}
