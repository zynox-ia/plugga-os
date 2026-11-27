import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calcularPreco, ITENS_DE_PRECO_PADRAO, itensComMargemTotal, itemNovo, validarItensDePreco, type ItemDePreco } from "../app/lib/propostas-preco.ts";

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
  it("itens de exemplo com a margem total pedida: comissão de 5% e o resto de lucro", () => {
    assert.deepEqual(itensComMargemTotal(2800).map((i) => i.valor), [2300, 500]);
    assert.deepEqual(itensComMargemTotal(300).map((i) => i.valor), [0, 300]);
  });
  it("um item novo nasce no tipo pedido, sem marca", () => {
    assert.deepEqual(itemNovo("i1", "por-kwp"), { id: "i1", nome: "Por kWp", tipo: "por-kwp", valor: 0, comissao: false, lucro: false });
  });
});
