import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  valorDoLancamentoNaConciliacao, escolhasDasLinhas, rotuloDosPossiveis, diferencaDoPar, chaveDoLado, tarifasDoLote,
  NENHUM_DESTES,
  semOsDispensados,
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
    // Sem par na tela (a busca não achou nada) não há lote a oferecer.
    assert.equal(rotuloDoLote(0), null);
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

describe("linha com mais de um lançamento possível", () => {
  const escolhas = (linhas: { id: string; candidatos: string[] }[], escolhidos: Record<string, string> = {}) => escolhasDasLinhas(linhas, escolhidos);

  it("com um candidato só, e só dela, a linha o mostra sem pedir escolha", () => {
    const e = escolhas([{ id: "m1", candidatos: ["a"] }]).get("m1")!;
    assert.deepEqual([e.precisaEscolher, e.escolhido], [false, "a"]);
  });

  it("com dois candidatos, não mostra nenhum até a pessoa escolher", () => {
    assert.deepEqual(escolhas([{ id: "m1", candidatos: ["a", "b"] }]).get("m1")!.escolhido, null);
    assert.equal(escolhas([{ id: "m1", candidatos: ["a", "b"] }], { m1: "b" }).get("m1")!.escolhido, "b");
  });

  it("o candidato que serve a duas linhas também pede escolha, e um lançamento não fica em duas", () => {
    const linhas = [{ id: "m1", candidatos: ["a"] }, { id: "m2", candidatos: ["a"] }];
    assert.equal(escolhas(linhas).get("m1")!.escolhido, null);
    const depois = escolhas(linhas, { m1: "a", m2: "a" });
    assert.equal(depois.get("m1")!.escolhido, "a");
    assert.equal(depois.get("m2")!.escolhido, null);
    assert.deepEqual([...depois.get("m2")!.emOutraLinha], ["a"]);
    assert.deepEqual([...depois.get("m1")!.emOutraLinha], []);
  });

  it("escolha de um candidato que sumiu (conciliado por outra pessoa) deixa de valer", () => {
    assert.equal(escolhas([{ id: "m1", candidatos: ["b", "c"] }], { m1: "a" }).get("m1")!.escolhido, null);
  });

  it("o rótulo conta os possíveis", () => {
    assert.equal(rotuloDosPossiveis(1), "1 lançamento possível");
    assert.equal(rotuloDosPossiveis(3), "3 lançamentos possíveis");
  });
});

it("a diferença do par ligado à mão é o lançamento menos o extrato, sem o sinal da linha", () => {
  assert.equal(diferencaDoPar("-101.01", "100.01"), "-1.00");
  assert.equal(diferencaDoPar("500.00", "500.10"), "0.10");
});

describe("o lado do Plugga OS e o lote de tarifas (brief 15)", () => {
  it("cada recebimento da cobrança tem a sua chave; a saída usa o id do lançamento", () => {
    assert.equal(chaveDoLado({ id: "cobranca", baixaId: "a" }), "a");
    assert.equal(chaveDoLado({ id: "cobranca", baixaId: "b" }), "b");
    assert.equal(chaveDoLado({ id: "despesa", baixaId: null }), "despesa");
  });

  it("o lote de tarifas deixa de fora a linha ligada a um lançamento, à mão ou sugerida, e a que ainda espera escolha", () => {
    const tarifa = (id: string) => ({ id, pareceTarifa: true });
    const linhas = [tarifa("livre"), tarifa("ligada-a-mao"), { ...tarifa("com-possivel"), candidatos: ["x"] }, { id: "outra", pareceTarifa: false }, { ...tarifa("sem-possivel"), candidatos: [] }];
    assert.deepEqual(tarifasDoLote(linhas, new Set(["ligada-a-mao"])).map((m) => m.id), ["livre", "sem-possivel"]);
  });
});

it("a tela usa a chave do recebimento e o lote sem as linhas ligadas", () => {
  const tela = readFileSync(new URL("../app/components/financeiro/conciliacao/conciliacao-tela.tsx", import.meta.url), "utf8");
  assert.match(tela, /mapa\.set\(chaveDoLado\(l\), l\)/);
  assert.match(tela, /tarifasDoLote\(semLancamento, new Set\(ligados\.map/);
  assert.doesNotMatch(tela, /escolhidos\[m\.id\]\)[\s\S]{0,20}l\.id/);
});

it("Nenhum destes nos candidatos de mesmo valor: a linha volta ao lote e o lançamento fica livre para a outra", () => {
  const linhas = [
    { id: "a", pareceTarifa: true, candidatos: ["x", "y"] },
    { id: "b", pareceTarifa: false, candidatos: ["x"] },
  ];
  assert.deepEqual(tarifasDoLote(semOsDispensados(linhas, {}), new Set()).map((l) => l.id), []);
  const sem = semOsDispensados(linhas, { a: NENHUM_DESTES });
  assert.deepEqual(tarifasDoLote(sem, new Set()).map((l) => l.id), ["a"]);
  assert.deepEqual(escolhasDasLinhas(sem, { a: NENHUM_DESTES }).get("b"), { precisaEscolher: false, escolhido: "x", emOutraLinha: new Set() });
});
