import assert from "node:assert/strict";
import { test } from "node:test";

import { edicaoDoPerfilSchema } from "@plugga/shared";

import { corpoDoPerfil, FUSO_AUTOMATICO, itensDoPerfil, opcoesDeFuso, problemasDoPerfil } from "../app/lib/perfil.ts";

const rascunho = { name: "Ana Lima", celular: "", cargo: "", fusoHorario: null };

test("celular é opcional, mas pela metade é recusado; nome é obrigatório", () => {
  assert.deepEqual(problemasDoPerfil(rascunho), {});
  assert.deepEqual(problemasDoPerfil({ ...rascunho, celular: "(92) 98123-4567" }), {});
  assert.ok(problemasDoPerfil({ ...rascunho, celular: "(92) 98" }).celular);
  assert.ok(problemasDoPerfil({ ...rascunho, name: "   " }).name);
});

test("o corpo leva só dígitos, vazio vira nulo, e o contrato aceita", () => {
  const corpo = corpoDoPerfil({ name: " Ana Lima ", celular: "(92) 98123-4567", cargo: "  ", fusoHorario: "America/Sao_Paulo" });
  assert.deepEqual(corpo, { name: "Ana Lima", celular: "92981234567", cargo: null, fusoHorario: "America/Sao_Paulo" });
  assert.deepEqual(edicaoDoPerfilSchema.parse(corpo), corpo);
});

test("o contrato recusa e-mail, fuso fora da lista e celular incompleto", () => {
  const base = { name: "Ana", celular: null, cargo: null, fusoHorario: null };
  assert.equal(edicaoDoPerfilSchema.safeParse({ ...base, email: "outra@example.com" }).success, false);
  assert.equal(edicaoDoPerfilSchema.safeParse({ ...base, fusoHorario: "Europe/Lisbon" }).success, false);
  assert.equal(edicaoDoPerfilSchema.safeParse({ ...base, celular: "9298" }).success, false);
});

test("progresso: quatro itens, e só função e celular podem faltar", () => {
  assert.deepEqual(itensDoPerfil({ celular: null, cargo: "Comercial" }).filter((i) => !i.feito).map((i) => i.campo), ["celular"]);
  assert.equal(itensDoPerfil({ celular: "92981234567", cargo: "Comercial" }).every((i) => i.feito), true);
});

test("o menu do fuso abre com o automático e diz qual foi detectado", () => {
  assert.deepEqual(opcoesDeFuso("America/Sao_Paulo")[0], { value: FUSO_AUTOMATICO, label: "Automático · (GMT-03:00) Brasília" });
});
