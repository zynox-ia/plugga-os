import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { paginar } from "../app/lib/propostas-paginas.ts";

const itens = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("paginar as tabelas da folha da proposta", () => {
  it("a primeira página leva menos linhas (divide a folha com outros blocos) e as seguintes, o resto, sem perder nenhuma", () => {
    const paginas = paginar(itens(35), 6, 18);
    assert.deepEqual(paginas.map((p) => p.length), [6, 18, 11]);
    assert.deepEqual(paginas.flat(), itens(35));
  });
  it("cabe numa página só: uma página; vazio: uma página vazia (a seção aparece sem linhas)", () => {
    assert.deepEqual(paginar(itens(6), 6, 18).map((p) => p.length), [6]);
    assert.deepEqual(paginar(itens(7), 6, 18).map((p) => p.length), [6, 1]);
    assert.deepEqual(paginar([], 6, 18), [[]]);
  });
  it("tamanho de página inválido é recusado", () => {
    assert.throws(() => paginar(itens(3), 0, 18));
    assert.throws(() => paginar(itens(3), 6, 0));
  });
});
