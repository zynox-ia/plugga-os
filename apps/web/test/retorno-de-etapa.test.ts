import assert from "node:assert/strict";
import test from "node:test";

import { ehRetorno, etapasAnteriores } from "../app/lib/processo-solar.ts";

const pipeline = { stages: [
  { id: "a", name: "Atendimento", position: 0 },
  { id: "c", name: "Proposta", position: 2 },
  { id: "b", name: "Qualificação", position: 1 },
  { id: "d", name: "Visita", position: 3 },
] };

test("etapasAnteriores lista as etapas de position menor, em ordem", () => {
  assert.deepEqual(etapasAnteriores(pipeline, "c"), [{ id: "a", name: "Atendimento" }, { id: "b", name: "Qualificação" }]);
  assert.deepEqual(etapasAnteriores(pipeline, "a"), []);
  assert.deepEqual(etapasAnteriores(pipeline, "inexistente"), []);
});

test("ehRetorno só vale para negócio aberto indo a uma etapa anterior", () => {
  assert.equal(ehRetorno(pipeline, { status: "open", stageId: "c" }, "a"), true);
  assert.equal(ehRetorno(pipeline, { status: "open", stageId: "c" }, "d"), false);
  assert.equal(ehRetorno(pipeline, { status: "open", stageId: "c" }, "c"), false);
  assert.equal(ehRetorno(pipeline, { status: "won", stageId: "c" }, "a"), false);
});
