import assert from "node:assert/strict";
import { it } from "node:test";

import type { Deal } from "@plugga/shared";

import { aplicarFiltrosDoFunil, FILTROS_DO_FUNIL_INICIAIS, filtrosDoFunilAtivos, origensDosNegocios } from "../app/lib/filtros-do-funil.ts";

const negocio = (id: string, parcial: { owner?: string; stage?: string; origin?: string | null; tags?: string[]; createdAt?: string }) => ({
  id,
  owner: { id: parcial.owner ?? "u1", name: "Pessoa" },
  stageId: parcial.stage ?? "e1",
  lead: { origin: parcial.origin ?? null },
  tags: (parcial.tags ?? []).map((tag) => ({ id: tag, name: tag, color: "#00AF88" })),
  createdAt: parcial.createdAt ?? "2026-12-10T15:00:00.000Z",
}) as unknown as Deal;

const todos = [
  negocio("a", { owner: "u1", stage: "e1", origin: "Indicação", tags: ["t1"], createdAt: "2026-12-01T15:00:00.000Z" }),
  negocio("b", { owner: "u2", stage: "e2", origin: "Site", tags: ["t2"], createdAt: "2026-12-15T15:00:00.000Z" }),
  negocio("c", { owner: "u1", stage: "e2", origin: " Indicação ", createdAt: "2026-12-31T15:00:00.000Z" }),
];
const ids = (lista: Deal[]) => lista.map((n) => n.id);

it("sem filtros devolve todos e conta zero filtros ativos", () => {
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, FILTROS_DO_FUNIL_INICIAIS)), ["a", "b", "c"]);
  assert.equal(filtrosDoFunilAtivos(FILTROS_DO_FUNIL_INICIAIS), 0);
});

it("combina responsável, origem, etapa e etiqueta", () => {
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, responsavel: "u1" })), ["a", "c"]);
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, origem: "Indicação" })), ["a", "c"]);
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, responsavel: "u1", etapa: "e2" })), ["c"]);
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, etiqueta: "t2" })), ["b"]);
});

it("filtra o período pela data de chegada, incluindo os dois extremos", () => {
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, desde: "2026-12-01", ate: "2026-12-15" })), ["a", "b"]);
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, desde: "2026-12-16" })), ["c"]);
  assert.deepEqual(ids(aplicarFiltrosDoFunil(todos, { ...FILTROS_DO_FUNIL_INICIAIS, ate: "2026-11-30" })), []);
});

it("lista as origens sem repetir, aparadas e em ordem", () => {
  assert.deepEqual(origensDosNegocios(todos), ["Indicação", "Site"]);
});
