import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contaNova, type ContaDeEnergia } from "../app/lib/propostas-contas.ts";
import {
  calcularProposta,
  consumoDosMeses,
  cotacaoMaisBarata,
  dimensionar,
  formatarDecimal,
  geracaoMensalKwh,
  inversorSugerido,
  RELACAO_MAXIMA_CC_CA,
  validarKit,
  kitSugerido,
  lerDecimal,
  linhasDoKit,
  perfilDeIrradiacao,
  planoDePagamento,
  precoDaProposta,
  PREMISSAS_PADRAO,
  somarDias,
  totalDaCotacao,
  type CotacaoDeFornecedor,
  type EntradasDaProposta,
} from "../app/lib/propostas-solar.ts";

const plano = (n: number) => Array.from({ length: 12 }, () => n);
const A: CotacaoDeFornecedor = { id: "a", fornecedor: "Solar Norte", prazoDias: 10, frete: 80_000, modulo: 62_000, inversorPorKw: 90_000, estrutura: 18_000, protecao: 150_000 };
const B: CotacaoDeFornecedor = { id: "b", fornecedor: "Amazônia Distribuidora", prazoDias: 6, frete: 60_000, modulo: 59_000, inversorPorKw: 95_000, estrutura: 17_000, protecao: 140_000 };

describe("leitura e formatação de decimais em pt-BR", () => {
  it("lê vírgula decimal e ponto de milhar; vazio ou texto vira nulo", () => {
    assert.equal(lerDecimal("0,80"), 0.8);
    assert.equal(lerDecimal("1.234,56"), 1234.56);
    assert.equal(lerDecimal("550"), 550);
    assert.equal(lerDecimal(" 5,2 "), 5.2);
    assert.equal(lerDecimal(""), null);
    assert.equal(lerDecimal("abc"), null);
    assert.equal(lerDecimal("1,2,3"), null);
    assert.equal(lerDecimal("-3"), null);
  });
  it("formata com a vírgula e o número de casas pedido", () => {
    assert.equal(formatarDecimal(0.8, 2), "0,80");
    assert.equal(formatarDecimal(1234.5, 1), "1.234,5");
    assert.equal(formatarDecimal(4.4, 0), "4");
  });
});

