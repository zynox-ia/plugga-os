import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararConclusaoDoContato } from "../app/lib/atendimento-inicial.ts";

test("prepara o resultado com as evidências anexadas, sem repetir documentos", () => {
  assert.deepEqual(prepararConclusaoDoContato("  Cliente interessado  ", ["a", "b", "a"], false), {
    outcome: { summary: "Cliente interessado", documentIds: ["a", "b"] },
  });
});

test("recusa resultado vazio ou envio de evidência ainda em andamento", () => {
  assert.throws(() => prepararConclusaoDoContato("  ", [], false), /resultado/i);
  assert.throws(() => prepararConclusaoDoContato("Interessado", [], true), /envio/i);
});
