import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contaNova, type ContaDeEnergia } from "../app/lib/propostas-contas.ts";
import { PREMISSAS_PADRAO, SIMULTANEIDADE_PADRAO, percentualDoFioB, type Premissas } from "../app/lib/propostas-premissas.ts";
import {
  analisarTir,
  impactoAmbiental,
  usarCreditos,
  paybackEmMeses,
  projetarAnos,
  taxaInternaDeRetorno,
  valorPresenteLiquido,
} from "../app/lib/propostas-retorno.ts";

/** Premissas que cortam tudo o que não é o assunto do teste: sem degradação, sem inflação, sem OPEX, sem troca, sem simultaneidade. */
const seca = (parcial: Partial<Premissas> = {}): Premissas => ({
  ...PREMISSAS_PADRAO, simultaneidade: 0, degradacaoPrimeiroAno: 0, degradacaoAnual: 0, inflacaoDaEnergia: 0, opexAnual: 0, trocaDoInversorPct: 0, inicioDaOperacao: "2026-01", ...parcial,
});
const conta = (parcial: Partial<ContaDeEnergia> = {}): ContaDeEnergia => ({ ...contaNova({ id: "c1", nome: "UC", distribuidora: "X", tarifa: 1, fioB: 0.3 }), consumoMedioKwh: 1000, consumoMinimoKwh: 50, ...parcial });
const plano = (anual: number) => Array.from({ length: 12 }, () => anual / 12);
const projetar = (premissas: Premissas, contas: ContaDeEnergia[] = [conta()], geracaoAnualKwh = 18_000, anos = 1) =>
  projetarAnos({ contas, geracaoMensalKwh: plano(geracaoAnualKwh), premissas, investimento: 2_000_000, anos });

describe("o Fio B escalonado pela Lei 14.300", () => {
  it("60% em 2026, 75% em 2027 e 90% de 2028 em diante", () => {
    assert.deepEqual([2025, 2026, 2027, 2028, 2040].map((a) => percentualDoFioB(a)), [0.6, 0.6, 0.75, 0.9, 0.9]);
  });
  it("de 2029 em diante a lei remete à ANEEL: o percentual é uma hipótese editável (90% por padrão); 2026 a 2028 seguem a lei", () => {
    assert.equal(PREMISSAS_PADRAO.fioBDe2029, 0.9);
    assert.deepEqual([2027, 2028, 2029, 2035].map((a) => percentualDoFioB(a, 0.7)), [0.75, 0.9, 0.7, 0.7]);
    const anos = projetar(seca({ fioBDe2029: 0.5, inicioDaOperacao: "2028-01" }), [conta()], 18_000, 3);
    assert.equal(anos[0]!.economia, 1_140_000 - Math.round(11_400 * 0.3 * 0.9 * 100));
    assert.equal(anos[1]!.economia, 1_140_000 - Math.round(11_400 * 0.3 * 0.5 * 100));
  });
  it("a simultaneidade padrão por tipo de instalação", () => {
    assert.deepEqual(SIMULTANEIDADE_PADRAO, { residencial: 0.3, comercial: 0.4, industrial: 0.2, rural: 0.0005 });
  });
});

