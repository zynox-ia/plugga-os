import { consumoDaConta, tarifaMediaDasContas, type ContaDeEnergia } from "./propostas-contas.ts";
import { percentualDoFioB, type Premissas } from "./propostas-premissas.ts";

/**
 * A projeção de 25 anos e os indicadores de retorno da proposta (protótipo, PLU-315), no modelo da plataforma
 * que a equipe usa hoje, mês a mês. Lib pura; dinheiro em centavos inteiros nas linhas, energia em kWh.
 *
 * Por mês e por conta (cada conta recebe a geração pelo seu % do crédito):
 * - a parte da geração consumida na hora (simultaneidade) abate o consumo sem Fio B e sem ICMS;
 * - o resto é injetado e vira crédito; o consumo acima do mínimo (custo de disponibilidade) é compensado com o crédito
 *   mais antigo primeiro, e o crédito vale por 60 meses (Lei 14.300, art. 13); a energia compensada paga o Fio B na %
 *   do ano (60%, 75%, 90% e, de 2029 em diante, a hipótese das premissas) e, se ligado, o ICMS;
 * - a geração perde a degradação (1% no primeiro ano, 0,4% ao ano depois) e a tarifa e o Fio B sobem a inflação da
 *   energia; o primeiro ano conta só os meses de operação, com a sazonalidade de cada mês.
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

/** O prazo de validade do crédito de energia, em meses. */
export const VALIDADE_DO_CREDITO_MESES = 60;

export type LoteDeCredito = { mes: number; kwh: number };
const soma = (v: readonly number[]) => v.reduce((s, x) => s + x, 0);

/** Usa até `necessidade` kWh dos lotes, do mais antigo ao mais novo, descartando o que chegou aos 60 meses de idade. */
export function usarCreditos(lotes: readonly LoteDeCredito[], mesAtual: number, necessidade: number): { usado: number; lotes: LoteDeCredito[] } {
  let falta = necessidade;
  const restantes: LoteDeCredito[] = [];
  for (const lote of lotes) {
    // Aos 60 meses de idade o crédito já expirou (art. 13): só vale com até 59.
    if (mesAtual - lote.mes >= VALIDADE_DO_CREDITO_MESES) continue;
    const tira = Math.min(lote.kwh, Math.max(0, falta));
    falta -= tira;
    if (lote.kwh - tira > 1e-9) restantes.push({ mes: lote.mes, kwh: lote.kwh - tira });
  }
  return { usado: necessidade - Math.max(0, falta), lotes: restantes };
}

/** O ano e o mês de início (AAAA-MM); mês inválido vale janeiro. */
function inicioDaOperacao(valor: string): { ano: number; mes: number } {
  const [a, m] = valor.split("-").map(Number);
  return { ano: a && Number.isFinite(a) ? a : new Date().getFullYear(), mes: m && m >= 1 && m <= 12 ? m : 1 };
}

export function projetarAnos({ contas, geracaoMensalKwh, premissas: p, investimento, anos = 25 }: {
  contas: readonly ContaDeEnergia[];
  /** A geração de cada mês do ano (janeiro a dezembro), antes da degradação. */
  geracaoMensalKwh: readonly number[];
  premissas: Premissas;
  /** O valor da proposta, em centavos. */
  investimento: number;
  anos?: number;
}): LinhaDoAno[] {
  const { ano: anoInicial, mes } = inicioDaOperacao(p.inicioDaOperacao);
  const lotes: LoteDeCredito[][] = contas.map(() => []);
  const consumos = contas.map((c) => consumoDaConta(c));
  const linhas: LinhaDoAno[] = [];
  let economiaAcumulada = 0;
  let fluxoAcumulado = -investimento;
  let n = 0;
  for (let k = 0; k < anos; k += 1) {
    const ano = anoInicial + k;
    const inflacao = (1 + p.inflacaoDaEnergia) ** k;
    const degradacao = (1 - p.degradacaoPrimeiroAno) * (1 - p.degradacaoAnual) ** k;
    const pctDoFioB = percentualDoFioB(ano, p.fioBDe2029);
    const fracao = k === 0 ? (12 - (mes - 1)) / 12 : 1;
    let producao = 0;
    let economia = 0;
    let semSolar = 0;
    for (let j = k === 0 ? mes - 1 : 0; j < 12; j += 1) {
      const geracaoTotal = (geracaoMensalKwh[j] ?? 0) * degradacao;
      producao += geracaoTotal;
      contas.forEach((c, i) => {
        const consumo = consumos[i]![j] ?? 0;
        const gerada = (geracaoTotal * c.creditoPct) / 100;
        const compensavel = Math.max(0, consumo - c.consumoMinimoKwh);
        const naHora = Math.min(gerada * p.simultaneidade, compensavel);
        const injetada = gerada - naHora;
        const usados = usarCreditos([...lotes[i]!, { mes: n, kwh: injetada }], n, compensavel - naHora);
        lotes[i] = usados.lotes;
        const tarifa = c.tarifa * inflacao;
        const valorDoKwhCompensado = tarifa * (p.icmsNaCompensada ? 1 - p.icmsPct : 1);
        economia += naHora * tarifa + usados.usado * valorDoKwhCompensado - usados.usado * c.fioB * inflacao * pctDoFioB;
        semSolar += consumo * tarifa + (c.outrasCobrancas / 100) * inflacao;
      });
      n += 1;
    }
    const economiaCentavos = Math.round(economia * 100);
    const faturaSemSolar = Math.round(semSolar * 100);
    const opex = Math.round(investimento * p.opexAnual * inflacao * fracao);
    const troca = p.trocaDoInversorAnos > 0 && p.trocaDoInversorPct > 0 && (k + 1) % p.trocaDoInversorAnos === 0 ? Math.round(investimento * p.trocaDoInversorPct) : 0;
    const fluxo = economiaCentavos - opex - troca;
    economiaAcumulada += economiaCentavos;
    fluxoAcumulado += fluxo;
    linhas.push({
      ano, tarifa: Math.round(tarifaMediaDasContas(contas) * inflacao * 1e6) / 1e6, producaoKwh: Math.round(producao), faturaSemSolar, faturaComSolar: faturaSemSolar - economiaCentavos,
      economia: economiaCentavos, economiaAcumulada, opex, trocaDeInversor: troca, fluxo, fluxoAcumulado, creditoAcumuladoKwh: Math.round(soma(lotes.map((l) => soma(l.map((x) => x.kwh))))),
    });
  }
  return linhas;
}

