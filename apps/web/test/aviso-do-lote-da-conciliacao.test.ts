import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { avisoDoLote } from "../app/lib/conciliacao-tela.ts";

describe("aviso do Conciliar os N", () => {
  const fora = (motivo: "lancamento_mudou" | "ja_conciliado" | "deixou_de_ser_sugerido", tipo: "entrada" | "saida" = "entrada") => ({ motivo, tipo });

  it("sem ninguém de fora, só a contagem", () => {
    assert.equal(avisoDoLote(2, []), "2 pares conciliados.");
    assert.equal(avisoDoLote(1, []), "1 par conciliado.");
  });

  it("diz quantos ficaram de fora e por quê", () => {
    assert.equal(avisoDoLote(1, [fora("lancamento_mudou")]), "1 par conciliado. 1 ficou de fora porque o recebimento mudou.");
    assert.equal(avisoDoLote(0, [fora("lancamento_mudou", "saida"), fora("lancamento_mudou", "saida")]), "Nenhum par conciliado. 2 ficaram de fora porque os pagamentos mudaram.");
    assert.equal(avisoDoLote(3, [fora("lancamento_mudou"), fora("lancamento_mudou", "saida")]), "3 pares conciliados. 2 ficaram de fora porque os lançamentos mudaram.");
    assert.equal(avisoDoLote(0, [fora("ja_conciliado")]), "Nenhum par conciliado. 1 ficou de fora porque já tinha sido conciliado.");
    assert.equal(avisoDoLote(1, [fora("deixou_de_ser_sugerido"), fora("deixou_de_ser_sugerido")]), "1 par conciliado. 2 ficaram de fora porque deixaram de ser sugestões.");
    assert.equal(avisoDoLote(1, [fora("ja_conciliado"), fora("lancamento_mudou")]), "1 par conciliado. 2 ficaram de fora porque mudaram enquanto a tela estava aberta.");
  });
});