describe("a projeção ano a ano", () => {
  it("sem simultaneidade: compensa o consumo acima do mínimo, paga o Fio B (60% em 2026) sobre o compensado e guarda o resto em crédito", () => {
    const [ano] = projetar(seca());
    // compensável = 12 × (1000 − 50) = 11.400 kWh; Fio B = 11.400 × 0,30 × 60% = 2.052
    assert.equal(ano!.ano, 2026);
    assert.equal(ano!.economia, 934_800);
    assert.equal(ano!.faturaSemSolar, 1_200_000);
    assert.equal(ano!.faturaComSolar, 1_200_000 - 934_800);
    assert.equal(ano!.producaoKwh, 18_000);
    assert.equal(ano!.creditoAcumuladoKwh, 6_600);
  });
  it("com simultaneidade, a parte consumida na hora não paga Fio B", () => {
    const [ano] = projetar(seca({ simultaneidade: 0.4 }));
    // 7.200 kWh na hora + 4.200 compensados (Fio B = 4.200 × 0,30 × 60% = 756); sobram 6.600 em crédito
    assert.equal(ano!.economia, 1_064_400);
    assert.equal(ano!.creditoAcumuladoKwh, 6_600);
  });
  it("o Fio B sobe com a lei: 75% em 2027 e 90% em 2028, e a tarifa e o Fio B acompanham a inflação da energia", () => {
    const anos = projetar(seca(), [conta()], 18_000, 3);
    assert.deepEqual(anos.map((a) => a.ano), [2026, 2027, 2028]);
    // os créditos acumulados cobrem o mesmo consumo todo ano; só o Fio B muda
    assert.deepEqual(anos.map((a) => a.economia), [934_800, 1_140_000 - 256_500, 1_140_000 - 307_800]);
    const inflada = projetar(seca({ inflacaoDaEnergia: 0.1 }), [conta()], 18_000, 2);
    assert.equal(inflada[1]!.tarifa, 1.1);
    assert.equal(inflada[1]!.economia, Math.round(11_400 * 1.1 * 100 - 11_400 * 0.3 * 1.1 * 0.75 * 100));
  });
  it("a degradação (1% no primeiro ano, 0,4% ao ano depois) só reduz a economia quando falta geração", () => {
    // a partir de 2028 o Fio B já está nos 90%: sem folga a menos, a economia não muda com a degradação
    const folga = projetar(seca({ inicioDaOperacao: "2028-01", degradacaoPrimeiroAno: 0.01, degradacaoAnual: 0.004 }), [conta()], 18_000, 3);
    assert.equal(folga[1]!.economia, folga[0]!.economia);
    assert.equal(folga[2]!.economia, folga[0]!.economia);
    const justa = projetar(seca({ degradacaoPrimeiroAno: 0.01, degradacaoAnual: 0.004 }), [conta()], 11_400, 3);
    assert.ok(justa[0]!.economia < 934_800 && justa[1]!.economia < justa[0]!.economia);
    assert.equal(justa[0]!.producaoKwh, Math.round(11_400 * 0.99));
    assert.equal(justa[1]!.producaoKwh, Math.round(11_400 * 0.99 * 0.996));
  });
  it("o primeiro ano é proporcional ao mês de início da operação", () => {
    const [julho, resto] = projetar(seca({ inicioDaOperacao: "2026-07" }), [conta()], 18_000, 2);
    assert.equal(julho!.producaoKwh, 9_000);
    assert.equal(julho!.faturaSemSolar, 600_000);
    assert.equal(julho!.economia, 467_400);
    assert.equal(resto!.ano, 2027);
    assert.equal(resto!.producaoKwh, 18_000);
  });
  it("o ICMS sobre a energia compensada, quando ligado, reduz o valor do kWh economizado", () => {
    const [sem] = projetar(seca());
    const [com] = projetar(seca({ icmsNaCompensada: true, icmsPct: 0.18 }));
    assert.ok(com!.economia < sem!.economia);
    assert.equal(com!.economia, Math.round(11_400 * 1 * 0.82 * 100 - 11_400 * 0.3 * 0.6 * 100));
  });
  it("o ICMS incide só na energia compensada, não na consumida na hora (simultânea)", () => {
    // simultaneidade 40%: 600 kWh/mês na hora (sem ICMS) + 350 compensados (com ICMS de 18% e Fio B de 60%)
    const [ano] = projetar(seca({ simultaneidade: 0.4, icmsNaCompensada: true, icmsPct: 0.18 }));
    assert.equal(ano!.economia, Math.round((600 * 12 + 350 * 12 * 0.82 - 350 * 12 * 0.3 * 0.6) * 100));
  });
  it("a sazonalidade do primeiro ano parcial vem do perfil mensal, não da média rateada", () => {
    const perfil = [0, 0, 0, 0, 0, 0, 3000, 3000, 3000, 3000, 3000, 3000];
    const [parcial] = projetarAnos({ contas: [conta()], geracaoMensalKwh: perfil, premissas: seca({ inicioDaOperacao: "2026-07" }), investimento: 2_000_000, anos: 1 });
    assert.equal(parcial!.producaoKwh, 18_000);
    const [rateada] = projetarAnos({ contas: [conta()], geracaoMensalKwh: plano(18_000), premissas: seca({ inicioDaOperacao: "2026-07" }), investimento: 2_000_000, anos: 1 });
    assert.equal(rateada!.producaoKwh, 9_000);
  });
  it("o crédito gerado vale por 60 meses: o acumulado nunca passa dos 60 últimos meses de sobra", () => {
    const anos = projetarAnos({ contas: [conta()], geracaoMensalKwh: plano(18_000), premissas: seca(), investimento: 2_000_000, anos: 25 });
    assert.ok(anos[24]!.creditoAcumuladoKwh <= 60 * 1_500, String(anos[24]!.creditoAcumuladoKwh));
    assert.ok(anos[24]!.creditoAcumuladoKwh < 550 * 12 * 25, "sem expirar, o crédito passaria de 165.000 kWh");
  });
  it("várias contas dividem a geração pelo % do crédito, cada uma com a tarifa e o Fio B dela", () => {
    const duas = [conta({ id: "a", creditoPct: 50 }), conta({ id: "b", creditoPct: 50, tarifa: 2, fioB: 0.2 })];
    const [ano] = projetar(seca(), duas, 22_800);
    // cada conta recebe 11.400 kWh, que cobrem exatamente o compensável dela
    assert.equal(ano!.economia, Math.round(11_400 * 100 - 11_400 * 0.3 * 0.6 * 100) + Math.round(11_400 * 2 * 100 - 11_400 * 0.2 * 0.6 * 100));
    assert.equal(ano!.creditoAcumuladoKwh, 0);
  });
  it("o crédito acumulado de um ano cobre o consumo que a geração do ano seguinte não alcança", () => {
    const [um, dois] = projetar(seca({ degradacaoPrimeiroAno: 0 }), [conta()], 13_000, 2);
    assert.equal(um!.creditoAcumuladoKwh, 1_600);
    assert.ok(dois!.creditoAcumuladoKwh >= 3_200);
  });
});