/** O valor presente líquido do fluxo (índice 0 = hoje, 1 = fim do primeiro ano...) pela taxa mínima de atratividade. */
export const valorPresenteLiquido = (fluxos: readonly number[], tma: number) => fluxos.reduce((s, f, t) => s + f / (1 + tma) ** t, 0);

/**
 * A TIR do fluxo (índice 0 = hoje). Limite conhecido: a varredura só enxerga trocas de sinal entre amostras vizinhas, então
 * raízes tangentes (VPL que toca o zero sem cruzar) e raízes mais próximas que o passo da malha (1,5 a 1,3 ponto percentual
 * até 100%) podem passar despercebidas; para fluxos de usina solar, com um investimento e depois entradas positivas, há uma raiz só.
 * Varre as taxas de −90% a 1.000% em faixas e conta onde o VPL troca de sinal: uma
 * troca, e a bisecção acha a raiz; nenhuma, não há TIR; mais de uma, a TIR é indefinida (o fluxo é "não convencional").
 */
export function analisarTir(fluxos: readonly number[]): { valor: number | null; indefinida: boolean } {
  if (fluxos.length < 2 || !fluxos.some((f) => f < 0) || !fluxos.some((f) => f > 0)) return { valor: null, indefinida: false };
  const taxas = Array.from({ length: 1101 }, (_, i) => (i <= 400 ? -0.9 + (i * 1.9) / 400 : 1 + ((i - 400) * 9) / 700));
  const vpls = taxas.map((t) => valorPresenteLiquido(fluxos, t));
  const faixas: number[] = [];
  for (let i = 0; i < taxas.length - 1; i += 1) if (vpls[i]! === 0 || vpls[i]! * vpls[i + 1]! < 0) faixas.push(i);
  if (faixas.length === 0) return { valor: null, indefinida: false };
  if (faixas.length > 1) return { valor: null, indefinida: true };
  let baixo = taxas[faixas[0]!]!;
  let alto = taxas[faixas[0]! + 1]!;
  for (let i = 0; i < 200; i += 1) {
    const meio = (baixo + alto) / 2;
    if (valorPresenteLiquido(fluxos, baixo) * valorPresenteLiquido(fluxos, meio) <= 0) alto = meio; else baixo = meio;
  }
  return { valor: (baixo + alto) / 2, indefinida: false };
}

export const taxaInternaDeRetorno = (fluxos: readonly number[]): number | null => analisarTir(fluxos).valor;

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

/** CO₂ evitado pela geração, árvores equivalentes e o que custaria plantá-las (centavos). Árvore que absorve zero não conta. */
export function impactoAmbiental(geracaoTotalKwh: number, p: Pick<Premissas, "fatorDeEmissaoKgKwh" | "kgDeCO2PorArvore" | "custoDaArvore">): { co2Kg: number; arvores: number; custoDeplantio: number } {
  const co2Kg = Math.round(geracaoTotalKwh * p.fatorDeEmissaoKgKwh);
  const arvores = p.kgDeCO2PorArvore > 0 ? Math.round(co2Kg / p.kgDeCO2PorArvore) : 0;
  return { co2Kg, arvores, custoDeplantio: arvores * p.custoDaArvore };
}

/** Os meses que o primeiro ano tem de operação, pelo mês de início. */
export const mesesDoPrimeiroAno = (premissas: Pick<Premissas, "inicioDaOperacao">) => 12 - (inicioDaOperacao(premissas.inicioDaOperacao).mes - 1);
