import assert from "node:assert/strict";
import { it } from "node:test";
import type { LeadSolarProject } from "@plugga/shared";
import { nomeDoProjeto } from "../app/components/pipelines/propostas-projetos-contrato.ts";

const projeto = { installationType: "rural", consumerUnit: "999945789" } as LeadSolarProject;

it("o cartão mostra o nome do projeto quando a API tem um", () => {
  assert.equal(nomeDoProjeto({ ...projeto, name: "Usina no telhado · Blocos A e B" }), "Usina no telhado · Blocos A e B");
});

it("sem nome, o cartão mostra o tipo de instalação e a UC principal", () => {
  for (const name of [undefined, null, "  "]) assert.equal(nomeDoProjeto({ ...projeto, name }), "Rural · UC 999945789");
});
