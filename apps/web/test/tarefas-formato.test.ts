import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atalhosDoPrazo, prazoDaTarefa, tomDoPrazo } from "../app/components/pipelines/tarefas-formato.ts";

describe("formato da aba Tarefas", () => {
  it("mostra o prazo no fuso de Manaus", () => {
    assert.equal(prazoDaTarefa("2026-12-18T18:00:00.000Z"), "18/12 às 14:00");
    assert.equal(prazoDaTarefa("2026-12-11T03:30:00.000Z"), "10/12 às 23:30");
  });

  it("escolhe o tom do prazo", () => {
    const agora = Date.parse("2026-12-14T12:00:00.000Z");
    assert.equal(tomDoPrazo("todo", "2026-12-13T21:00:00.000Z", agora), "atrasado");
    assert.equal(tomDoPrazo("doing", "2026-12-15T12:00:00.000Z", agora), "proximo");
    assert.equal(tomDoPrazo("todo", "2026-12-20T12:00:00.000Z", agora), "normal");
    assert.equal(tomDoPrazo("todo", null, agora), "normal");
    assert.equal(tomDoPrazo("done", "2026-12-01T12:00:00.000Z", agora), "concluido");
  });

  it("atalhos: hoje, amanhã e a segunda depois de amanhã", () => {
    assert.deepEqual(atalhosDoPrazo("2026-12-14"), [
      { rotulo: "Hoje", valor: "2026-12-14" }, { rotulo: "Amanhã", valor: "2026-12-15" }, { rotulo: "Seg, 21", valor: "2026-12-21" },
    ]);
    assert.equal(atalhosDoPrazo("2026-12-20")[2]?.valor, "2026-12-28");
    assert.equal(atalhosDoPrazo("2026-12-30")[2]?.valor, "2027-01-04");
  });
});
