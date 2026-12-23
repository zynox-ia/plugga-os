import assert from "node:assert/strict";
import { test } from "node:test";
import { rascunhoProjetoSolarVazio } from "../app/lib/projetos-solares-lead.ts";
import { validarQualificacaoSolar } from "../app/lib/qualificacao-solar.ts";

test("qualificação exige conta além de instalação, consumo e UC", () => {
  const dados = { ...rascunhoProjetoSolarVazio(), installationType: "residential" as const, averageConsumptionKwh: "500", consumerUnit: "123" };
  assert.ok(validarQualificacaoSolar(dados).energyBillDocumentIds);
  assert.deepEqual(validarQualificacaoSolar({ ...dados, energyBillDocumentIds: ["550e8400-e29b-41d4-a716-446655440000"] }), {});
});

test("qualificação mantém as validações do projeto", () => {
  const erros = validarQualificacaoSolar(rascunhoProjetoSolarVazio());
  assert.ok(erros.installationType);
  assert.ok(erros.averageConsumptionKwh);
  assert.ok(erros.consumerUnit);
  assert.ok(erros.energyBillDocumentIds);
});
