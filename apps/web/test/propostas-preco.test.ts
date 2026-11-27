import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calcularPreco, TETO_DO_PRECO, ITENS_DE_PRECO_PADRAO, itensComMargemTotal, itemNovo, validarItensDePreco, type ItemDePreco } from "../app/lib/propostas-preco.ts";

const item = (parcial: Partial<ItemDePreco>): ItemDePreco => ({ id: "x", nome: "Item", tipo: "fixo", valor: 0, comissao: false, lucro: false, ...parcial });
const base = { custoDoKit: 1_230_000, maoDeObra: 270_000, potenciaKwp: 4.4 };

describe("o preço por itens configuráveis", () => {
  it("os padrões visíveis: lucro de 20% e comissão de 5% sobre o preço, que dão os mesmos 25% de margem de antes", () => {
    assert.deepEqual(ITENS_DE_PRECO_PADRAO.map((i) => [i.nome, i.tipo, i.valor, i.comissao, i.lucro]), [["Lucro", "percentual-do-preco", 2000, false, true], ["Comissão do vendedor", "percentual-do-preco", 500, true, false]]);
    const p = calcularPreco({ ...base, itens: ITENS_DE_PRECO_PADRAO });
    assert.deepEqual([p.custo, p.valor, p.lucro, p.comissao, p.margem], [1_500_000, 2_000_000, 400_000, 100_000, 500_000]);
    assert.deepEqual(p.itens.map((i) => i.montante), [400_000, 100_000]);
  });
  it("percentual do preço divide por (1 − soma): o item pesa sobre o valor final, não sobre o custo", () => {
    const p = calcularPreco({ ...base, itens: [item({ tipo: "percentual-do-preco", valor: 1000, nome: "Impostos" })] });
    assert.equal(p.valor, Math.round((1_500_000 * 10_000) / 9_000));
    assert.equal(p.itens[0]!.montante, Math.round((p.valor * 1000) / 10_000));
  });
  it("percentual do kit, percentual do serviço, por kWp e valor fixo entram no custo antes da margem", () => {
    const p = calcularPreco({ ...base, itens: [
      item({ id: "a", tipo: "percentual-do-kit", valor: 1000 }),
      item({ id: "b", tipo: "percentual-do-servico", valor: 5000 }),
      item({ id: "c", tipo: "por-kwp", valor: 10_000 }),
      item({ id: "d", tipo: "fixo", valor: 50_000 }),
    ] });
    assert.deepEqual(p.itens.map((i) => i.montante), [123_000, 135_000, 44_000, 50_000]);
    assert.equal(p.valor, 1_500_000 + 123_000 + 135_000 + 44_000 + 50_000);
  });
  it("comissão e lucro somam os itens marcados; um item pode ser os dois", () => {
    const p = calcularPreco({ ...base, itens: [item({ id: "a", tipo: "percentual-do-preco", valor: 1000, comissao: true, lucro: true }), item({ id: "b", tipo: "fixo", valor: 30_000, comissao: true })] });
    assert.equal(p.comissao, p.itens[0]!.montante + 30_000);
    assert.equal(p.lucro, p.itens[0]!.montante);
  });
  it("sem itens, o valor é o custo; percentual do preço de 100% ou mais não existe e fica de fora da conta", () => {
    assert.equal(calcularPreco({ ...base, itens: [] }).valor, 1_500_000);
    const p = calcularPreco({ ...base, itens: [item({ tipo: "percentual-do-preco", valor: 10_000 })] });
    assert.equal(p.valor, 1_500_000);
    assert.equal(p.itens[0]!.montante, 0);
    assert.match(validarItensDePreco([item({ tipo: "percentual-do-preco", valor: 10_000 })])!.mensagem, /100%/);
    assert.equal(validarItensDePreco(ITENS_DE_PRECO_PADRAO), null);
  });
  it("o preço tem teto monetário (R$ 100 milhões): acima dele há erro e nenhuma conta em centavos perigosos", () => {
    assert.equal(TETO_DO_PRECO, 10_000_000_000);
    const alto = calcularPreco({ custoDoKit: 9_000_000_000, maoDeObra: 2_000_000_000, potenciaKwp: 4, itens: [item({ tipo: "percentual-do-preco", valor: 9999 })] });
    assert.match(alto.erro!, /R\$ 100 milhões/);
    assert.equal(alto.valor, 0);
    const bomba = calcularPreco({ custoDoKit: 1, maoDeObra: 0, potenciaKwp: 1e9, itens: [item({ tipo: "por-kwp", valor: 9_999_999_999 })] });
    assert.ok(bomba.erro);
    assert.ok(Number.isSafeInteger(bomba.valor));
    assert.equal(calcularPreco({ ...base, itens: ITENS_DE_PRECO_PADRAO }).erro, null);
  });
  it("o arredondamento dos itens fecha com o total: o resíduo vai para o maior item", () => {
    const p = calcularPreco({ custoDoKit: 5, maoDeObra: 0, potenciaKwp: 1, itens: ITENS_DE_PRECO_PADRAO });
    assert.equal(p.valor, 7);
    assert.equal(p.itens.reduce((s, i) => s + i.montante, 0), p.valor - p.custo);
    assert.deepEqual(p.itens.map((i) => i.montante), [2, 0]);
    for (const custo of [1, 3, 17, 999, 123_457]) {
      const q = calcularPreco({ custoDoKit: custo, maoDeObra: 0, potenciaKwp: 1, itens: ITENS_DE_PRECO_PADRAO });
      assert.equal(q.itens.reduce((s, i) => s + i.montante, 0), q.valor - q.custo, String(custo));
    }
  });
  it("o resíduo se reparte pelos maiores restos, sem deixar nenhum item negativo (base de 1 centavo, oito itens de 10%)", () => {
    const oito = Array.from({ length: 8 }, (_, k) => item({ id: "i" + k, tipo: "percentual-do-preco", valor: 1000 }));
    const p = calcularPreco({ custoDoKit: 1, maoDeObra: 0, potenciaKwp: 1, itens: oito });
    assert.equal(p.valor, 5);
    assert.deepEqual(p.itens.map((i) => i.montante), [1, 1, 1, 1, 0, 0, 0, 0]);
    assert.equal(p.itens.reduce((s, i) => s + i.montante, 0), p.valor - p.custo);
  });
  it("em qualquer base e combinação de percentuais, nenhum montante é negativo e a soma fecha com valor − base", () => {
    const conjuntos = [[1000], [2000, 500], [333, 333, 333], [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000], [4999, 4999], [1, 9998], [100, 200, 300, 400]];
    for (const bps of conjuntos) {
      const itens = bps.map((valor, k) => item({ id: "p" + k, tipo: "percentual-do-preco", valor }));
      for (const custo of [1, 2, 3, 5, 7, 11, 19, 101, 999, 12_345]) {
        const q = calcularPreco({ custoDoKit: custo, maoDeObra: 0, potenciaKwp: 1, itens });
        assert.ok(q.itens.every((i) => i.montante >= 0), `${bps} / ${custo}: ${q.itens.map((i) => i.montante)}`);
        assert.equal(q.itens.reduce((s, i) => s + i.montante, 0), q.valor - q.custo, `${bps} / ${custo}`);
      }
    }
  });
  it("itens de exemplo com a margem total pedida: comissão de 5% e o resto de lucro", () => {
    assert.deepEqual(itensComMargemTotal(2800).map((i) => i.valor), [2300, 500]);
    assert.deepEqual(itensComMargemTotal(300).map((i) => i.valor), [0, 300]);
  });
  it("um item novo nasce no tipo pedido, sem marca", () => {
    assert.deepEqual(itemNovo("i1", "por-kwp"), { id: "i1", nome: "Por kWp", tipo: "por-kwp", valor: 0, comissao: false, lucro: false });
  });
});