describe("dimensionamento", () => {
  it("potência = consumo ÷ (irradiação × 30 × rendimento); módulos pela potência do módulo; sistema = módulos × Wp", () => {
    const d = dimensionar({ consumoMedioKwh: 500, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550 });
    assert.equal(Math.round(d.potenciaSugeridaKwp * 1000) / 1000, 4.167);
    assert.equal(d.modulos, 8);
    assert.equal(d.potenciaKwp, 4.4);
    assert.equal(d.inversorKw, 4);
    assert.equal(d.inversores, 1);
  });
  it("um sistema grande leva vários inversores", () => {
    const d = dimensionar({ consumoMedioKwh: 18_000, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550 });
    assert.ok(d.potenciaKwp > 97.5);
    assert.ok(d.inversores >= 2);
    assert.ok(d.potenciaKwp <= d.inversorKw * d.inversores * RELACAO_MAXIMA_CC_CA);
  });
  it("não arredonda para menos: potência exata em módulos inteiros não ganha módulo a mais", () => {
    // 600 kWh ÷ (5 × 30 × 0,8) = 5 kWp = 10 módulos de 500 Wp.
    const d = dimensionar({ consumoMedioKwh: 600, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 500 });
    assert.equal(d.modulos, 10);
    assert.equal(d.potenciaKwp, 5);
  });
  it("sem consumo ou com premissa inválida, não sugere nada", () => {
    for (const entrada of [{ consumoMedioKwh: 0, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550 }, { consumoMedioKwh: 500, irradiacao: 0, rendimento: 0.8, potenciaDoModuloWp: 550 }, { consumoMedioKwh: 500, irradiacao: 5, rendimento: 0, potenciaDoModuloWp: 550 }, { consumoMedioKwh: 500, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 0 }]) {
      const d = dimensionar(entrada);
      assert.equal(d.modulos, 0);
      assert.equal(d.potenciaKwp, 0);
      assert.equal(d.inversorKw, 0);
      assert.equal(d.inversores, 0);
    }
  });
  it("o inversor é o menor da lista cuja potência aceita a do sistema (até 1,3× a nominal)", () => {
    assert.deepEqual(inversorSugerido(4.4), { kw: 4, quantidade: 1 });
    assert.deepEqual(inversorSugerido(5.2), { kw: 4, quantidade: 1 });
    assert.deepEqual(inversorSugerido(5.21), { kw: 5, quantidade: 1 });
    assert.deepEqual(inversorSugerido(0), { kw: 0, quantidade: 0 });
  });
  it("acima do maior inversor, usa vários do maior, sem nunca violar a relação CC/CA", () => {
    assert.deepEqual(inversorSugerido(97.5), { kw: 75, quantidade: 1 });
    assert.deepEqual(inversorSugerido(100), { kw: 75, quantidade: 2 });
    assert.deepEqual(inversorSugerido(500), { kw: 75, quantidade: 6 });
    for (let kwp = 0.5; kwp <= 800; kwp += 0.37) {
      const { kw, quantidade } = inversorSugerido(kwp);
      assert.ok(quantidade >= 1 && kwp <= kw * quantidade * RELACAO_MAXIMA_CC_CA + 1e-9, `${kwp} kWp → ${quantidade} × ${kw} kW`);
    }
  });
  it("valida o kit: ao menos um módulo e um inversor, e a capacidade total contra a potência", () => {
    const ok = kitSugerido({ modulos: 8, inversorKw: 4 });
    assert.equal(validarKit(ok, 4.4), null);
    assert.deepEqual(validarKit({ ...ok, inversores: 0 }, 4.4)?.campo, "inversores");
    assert.deepEqual(validarKit({ ...ok, modulos: 0 }, 0)?.campo, "modulos");
    assert.deepEqual(validarKit({ ...ok, inversorKw: 0 }, 4.4)?.campo, "inversorKw");
    const curto = validarKit({ ...ok, inversorKw: 3 }, 4.4);
    assert.equal(curto?.campo, "inversores");
    assert.match(curto!.mensagem, /3 kW/);
    assert.equal(validarKit({ ...ok, inversorKw: 75 }, 100)?.campo, "inversores");
    assert.equal(validarKit({ ...ok, inversorKw: 75, inversores: 2 }, 100), null);
  });
  it("potência, consumo ou premissa que não é número finito não sugere nada", () => {
    for (const entrada of [{ consumoMedioKwh: Infinity, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550 }, { consumoMedioKwh: 500, irradiacao: Infinity, rendimento: 0.8, potenciaDoModuloWp: 550 }, { consumoMedioKwh: 500, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: Infinity }, { consumoMedioKwh: NaN, irradiacao: 5, rendimento: 0.8, potenciaDoModuloWp: 550 }]) {
      assert.deepEqual(dimensionar(entrada), { potenciaSugeridaKwp: 0, modulos: 0, potenciaKwp: 0, inversorKw: 0, inversores: 0 });
    }
    assert.equal(lerDecimal("9".repeat(400)), null);
    assert.equal(lerDecimal("1" + ",".concat("0".repeat(5))), 1);
  });
  it("o kit sugerido: módulos, um inversor, uma estrutura por módulo e um conjunto de proteção", () => {
    assert.deepEqual(kitSugerido({ modulos: 8, inversorKw: 4 }), { modulos: 8, inversorKw: 4, inversores: 1, estruturas: 8, protecoes: 1 });
    assert.equal(kitSugerido({ modulos: 200, inversorKw: 75, inversores: 3 }).inversores, 3);
    assert.deepEqual(kitSugerido({ modulos: 0, inversorKw: 0 }), { modulos: 0, inversorKw: 0, inversores: 0, estruturas: 0, protecoes: 0 });
  });
});

describe("geração mensal", () => {
  it("a curva da cidade é reescalada para a média da premissa", () => {
    const perfil = perfilDeIrradiacao([4, 4, 4, 4, 4, 4, 6, 6, 6, 6, 6, 6], 5.5);
    assert.equal(Math.round((perfil.reduce((s, v) => s + v, 0) / 12) * 1000) / 1000, 5.5);
    assert.ok(perfil[6]! > perfil[0]!);
    assert.deepEqual(perfilDeIrradiacao(plano(0), 5), plano(5));
  });
  it("geração do mês = potência × irradiação × dias × rendimento", () => {
    const g = geracaoMensalKwh(4.4, plano(5), 0.8);
    assert.equal(g.length, 12);
    assert.equal(g[0], 4.4 * 5 * 31 * 0.8);
    assert.equal(g[1], 4.4 * 5 * 28 * 0.8);
    assert.equal(Math.round(g.reduce((s, v) => s + v, 0)), 6424);
  });
  it("a média do consumo dos 12 meses", () => {
    assert.equal(consumoDosMeses([300, 500, 400, 500, 500, 500, 500, 500, 500, 600, 500, 700]).media, 500);
    assert.equal(consumoDosMeses([]).media, 0);
  });
});

