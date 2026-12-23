import assert from "node:assert/strict";
import { test } from "node:test";

import type { Acesso } from "@plugga/shared";

import { acoesDasCobrancas } from "../app/lib/negocios.ts";

const com = (nivel: "leitura" | "membro", telas: ("financeiro.pagar" | "financeiro.receber")[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] });

test("cobrança da ficha: criar e alterar só com a ação em Contas a receber", () => {
  assert.deepEqual(acoesDasCobrancas(com("membro", ["financeiro.receber"])), { criar: true, editar: true });
  assert.deepEqual(acoesDasCobrancas(com("leitura", ["financeiro.receber"])), { criar: false, editar: false });
  assert.deepEqual(acoesDasCobrancas(com("membro", ["financeiro.pagar"])), { criar: false, editar: false });
  assert.deepEqual(acoesDasCobrancas(undefined), { criar: false, editar: false });
});
