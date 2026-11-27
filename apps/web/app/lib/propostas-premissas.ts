import type { TipoDeInstalacao } from "./propostas-contas.ts";

/**
 * As premissas do cálculo da proposta (protótipo, PLU-315), no modelo da plataforma que a equipe usa hoje, para os
 * números baterem. Todas aparecem no bloco "Premissas" e são editáveis; os valores abaixo são o ponto de partida.
 */
export type Premissas = {
  /** Irradiação média no plano dos módulos, em kWh/m²/dia. */
  irradiacao: number;
  /** Perdas do sistema (temperatura, cabos, inversor, sujeira), em fração: 0,22 = 22%. O rendimento é 1 − perdas. */
  perdas: number;
  potenciaDoModuloWp: number;
  /** Parte do consumo que acontece na hora da geração e não paga Fio B, em fração. Vem do tipo de instalação. */
  simultaneidade: number;
  /** Perda de geração no primeiro ano e, depois, a cada ano, em fração. */
  degradacaoPrimeiroAno: number;
  degradacaoAnual: number;
  /** Reajuste anual da tarifa (e do Fio B), a "inflação da energia", em fração. */
  inflacaoDaEnergia: number;
  /** Mês em que a usina começa a operar (AAAA-MM): o primeiro ano conta só os meses que tem. */
  inicioDaOperacao: string;
  /** Custo anual de operação e manutenção, em fração do valor da proposta, corrigido pela inflação. */
  opexAnual: number;
  /** Troca do inversor: fração do valor da proposta, a cada tantos anos. */
  trocaDoInversorPct: number;
  trocaDoInversorAnos: number;
  /** Se o ICMS incide sobre a energia compensada (o kWh economizado vale tarifa × (1 − ICMS)). Desligado = isenta. */
  icmsNaCompensada: boolean;
  icmsPct: number;
  /** Taxa mínima de atratividade, para o VPL. */
  tma: number;
  /**
   * Fio B (% do valor cheio) a partir de 2029. É uma HIPÓTESE: a Lei 14.300 remete essa regra à ANEEL, que ainda não a
   * definiu. De 2026 a 2028 valem os 60%, 75% e 90% da lei.
   */
  fioBDe2029: number;
  /** Impacto ambiental: kg de CO₂ por kWh da rede, kg que uma árvore absorve em sua vida e custo de plantá-la (centavos). */
  fatorDeEmissaoKgKwh: number;
  kgDeCO2PorArvore: number;
  custoDaArvore: number;
};

/** A simultaneidade padrão por tipo de instalação (a rural é praticamente nula). */
export const SIMULTANEIDADE_PADRAO: Record<TipoDeInstalacao, number> = { residencial: 0.3, comercial: 0.4, industrial: 0.2, rural: 0.0005 };

export const PREMISSAS_PADRAO: Premissas = {
  irradiacao: 5,
  perdas: 0.22,
  potenciaDoModuloWp: 620,
  simultaneidade: SIMULTANEIDADE_PADRAO.residencial,
  degradacaoPrimeiroAno: 0.01,
  degradacaoAnual: 0.004,
  inflacaoDaEnergia: 0.06,
  inicioDaOperacao: "2027-01",
  opexAnual: 0.005,
  trocaDoInversorPct: 0.15,
  trocaDoInversorAnos: 10,
  icmsNaCompensada: false,
  icmsPct: 0.18,
  tma: 0.06,
  fioBDe2029: 0.9,
  fatorDeEmissaoKgKwh: 0.0385,
  kgDeCO2PorArvore: 150,
  custoDaArvore: 2_000,
};

/**
 * O Fio B que se paga sobre a energia compensada pela Lei 14.300: 60% em 2026, 75% em 2027 e 90% em 2028. De 2029 em
 * diante a lei remete à regra que a ANEEL vai definir: vale a hipótese `deDoisMilEVinteENove` (90% por padrão).
 */
export const percentualDoFioB = (ano: number, deDoisMilEVinteENove = 0.9) => (ano <= 2026 ? 0.6 : ano === 2027 ? 0.75 : ano === 2028 ? 0.9 : deDoisMilEVinteENove);

/** O aviso de que o resultado é uma simulação com a hipótese do Fio B a partir de 2029. */
export const avisoDoFioB = (fioBDe2029: number) => `Simulação: a partir de 2029 o Fio B será definido pela regra que a ANEEL ainda vai editar (Lei 14.300). Esta proposta supõe ${Math.round(fioBDe2029 * 1000) / 10}% do valor cheio, como em 2028; o resultado muda se a regra for outra.`;
