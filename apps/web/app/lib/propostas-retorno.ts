import { consumoDaConta, tarifaMediaDasContas, type ContaDeEnergia } from "./propostas-contas.ts";
import { percentualDoFioB, type Premissas } from "./propostas-premissas.ts";

/**
 * A projeção de 25 anos e os indicadores de retorno da proposta (protótipo, PLU-315), no modelo da plataforma
 * que a equipe usa hoje. Lib pura; dinheiro em centavos inteiros nas linhas, energia em kWh.
 *
 * Por ano e por conta (cada conta recebe a geração pelo seu % do crédito):
 * - a parte da geração consumida na hora (simultaneidade) abate o consumo sem pagar Fio B;
 * - o resto é injetado e compensado, com o crédito acumulado dos anos anteriores, só até o consumo acima do mínimo
 *   (custo de disponibilidade); a energia compensada paga o Fio B na % da Lei 14.300 do ano; o que sobra vira crédito;
 * - a geração perde a degradação (1% no primeiro ano, 0,4% ao ano depois), a tarifa e o Fio B sobem a inflação da energia,
 *   e o primeiro ano conta só os meses de operação;
 * - economia = (energia na hora + compensada) × tarifa − compensada × Fio B (e o ICMS, se ligado, tira sua parte do kWh).
 * Do fluxo (economia − OPEX − troca do inversor) saem o payback em meses, a TIR e o VPL.
 */
export type LinhaDoAno = {
  ano: number;
  /** A tarifa média das contas no ano, em R$/kWh. */
  tarifa: number;
  producaoKwh: number;
  faturaSemSolar: number;
  faturaComSolar: number;
  economia: number;
  economiaAcumulada: number;
  opex: number;
  trocaDeInversor: number;
  fluxo: number;
  fluxoAcumulado: number;
  creditoAcumuladoKwh: number;
};

const soma = (v: readonly number[]) => v.reduce((s, x) => s + x, 0);

/** O ano e o mês de início (AAAA-MM); mês inválido vale janeiro. */
function inicioDaOperacao(valor: string): { ano: number; mes: number } {
  const [a, m] = valor.split("-").map(Number);
  return { ano: a && Number.isFinite(a) ? a : new Date().getFullYear(), mes: m && m >= 1 && m <= 12 ? m : 1 };
}

export function projetarAnos({ contas, geracaoAnualKwh, premissas: p, investimento, anos = 25 }: {
  contas: readonly ContaDeEnergia[];
  /** A geração de um ano cheio, antes da degradação. */
  geracaoAnualKwh: number;
  premissas: Premissas;
  /** O valor da proposta, em centavos. */
  investimento: number;
  anos?: number;
}): LinhaDoAno[] {
  const { ano: anoInicial, mes } = inicioDaOperacao(p.inicioDaOperacao);
  const fracaoDoPrimeiro = (12 - (mes - 1)) / 12;
  const creditos = contas.map(() => 0);
  const linhas: LinhaDoAno[] = [];
  let economiaAcumulada = 0;
  let fluxoAcumulado = -investimento;
  for (let k = 0; k < anos; k += 1) {
    const ano = anoInicial + k;
    const fracao = k === 0 ? fracaoDoPrimeiro : 1;
    const inflacao = (1 + p.inflacaoDaEnergia) ** k;
    const producao = geracaoAnualKwh * (1 - p.degradacaoPrimeiroAno) * (1 - p.degradacaoAnual) ** k * fracao;
    const pctDoFioB = percentualDoFioB(ano);
    let economia = 0;
    let semSolar = 0;
    contas.forEach((c, i) => {
      const consumoMensal = consumoDaConta(c);
      const gerada = (producao * c.creditoPct) / 100;
      const compensavel = soma(consumoMensal.map((m) => Math.max(0, m - c.consumoMinimoKwh))) * fracao;
      const naHora = Math.min(gerada * p.simultaneidade, compensavel);
      const disponivel = gerada - naHora + (creditos[i] ?? 0);
      const compensada = Math.min(disponivel, compensavel - naHora);
      creditos[i] = disponivel - compensada;
      const tarifa = c.tarifa * inflacao;
      const valorDoKwh = tarifa * (p.icmsNaCompensada ? 1 - p.icmsPct : 1);
      economia += (naHora + compensada) * valorDoKwh - compensada * c.fioB * inflacao * pctDoFioB;
      semSolar += soma(consumoMensal) * fracao * tarifa + (c.outrasCobrancas / 100) * 12 * fracao * inflacao;
    });
    const economiaCentavos = Math.round(economia * 100);
    const faturaSemSolar = Math.round(semSolar * 100);
    const opex = Math.round(investimento * p.opexAnual * inflacao * fracao);
    const troca = p.trocaDoInversorAnos > 0 && p.trocaDoInversorPct > 0 && (k + 1) % p.trocaDoInversorAnos === 0 ? Math.round(investimento * p.trocaDoInversorPct) : 0;
    const fluxo = economiaCentavos - opex - troca;
    economiaAcumulada += economiaCentavos;
    fluxoAcumulado += fluxo;
    linhas.push({
      ano, tarifa: Math.round(tarifaMediaDasContas(contas) * inflacao * 1e6) / 1e6, producaoKwh: Math.round(producao), faturaSemSolar, faturaComSolar: faturaSemSolar - economiaCentavos,
      economia: economiaCentavos, economiaAcumulada, opex, trocaDeInversor: troca, fluxo, fluxoAcumulado, creditoAcumuladoKwh: Math.round(soma(creditos)),
    });
  }
  return linhas;
}

