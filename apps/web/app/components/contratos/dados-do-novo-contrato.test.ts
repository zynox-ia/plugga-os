import assert from "node:assert/strict";
import { test } from "node:test";

import { mascaraDeValor, pedidoDoNovoContrato } from "./dados-do-novo-contrato.ts";

test("a máscara trata os dígitos como centavos", () => {
  assert.equal(mascaraDeValor("5290000"), "R$ 52.900,00");
  assert.equal(mascaraDeValor("R$ 0,05"), "R$ 0,05");
  assert.equal(mascaraDeValor("abc"), "");
});

test("envia nome, valor em decimal e o 'Assinar até' ao meio-dia de Manaus", () => {
  assert.deepEqual(
    pedidoDoNovoContrato({ clienteId: "c1", nome: "  Ampliação · 20 kWp ", valor: "R$ 52.900,00", assinarAte: "2027-01-15" }),
    { clientId: "c1", title: "Ampliação · 20 kWp", value: "52900.00", nextActionAt: "2027-01-15T16:00:00.000Z" },
  );
});

test("campos vazios não vão na requisição, e o PDF nunca é enviado", () => {
  assert.deepEqual(pedidoDoNovoContrato({ clienteId: "c1", nome: "   ", valor: "", assinarAte: "" }), { clientId: "c1" });
});