describe("kit, cotações e preço", () => {
  const kit = kitSugerido({ modulos: 8, inversorKw: 4 });
  it("as linhas do kit usam os preços da cotação; o frete entra no total", () => {
    const linhas = linhasDoKit(kit, A);
    assert.deepEqual(linhas.map((l) => [l.categoria, l.quantidade, l.unitario, l.total]), [
      ["modulos", 8, 62_000, 496_000],
      ["inversor", 1, 360_000, 360_000],
      ["estrutura", 8, 18_000, 144_000],
      ["protecao", 1, 150_000, 150_000],
      ["frete", 1, 80_000, 80_000],
    ]);
    assert.equal(totalDaCotacao(kit, A), 1_230_000);
  });
  it("quantidade zero some do kit, e o frete só vale se houver algo a entregar", () => {
    const vazio = kitSugerido({ modulos: 0, inversorKw: 0 });
    assert.deepEqual(linhasDoKit(vazio, A), []);
    assert.equal(totalDaCotacao(vazio, A), 0);
  });
  it("a cotação mais barata é a de menor total, e o empate fica com a primeira", () => {
    // B: 8×59.000 + 4×95.000 + 8×17.000 + 140.000 + 60.000 = 1.188.000
    assert.equal(totalDaCotacao(kit, B), 1_188_000);
    assert.equal(cotacaoMaisBarata(kit, [A, B]), "b");
    assert.equal(cotacaoMaisBarata(kit, [A, { ...A, id: "c" }]), "a");
    assert.equal(cotacaoMaisBarata(kit, []), null);
  });
  it("o valor da proposta é o custo ÷ (1 − margem sobre o preço); os centavos são inteiros", () => {
    const p = precoDaProposta({ custoDoKit: 1_230_000, maoDeObra: 270_000, margemBp: 2500 });
    assert.deepEqual(p, { custoDoKit: 1_230_000, maoDeObra: 270_000, custo: 1_500_000, margem: 500_000, valor: 2_000_000, margemBp: 2500 });
    assert.equal(precoDaProposta({ custoDoKit: 1, maoDeObra: 0, margemBp: 5000 }).valor, 2);
    assert.equal(precoDaProposta({ custoDoKit: 1001, maoDeObra: 0, margemBp: 3333 }).valor, 1501);
    assert.equal(precoDaProposta({ custoDoKit: 100, maoDeObra: 0, margemBp: 0 }).valor, 100);
  });
  it("margem de 100% ou mais não existe: o valor fica no custo", () => {
    assert.equal(precoDaProposta({ custoDoKit: 100, maoDeObra: 0, margemBp: 10_000 }).valor, 100);
  });
});

describe("condições de pagamento", () => {
  it("à vista: desconto sobre o valor", () => {
    const p = planoDePagamento(2_000_000, { tipo: "avista", descontoBp: 300 });
    assert.deepEqual([p.entrada, p.parcelas, p.valorDaParcela, p.totalAPagar], [1_940_000, 0, 0, 1_940_000]);
  });
  it("parcelado sem juros: parcelas iguais e a diferença de centavos fica na entrada", () => {
    const p = planoDePagamento(1_000_001, { tipo: "parcelado", entradaBp: 3000, parcelas: 6 });
    assert.equal(p.valorDaParcela, Math.floor((1_000_001 - Math.round((1_000_001 * 3000) / 10_000)) / 6));
    assert.equal(p.entrada + p.valorDaParcela * p.parcelas, 1_000_001);
    assert.equal(p.totalAPagar, 1_000_001);
  });
  it("financiamento: parcela da tabela Price sobre o saldo, com a taxa ao mês", () => {
    const p = planoDePagamento(2_000_000, { tipo: "financiamento", entradaBp: 2000, parcelas: 36, taxaMensalBp: 150 });
    const saldo = 1_600_000;
    const i = 0.015;
    assert.equal(p.entrada, 400_000);
    assert.equal(p.valorDaParcela, Math.round((saldo * i) / (1 - (1 + i) ** -36)));
    assert.equal(p.totalAPagar, p.entrada + p.valorDaParcela * 36);
    assert.ok(p.totalAPagar > 2_000_000);
  });
  it("financiamento sem juros divide o saldo e a soma bate com o valor, sem perder centavos", () => {
    assert.equal(planoDePagamento(1_200_000, { tipo: "financiamento", entradaBp: 0, parcelas: 12, taxaMensalBp: 0 }).valorDaParcela, 100_000);
    for (const valor of [1_000_001, 999_999, 2_000_003]) {
      const p = planoDePagamento(valor, { tipo: "financiamento", entradaBp: 1500, parcelas: 7, taxaMensalBp: 0 });
      assert.equal(p.entrada + p.valorDaParcela * p.parcelas, valor, String(valor));
      assert.equal(p.totalAPagar, valor);
    }
  });
  it("zero parcelas não quebra", () => {
    assert.equal(planoDePagamento(1_200_000, { tipo: "parcelado", entradaBp: 0, parcelas: 0 }).totalAPagar, 1_200_000);
  });
  it("a validade soma dias ao dia da emissão, atravessando mês e ano", () => {
    assert.equal(somarDias("2026-11-27", 15), "2026-12-12");
    assert.equal(somarDias("2026-12-20", 15), "2027-01-04");
    assert.equal(somarDias("2028-02-20", 10), "2028-03-01");
  });
});

