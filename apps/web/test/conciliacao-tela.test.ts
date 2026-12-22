import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  casaComABusca,
  leiturasPorConta,
  porcentagemConciliada,
  quandoFoiLido,
  rotuloDaCriacao,
  rotuloDasTarifas,
  rotuloDoLote,
  textoDaDiferenca,
  textoDoSucesso,
  valorDoExtrato,
  valorDoLancamentoNaConciliacao,
} from "../app/lib/conciliacao-tela.ts";

describe("textos da Conciliação", () => {
  it("o valor do extrato leva sinal: crédito soma, débito tira", () => {
    assert.deepEqual(valorDoExtrato("1980.00"), { texto: "+ R$ 1.980,00", credito: true });
    assert.deepEqual(valorDoExtrato("-489.90"), { texto: "− R$ 489,90", credito: false });
  });

  it("o valor do lançamento: a entrada soma, a saída tira, sempre em módulo", () => {
    assert.equal(valorDoLancamentoNaConciliacao({ tipo: "entrada", valor: "4280.00" }).texto, "+ R$ 4.280,00");
    assert.equal(valorDoLancamentoNaConciliacao({ tipo: "saida", valor: "326.40" }).texto, "− R$ 326,40");
  });

  it("progresso, diferença e rótulos dos botões", () => {
    assert.equal(porcentagemConciliada(18, 30), 60);
    assert.equal(porcentagemConciliada(0, 0), 0);
    assert.equal(textoDaDiferenca("-30.00"), "R$ 30,00 a menos");
    assert.equal(textoDaDiferenca("40.00"), "R$ 40,00 a mais");
    assert.equal(rotuloDoLote(1), "Conciliar o sugerido");
    assert.equal(rotuloDoLote(6), "Conciliar os 6");
    assert.equal(rotuloDasTarifas(1), "Criar a tarifa");
    assert.equal(rotuloDasTarifas(2), "Criar as 2 tarifas");
    assert.equal(rotuloDaCriacao({ valor: "-12.40", pareceTarifa: true }), "Criar tarifa");
    assert.equal(rotuloDaCriacao({ valor: "750.00" }), "Criar receita");
    assert.equal(rotuloDaCriacao({ valor: "-218.60" }), "Criar despesa");
    assert.equal(textoDoSucesso("Clínica Vida Plena", "Itaú PJ"), "Clínica Vida Plena bateu com o extrato do Itaú PJ.");
    assert.equal(textoDoSucesso("Clínica Vida Plena", null), "Clínica Vida Plena bateu com o extrato.");
  });

  it("quando o extrato foi lido: hoje, outro dia ou nunca", () => {
    assert.equal(quandoFoiLido([], "2026-12-21"), "Nenhum extrato neste período");
    assert.match(quandoFoiLido([{ importadoEm: "2026-12-21T12:12:00.000Z" }], "2026-12-21"), /^Extrato lido hoje, \d{2}:\d{2}$/);
    assert.match(quandoFoiLido([{ importadoEm: "2026-12-18T12:12:00.000Z" }, { importadoEm: "2026-12-10T12:12:00.000Z" }], "2026-12-21"), /^Extrato lido em 18\/12, \d{2}:\d{2}$/);
    assert.deepEqual(leiturasPorConta([{ contaCorrenteId: "a", importadoEm: "2026-12-10T10:00:00Z" }, { contaCorrenteId: "a", importadoEm: "2026-12-18T10:00:00Z" }, { contaCorrenteId: "b", importadoEm: "2026-12-01T10:00:00Z" }]), { a: "2026-12-18T10:00:00Z", b: "2026-12-01T10:00:00Z" });
  });
});

describe("busca da Conciliação", () => {
  it("sem texto, tudo passa; com texto, casa descrição, favorecido e código sem acento nem maiúscula", () => {
    assert.equal(casaComABusca("", ["x"]), true);
    assert.equal(casaComABusca("clinica", ["Pix · Clínica Vida Plena", "Clínica Vida Plena", "CR-0018"]), true);
    assert.equal(casaComABusca("cr-0018", [null, "Clínica", "CR-0018"]), true);
    assert.equal(casaComABusca("padaria", ["Pix · Clínica Vida Plena", "Clínica Vida Plena"]), false);
  });

  it("casa o valor, com ou sem pontuação", () => {
    assert.equal(casaComABusca("1980", ["Pix"], ["1980.00"]), true);
    assert.equal(casaComABusca("1.980,00", ["Pix"], ["1980.00"]), true);
    assert.equal(casaComABusca("489,90", ["Boleto"], ["-489.90"]), true);
    assert.equal(casaComABusca("777", ["Boleto"], ["-489.90"]), false);
  });
});