/** O valor presente líquido do fluxo (índice 0 = hoje, 1 = fim do primeiro ano...) pela taxa mínima de atratividade. */
export const valorPresenteLiquido = (fluxos: readonly number[], tma: number) => fluxos.reduce((s, f, t) => s + f / (1 + tma) ** t, 0);

/** A TIR do fluxo (índice 0 = hoje), por bisecção; nula se o fluxo não troca de sinal. */
export function taxaInternaDeRetorno(fluxos: readonly number[]): number | null {
  if (fluxos.length < 2 || !fluxos.some((f) => f < 0) || !fluxos.some((f) => f > 0)) return null;
  let baixo = -0.99;
  let alto = 10;
  if (valorPresenteLiquido(fluxos, baixo) * valorPresenteLiquido(fluxos, alto) > 0) return null;
  for (let i = 0; i < 200; i += 1) {
    const meio = (baixo + alto) / 2;
    if (valorPresenteLiquido(fluxos, baixo) * valorPresenteLiquido(fluxos, meio) <= 0) alto = meio; else baixo = meio;
  }
  return (baixo + alto) / 2;
}

/**
 * Meses até o fluxo acumulado cobrir o investimento. O primeiro ano tem `mesesDoPrimeiroAno` meses (a usina pode
 * começar no meio do ano) e os outros, 12; o cruzamento dentro do ano é interpolado e arredondado para cima.
 */
export function paybackEmMeses({ investimento, fluxos, mesesDoPrimeiroAno }: { investimento: number; fluxos: readonly number[]; mesesDoPrimeiroAno: number }): number | null {
  if (!(investimento > 0)) return null;
  let acumulado = -investimento;
  let meses = 0;
  for (let i = 0; i < fluxos.length; i += 1) {
    const f = fluxos[i] ?? 0;
    const duracao = i === 0 ? mesesDoPrimeiroAno : 12;
    if (f > 0 && acumulado + f >= 0) return Math.ceil(meses + (duracao * -acumulado) / f);
    acumulado += f;
    meses += duracao;
  }
  return null;
}

/** CO₂ evitado pela geração, árvores equivalentes e o que custaria plantá-las (centavos). */
export function impactoAmbiental(geracaoTotalKwh: number, p: Pick<Premissas, "fatorDeEmissaoKgKwh" | "kgDeCO2PorArvore" | "custoDaArvore">): { co2Kg: number; arvores: number; custoDeplantio: number } {
  const co2Kg = Math.round(geracaoTotalKwh * p.fatorDeEmissaoKgKwh);
  const arvores = Math.round(co2Kg / p.kgDeCO2PorArvore);
  return { co2Kg, arvores, custoDeplantio: arvores * p.custoDaArvore };
}

/** Os meses que o primeiro ano tem de operação, pelo mês de início. */
export const mesesDoPrimeiroAno = (premissas: Pick<Premissas, "inicioDaOperacao">) => 12 - (inicioDaOperacao(premissas.inicioDaOperacao).mes - 1);