describe("a proposta inteira", () => {
  // Uma conta de 500 kWh por mês, tarifa R$ 1 e Fio B R$ 0,30, com as premissas que cortam o que não é o assunto.
  const conta: ContaDeEnergia = { ...contaNova({ id: "c1", nome: "UC", distribuidora: "X", tarifa: 1, fioB: 0.3 }), consumoMedioKwh: 500, consumoMinimoKwh: 50 };
  const entradas = (parcial: Partial<EntradasDaProposta> = {}): EntradasDaProposta => ({
    contas: [conta],
    tipoDeInstalacao: "comercial",
    premissas: { ...PREMISSAS_PADRAO, irradiacao: 5, perdas: 0.2, potenciaDoModuloWp: 550, simultaneidade: 0, degradacaoPrimeiroAno: 0, degradacaoAnual: 0, inflacaoDaEnergia: 0, opexAnual: 0, trocaDoInversorPct: 0, inicioDaOperacao: "2026-01" },
    irradiacaoMensalDaCidade: plano(5),
    kit: kitSugerido({ modulos: 8, inversorKw: 4 }),
    cotacoes: [A, B],
    cotacaoVencedoraId: "a",
    maoDeObra: 270_000,
    margemBp: 2500,
    condicao: { tipo: "avista", descontoBp: 0 },
    ...parcial,
  });
  it("junta dimensionamento, preço e retorno no modelo da plataforma atual", () => {
    const r = calcularProposta(entradas());
    assert.equal(r.potenciaKwp, 4.4);
    assert.equal(r.geracaoAnualKwh, 6424);
    assert.equal(r.custoDoKit, 1_230_000);
    assert.equal(r.preco.valor, 2_000_000);
    // 5.400 kWh compensáveis; Fio B 60% em 2026, 75% em 2027 e 90% depois: 5.400 − 5.400 × 0,30 × 60% = R$ 4.428 no primeiro ano
    assert.equal(r.anos.length, 25);
    assert.deepEqual(r.anos.slice(0, 3).map((a) => [a.ano, a.economia]), [[2026, 442_800], [2027, 418_500], [2028, 394_200]]);
    assert.equal(r.economiaAnual, 442_800);
    assert.equal(r.economiaMensal, 36_900);
    assert.equal(r.economia25Anos, 442_800 + 418_500 + 23 * 394_200);
    assert.equal(r.resultadoLiquido25Anos, r.economia25Anos - 2_000_000);
    assert.equal(r.paybackMeses, 59);
    assert.ok(r.tir !== null && r.tir > 0.15 && r.tir < 0.25);
    assert.ok(r.vpl > 0);
    assert.equal(r.plano.totalAPagar, 2_000_000);
    assert.equal(r.cobertura, 1);
    assert.ok(r.co2Kg > 0 && r.arvores > 0);
  });
  it("trocar a cotação vencedora muda o custo e o valor", () => {
    const r = calcularProposta(entradas({ cotacaoVencedoraId: "b" }));
    assert.equal(r.custoDoKit, 1_188_000);
    assert.ok(r.preco.valor < 2_000_000);
  });
  it("sem cotação vencedora, o kit custa zero e a proposta ainda calcula", () => {
    const r = calcularProposta(entradas({ cotacoes: [], cotacaoVencedoraId: "" }));
    assert.equal(r.custoDoKit, 0);
    assert.equal(r.preco.valor, 360_000);
    assert.equal(r.potenciaKwp, 4.4);
  });
  it("a cobertura é a geração anual sobre o consumo anual, limitada a 100%", () => {
    const r = calcularProposta(entradas({ kit: kitSugerido({ modulos: 4, inversorKw: 3 }) }));
    assert.ok(r.cobertura < 1 && r.cobertura > 0.4);
  });
});
