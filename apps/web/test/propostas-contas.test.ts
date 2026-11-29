import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  consumoDaConta,
  consumoDasContas,
  consumoMinimoDasContas,
  contaNova,
  CUSTO_DE_DISPONIBILIDADE_KWH,
  distribuirCreditos,
  fasesDaConta,
  tarifaMediaDasContas,
  trocarFases,
  validarContas,
  type ContaDeEnergia,
} from "../app/lib/propostas-contas.ts";

const conta = (parcial: Partial<ContaDeEnergia> = {}): ContaDeEnergia => ({ ...contaNova({ id: "c1", nome: "UC principal", distribuidora: "Amazonas Energia", tarifa: 1, fioB: 0.3 }), consumoMedioKwh: 500, ...parcial });

describe("a conta de energia", () => {
  it("nasce no grupo B convencional, bifásica, com o consumo mínimo da fase e 100% do crédito", () => {
    const c = contaNova({ id: "x", nome: "UC", distribuidora: "Equatorial Pará", tarifa: 0.94, fioB: 0.28 });
    assert.deepEqual([c.grupo, c.subgrupo, c.fases, c.consumoMinimoKwh, c.creditoPct, c.modoDeConsumo], ["B", "convencional", "bi", 50, 100, "media"]);
    assert.deepEqual([c.tarifa, c.fioB, c.outrasCobrancas], [0.94, 0.28, 0]);
  });
  it("o custo de disponibilidade vem das fases: 30, 50 e 100 kWh; trocar de fase refaz o consumo mínimo", () => {
    assert.deepEqual(CUSTO_DE_DISPONIBILIDADE_KWH, { mono: 30, bi: 50, tri: 100 });
    assert.equal(fasesDaConta("tri").consumoMinimoKwh, 100);
    assert.deepEqual([trocarFases(conta(), "tri").fases, trocarFases(conta(), "tri").consumoMinimoKwh], ["tri", 100]);
  });
  it("o consumo é a média nos 12 meses ou os 12 valores; o das contas se soma mês a mês", () => {
    assert.deepEqual(consumoDaConta(conta()), Array.from({ length: 12 }, () => 500));
    const meses = conta({ modoDeConsumo: "meses", consumoMeses: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200] });
    assert.equal(consumoDaConta(meses)[11], 1200);
    assert.deepEqual(consumoDasContas([conta(), conta({ id: "c2", consumoMedioKwh: 300 })]), Array.from({ length: 12 }, () => 800));
    assert.deepEqual(consumoDasContas([]), Array.from({ length: 12 }, () => 0));
  });
  it("a tarifa média pesa pelo consumo; o consumo mínimo das contas se soma", () => {
    const a = conta({ consumoMedioKwh: 300, tarifa: 1 });
    const b = conta({ id: "c2", consumoMedioKwh: 100, tarifa: 0.6 });
    assert.equal(tarifaMediaDasContas([a, b]), 0.9);
    assert.equal(tarifaMediaDasContas([]), 0);
    assert.equal(consumoMinimoDasContas([a, trocarFases(b, "tri")]), 150);
  });
  it("distribui o crédito por igual, com a sobra na primeira conta, somando 100", () => {
    assert.deepEqual(distribuirCreditos(1), [100]);
    assert.deepEqual(distribuirCreditos(3), [34, 33, 33]);
    assert.deepEqual(distribuirCreditos(4), [25, 25, 25, 25]);
    assert.deepEqual(distribuirCreditos(0), []);
  });
});

describe("validar as contas", () => {
  it("sem conta, sem consumo ou sem tarifa, aponta o campo; com tudo, nada", () => {
    assert.equal(validarContas([])?.campo, "contas");
    assert.deepEqual(validarContas([conta({ consumoMedioKwh: 0 })]), { campo: "consumo", mensagem: "Informe o consumo da conta UC principal." });
    assert.deepEqual(validarContas([conta({ tarifa: 0 })]), { campo: "tarifa", mensagem: "Informe a tarifa da conta UC principal." });
    assert.equal(validarContas([conta()]), null);
  });
  it("o crédito das contas tem de somar 100%", () => {
    const duas = [conta({ creditoPct: 60 }), conta({ id: "c2", nome: "Anexo", creditoPct: 30 })];
    assert.deepEqual(validarContas(duas), { campo: "creditos", mensagem: "O crédito das contas soma 90%; precisa fechar em 100%." });
    assert.equal(validarContas([duas[0]!, { ...duas[1]!, creditoPct: 40 }]), null);
  });
});
