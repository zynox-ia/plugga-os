import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checklistVisitaSolarSchema, concluirVisitaSolarSchema } from "../dist/checklist-visita-solar.js";

describe("checklist da visita Solar", () => {
  const completo = { estrutura: "Telhado metálico", area: "260 m²", padraoEntrada: "Conferido", sombreamento: "Sem restrições" };
  it("exige constatação em cada um dos quatro itens", () => {
    assert.equal(checklistVisitaSolarSchema.safeParse(completo).success, true);
    for (const campo of Object.keys(completo)) assert.equal(checklistVisitaSolarSchema.safeParse({ ...completo, [campo]: "  " }).success, false);
  });
  it("rejeita campos inesperados e descrições excessivas", () => {
    assert.equal(checklistVisitaSolarSchema.safeParse({ ...completo, outro: "sem vínculo" }).success, false);
    assert.equal(checklistVisitaSolarSchema.safeParse({ ...completo, estrutura: "x".repeat(501) }).success, false);
  });
});

describe("resultado da visita Solar", () => {
  it("permite confirmar o escopo sem exigir assinaturas", () => {
    assert.equal(concluirVisitaSolarSchema.safeParse({ resultado: "escopo_confirmado" }).success, true);
  });
  it("exige alteração e justificativa quando o escopo muda", () => {
    assert.equal(concluirVisitaSolarSchema.safeParse({ resultado: "escopo_alterado", alteracao: "Kit e preço", justificativa: "Readequação da cobertura" }).success, true);
    assert.equal(concluirVisitaSolarSchema.safeParse({ resultado: "escopo_alterado", alteracao: "Kit", justificativa: " " }).success, false);
    assert.equal(concluirVisitaSolarSchema.safeParse({ resultado: "escopo_confirmado", justificativa: "não se aplica" }).success, false);
  });
});
