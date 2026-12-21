import { createLeadSegmentRequestSchema, listLeadSegmentsResponseSchema } from "@plugga/shared";
import { describe, expect, it } from "vitest";

describe("contrato do catálogo de segmentos", () => {
  it("apara o nome e recusa vazio, mais de 150 caracteres e campos extras", () => {
    expect(createLeadSegmentRequestSchema.parse({ name: "  Agronegócio  " }).name).toBe("Agronegócio");
    for (const name of ["", "   ", "x".repeat(151)]) expect(createLeadSegmentRequestSchema.safeParse({ name }).success, name).toBe(false);
    expect(createLeadSegmentRequestSchema.safeParse({}).success).toBe(false);
    expect(createLeadSegmentRequestSchema.safeParse({ name: "Varejo", companyId: "waze" }).success).toBe(false);
  });

  it("a lista vazia é válida: não existe segmento padrão", () => {
    expect(listLeadSegmentsResponseSchema.parse({ segments: [], canConfigure: false })).toEqual({ segments: [], canConfigure: false });
  });
});