describe("retorno do investimento", () => {
  it("TIR de um fluxo conhecido", () => {
    assert.ok(Math.abs(taxaInternaDeRetorno([-1000, 600, 600])! - 0.130662) < 1e-4);
    assert.equal(taxaInternaDeRetorno([-1000, -10]), null);
    assert.equal(taxaInternaDeRetorno([]), null);
  });
  it("VPL pela TMA, com o investimento no instante zero", () => {
    assert.ok(Math.abs(valorPresenteLiquido([-1000, 600, 600], 0.06) - (-1000 + 600 / 1.06 + 600 / 1.06 ** 2)) < 1e-9);
  });
  it("payback em meses: o ano parcial conta só os meses que teve, e o cruzamento é interpolado", () => {
    assert.equal(paybackEmMeses({ investimento: 1000, fluxos: [300, 600, 600], mesesDoPrimeiroAno: 6 }), 20);
    assert.equal(paybackEmMeses({ investimento: 1000, fluxos: [100, 100], mesesDoPrimeiroAno: 12 }), null);
    assert.equal(paybackEmMeses({ investimento: 0, fluxos: [100], mesesDoPrimeiroAno: 12 }), null);
  });
  it("o fluxo de caixa acumulado parte do investimento e soma os fluxos (economia − OPEX − troca de inversor)", () => {
    const anos = projetarAnos({ contas: [conta()], geracaoMensalKwh: plano(18_000), premissas: seca({ opexAnual: 0.01, trocaDoInversorPct: 0.2, trocaDoInversorAnos: 2 }), investimento: 2_000_000, anos: 3 });
    // OPEX 1% de R$ 20.000 = R$ 200 por ano; troca de 20% = R$ 4.000 no 2º ano da operação
    assert.equal(anos[0]!.opex, 20_000);
    assert.equal(anos[1]!.trocaDeInversor, 400_000);
    assert.equal(anos[0]!.trocaDeInversor, 0);
    assert.equal(anos[0]!.fluxo, anos[0]!.economia - 20_000);
    assert.equal(anos[1]!.fluxoAcumulado, -2_000_000 + anos[0]!.fluxo + anos[1]!.fluxo);
  });
});

describe("os créditos e o prazo de 60 meses", () => {
  it("usa primeiro o crédito mais antigo; o de idade 59 meses ainda vale, o de 60 já expirou (art. 13) e o de 61 também", () => {
    const lotes = [{ mes: 0, kwh: 100 }, { mes: 30, kwh: 50 }];
    assert.deepEqual(usarCreditos(lotes, 59, 80), { usado: 80, lotes: [{ mes: 0, kwh: 20 }, { mes: 30, kwh: 50 }] });
    assert.deepEqual(usarCreditos(lotes, 60, 80), { usado: 50, lotes: [] });
    assert.deepEqual(usarCreditos(lotes, 61, 80), { usado: 50, lotes: [] });
    assert.deepEqual(usarCreditos(lotes, 10, 500), { usado: 150, lotes: [] });
    assert.deepEqual(usarCreditos([], 5, 10), { usado: 0, lotes: [] });
  });
});

describe("TIR com mais de uma raiz", () => {
  it("fluxo simples tem uma TIR; sem troca de sinal não há; com várias raízes, é indefinida", () => {
    assert.ok(Math.abs(analisarTir([-1000, 600, 600]).valor! - 0.130662) < 1e-4);
    assert.deepEqual(analisarTir([-1000, -10]), { valor: null, indefinida: false });
    // -100, +230, -132: raízes em 10% e 20%
    assert.deepEqual(analisarTir([-100, 230, -132]), { valor: null, indefinida: true });
  });
});

describe("impacto ambiental", () => {
  it("árvore que absorve zero kg não dá infinito: sem árvores equivalentes", () => {
    const a = impactoAmbiental(100_000, { ...PREMISSAS_PADRAO, kgDeCO2PorArvore: 0 });
    assert.deepEqual([a.arvores, a.custoDeplantio], [0, 0]);
    assert.ok(a.co2Kg > 0);
  });
  it("CO₂ evitado pela geração, árvores equivalentes e o custo de plantá-las", () => {
    const a = impactoAmbiental(100_000, PREMISSAS_PADRAO);
    assert.equal(a.co2Kg, Math.round(100_000 * PREMISSAS_PADRAO.fatorDeEmissaoKgKwh));
    assert.equal(a.arvores, Math.round(a.co2Kg / PREMISSAS_PADRAO.kgDeCO2PorArvore));
    assert.equal(a.custoDeplantio, a.arvores * PREMISSAS_PADRAO.custoDaArvore);
  });
});
