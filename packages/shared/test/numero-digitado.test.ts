import assert from "node:assert/strict";
import { test } from "node:test";

import { decimalParaCampo, lerNumeroDigitado } from "../dist/index.js";

test("ponto seguido de exatamente três dígitos é milhar; o resto do ponto é decimal", () => {
  for (const [digitado, lido] of [
    ["1.500", "1500"], ["12.345", "12345"], ["1.234.567", "1234567"], ["1.500,5", "1500.5"], ["R$ 117.500", "117500"],
    ["-2.000", "-2000"], ["1.5", "1.5"], ["1.50", "1.50"], ["0.500", "0.500"], ["1234.567", "1234.567"], ["1,500", "1.500"],
    ["1500", "1500"], [" 2 000 ", "2000"], ["", ""], ["abc", "abc"], ["1.50.0", "1.50.0"],
  ] as const) assert.equal(lerNumeroDigitado(digitado), lido, digitado);
});

test("o decimal que vem da API vai ao campo e volta sem mudar o número", () => {
  for (const canonico of ["1.500", "1.5", "1500", "1500.000", "117500.00", "0.125", "-2.5", ""]) {
    assert.equal(lerNumeroDigitado(decimalParaCampo(canonico)), canonico, canonico);
  }
  assert.equal(decimalParaCampo("1.500"), "1,500");
  assert.equal(decimalParaCampo(null), "");
});
