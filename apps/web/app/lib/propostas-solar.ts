/**
 * Contas da proposta de energia solar (protótipo da tela de Propostas, PLU-315): dimensionamento, geração, kit e
 * cotação, preço, condições de pagamento e o resultado. Lib pura: sem React, sem API, sem relógio. Dinheiro em
 * centavos inteiros; energia em kWh e potência em kWp. As premissas estão em propostas-premissas.ts e a projeção de
 * 25 anos, a TIR, o VPL e o payback, em propostas-retorno.ts.
 *
 * - potência sugerida (kWp) = consumo médio mensal das contas ÷ (irradiação média × 30 × (1 − perdas));
 * - a geração do mês = kWp × irradiação do mês × dias × (1 − perdas);
 * - o preço (propostas-preco.ts) soma ao custo os itens configuráveis; os percentuais do preço pesam sobre o valor final.
 */
import { consumoDasContas, type ContaDeEnergia, type TipoDeInstalacao } from "./propostas-contas.ts";
import { PREMISSAS_PADRAO, type Premissas } from "./propostas-premissas.ts";
import { calcularPreco, type ItemDePreco, type PrecoDaProposta } from "./propostas-preco.ts";
import { analisarTir, impactoAmbiental, mesesDoPrimeiroAno, paybackEmMeses, projetarAnos, valorPresenteLiquido, type LinhaDoAno } from "./propostas-retorno.ts";

export { PREMISSAS_PADRAO, type Premissas, type PrecoDaProposta };

export const DIAS_DO_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
export const ROTULO_DO_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
/** Potências nominais de inversor (kW) que o catálogo costuma ter, da menor à maior. */
export const INVERSORES_KW = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50, 75] as const;
/** Quanto a potência dos módulos (kWp) pode passar da nominal do inversor (kW). */
export const RELACAO_MAXIMA_CC_CA = 1.3;
export const ANOS_DA_ECONOMIA = 25;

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

/** A área que os módulos ocupam, em m² (estimativa de 2,7 m² por módulo), com uma casa. */
export const areaDoSistemaM2 = (modulos: number) => Math.round(modulos * 2.7 * 10) / 10;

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

export type ErroDoKit = { campo: "modulos" | "potenciaDoModulo" | "inversorKw" | "inversores"; mensagem: string };

/** O kit pode ir à proposta? Ao menos um módulo, um inversor com potência, e a capacidade total aceita a potência do sistema (CC/CA de até 1,3). */
export function validarKit(kit: KitQuantidades, potenciaKwp: number): ErroDoKit | null {
  if (!(kit.modulos > 0)) return { campo: "modulos", mensagem: "Informe ao menos um módulo." };
  if (!(potenciaKwp > 0) || !Number.isFinite(potenciaKwp)) return { campo: "potenciaDoModulo", mensagem: "Informe a potência do módulo (Wp): sem ela o sistema não tem potência." };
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
  /** As contas de energia da proposta: delas saem o consumo, as tarifas e o Fio B. */
  contas: readonly ContaDeEnergia[];
  tipoDeInstalacao: TipoDeInstalacao;
  premissas: Premissas;
  /** A curva mensal da cidade (kWh/m²/dia); a média vem da premissa. */
  irradiacaoMensalDaCidade: readonly number[];
  kit: KitQuantidades;
  cotacoes: readonly CotacaoDeFornecedor[];
  cotacaoVencedoraId: string;
  maoDeObra: number;
  /** Os itens que compõem o preço sobre o custo (lucro, comissão, impostos, por kWp...). */
  itensDePreco: readonly ItemDePreco[];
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
  /** A projeção ano a ano (25 anos), com fatura sem e com solar, economia e fluxo de caixa. */
  anos: LinhaDoAno[];
  /** A economia de um ano cheio de operação e a média por mês. */
  economiaAnual: number;
  economiaMensal: number;
  /** Soma da economia dos 25 anos e o fluxo líquido acumulado (já descontados investimento, OPEX e troca do inversor). */
  economia25Anos: number;
  resultadoLiquido25Anos: number;
  paybackMeses: number | null;
  tir: number | null;
  /** O fluxo tem mais de uma TIR possível: não há um valor único a mostrar. */
  tirIndefinida: boolean;
  vpl: number;
  co2Kg: number;
  arvores: number;
  custoDeplantio: number;
};

export function calcularProposta(e: EntradasDaProposta): ResultadoDaProposta {
  const consumoMensal = consumoDasContas(e.contas);
  const { media: consumoMedioKwh, total: consumoAnualKwh } = consumoDosMeses(consumoMensal);
  const { premissas: p } = e;
  const rendimento = 1 - p.perdas;
  const sugerido = dimensionar({ consumoMedioKwh, irradiacao: p.irradiacao, rendimento, potenciaDoModuloWp: p.potenciaDoModuloWp });
  const potenciaKwp = potenciaDaInstalacao(e.kit.modulos, p.potenciaDoModuloWp);
  const geracao = geracaoMensalKwh(potenciaKwp, perfilDeIrradiacao(e.irradiacaoMensalDaCidade, p.irradiacao), rendimento);
  const vencedora = e.cotacoes.find((c) => c.id === e.cotacaoVencedoraId);
  const linhas = vencedora ? linhasDoKit(e.kit, vencedora) : [];
  const custoDoKit = soma(linhas.map((l) => l.total));
  const preco = calcularPreco({ custoDoKit, maoDeObra: e.maoDeObra, potenciaKwp, itens: e.itensDePreco });
  const geracaoAnual = soma(geracao);
  const anos = projetarAnos({ contas: e.contas, geracaoMensalKwh: geracao, premissas: p, investimento: preco.valor });
  const fluxos = [-preco.valor, ...anos.map((a) => a.fluxo)];
  const tir = analisarTir(fluxos);
  const fracaoDoPrimeiroAno = mesesDoPrimeiroAno(p) / 12;
  const economiaAnual = anos[0] ? Math.round(anos[0].economia / fracaoDoPrimeiroAno) : 0;
  const ambiental = impactoAmbiental(soma(anos.map((a) => a.producaoKwh)), p);
  return {
    consumoMedioKwh,
    consumoAnualKwh,
    sugerido,
    potenciaKwp,
    geracaoMensalKwh: geracao,
    geracaoAnualKwh: Math.round(geracaoAnual),
    cobertura: consumoAnualKwh > 0 ? Math.min(1, geracaoAnual / consumoAnualKwh) : 0,
    linhasDoKit: linhas,
    custoDoKit,
    preco,
    plano: planoDePagamento(preco.valor, e.condicao),
    anos,
    economiaAnual,
    economiaMensal: Math.round(economiaAnual / 12),
    economia25Anos: anos[anos.length - 1]?.economiaAcumulada ?? 0,
    resultadoLiquido25Anos: (anos[anos.length - 1]?.fluxoAcumulado ?? 0),
    paybackMeses: paybackEmMeses({ investimento: preco.valor, fluxos: anos.map((a) => a.fluxo), mesesDoPrimeiroAno: mesesDoPrimeiroAno(p) }),
    tir: tir.valor,
    tirIndefinida: tir.indefinida,
    vpl: Math.round(valorPresenteLiquido(fluxos, p.tma)),
    ...ambiental,
  };
}
