import { bulkDealsActionSchema, createDealRequestSchema, loseDealRequestSchema, moveDealStageRequestSchema, reopenDealRequestSchema } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { criteriosDeDuplicidade, etapaDaCopia, foraDe, hojeNoFuso, problemaDaPerda, problemaDaReabertura, problemaDaRestauracao, problemaDoArquivamento, problemaDoRetorno, tituloDaCopia } from "./negocios.rules";

const ID = "00000000-0000-4000-8000-000000000001";

describe("perda do negócio", () => {
  const hoje = "2026-10-19";

  it("sem motivo, não perde", () => {
    expect(problemaDaPerda(null, null, hoje)?.campo).toBe("lossReasonId");
  });

  it("a data de revisita é opcional, mesmo no motivo que a sugere, mas não pode estar no passado", () => {
    expect(problemaDaPerda({ asksRevisitDate: true }, null, hoje)).toBeNull();
    expect(problemaDaPerda({ asksRevisitDate: true }, undefined, hoje)).toBeNull();
    expect(problemaDaPerda({ asksRevisitDate: true }, "2026-10-18", hoje)?.campo).toBe("revisitOn");
    expect(problemaDaPerda({ asksRevisitDate: true }, "2026-10-18", hoje)?.problema).toMatch(/passado/);
    expect(problemaDaPerda({ asksRevisitDate: true }, "2027-01-10", hoje)).toBeNull();
    expect(problemaDaPerda({ asksRevisitDate: false }, "2026-10-18", hoje)?.campo).toBe("revisitOn");
  });

  it("motivo comum perde sem data", () => {
    expect(problemaDaPerda({ asksRevisitDate: false }, null, hoje)).toBeNull();
  });

  it("o contrato exige o motivo", () => {
    expect(loseDealRequestSchema.safeParse({}).success).toBe(false);
    expect(loseDealRequestSchema.parse({ lossReasonId: ID, revisitOn: "" }).revisitOn).toBeNull();
  });
});

describe("hoje no fuso da operação", () => {
  it("conta o dia em Manaus, não em UTC", () => {
    // 02h UTC de 20/10 ainda é 22h de 19/10 em Manaus (UTC-4).
    expect(hojeNoFuso(new Date("2026-10-20T02:00:00Z"))).toBe("2026-10-19");
  });
});

describe("contrato de criação do negócio", () => {
  const valido = {
    pipelineId: ID,
    stageId: ID,
    clientId: ID,
    ownerId: ID,
    title: "Galpão logístico — 150 kWp",
    lead: { personType: "pj" as const, name: "Lead de teste", phone: "92999990000" },
  };

  it("valor e previsão em branco viram nulos; listas começam vazias", () => {
    const negocio = createDealRequestSchema.parse({ ...valido, value: "", expectedCloseDate: "" });
    expect(negocio.value).toBeNull();
    expect(negocio.expectedCloseDate).toBeNull();
    expect(negocio.tagIds).toEqual([]);
  });

  it("recusa data inexistente e valor com mais de duas casas", () => {
    expect(createDealRequestSchema.safeParse({ ...valido, expectedCloseDate: "2026-02-30" }).success).toBe(false);
    expect(createDealRequestSchema.safeParse({ ...valido, value: "10.555" }).success).toBe(false);
    expect(createDealRequestSchema.safeParse({ ...valido, value: "620000.00", expectedCloseDate: "2026-12-15" }).success).toBe(true);
  });

  it("aponta ids fora do permitido", () => {
    expect(foraDe(["a", "b"], ["a"])).toEqual(["b"]);
  });
});

describe("arquivar, restaurar e duplicar negócio", () => {
  it("arquiva qualquer situação, mas não duas vezes", () => {
    expect(problemaDoArquivamento({ archivedAt: null })).toBeNull();
    expect(problemaDoArquivamento({ archivedAt: new Date() })).toMatch(/já está arquivado/);
  });

  it("restaura só arquivado e só em pipeline ativo", () => {
    expect(problemaDaRestauracao({ archivedAt: new Date() }, false)).toBeNull();
    expect(problemaDaRestauracao({ archivedAt: null }, false)).toMatch(/não está arquivado/);
    expect(problemaDaRestauracao({ archivedAt: new Date() }, true)).toMatch(/Reative o pipeline/);
  });

  it("título da cópia respeita o limite de 120 caracteres", () => {
    expect(tituloDaCopia("Usina 75 kWp")).toBe("Usina 75 kWp (cópia)");
    const longo = tituloDaCopia("x".repeat(120));
    expect(longo).toHaveLength(120);
    expect(longo.endsWith(" (cópia)")).toBe(true);
  });

  it("copia na mesma etapa; no Solar entra pela primeira", () => {
    const etapas = [{ id: "a" }, { id: "b" }];
    expect(etapaDaCopia(etapas, "b", false)).toBe("b");
    expect(etapaDaCopia(etapas, "b", true)).toBe("a");
  });
});

describe("reabertura do negócio", () => {
  it("reabre ganho e perdido; aberto, arquivado e pipeline arquivado não", () => {
    expect(problemaDaReabertura({ archivedAt: null, status: "won" }, false)).toBeNull();
    expect(problemaDaReabertura({ archivedAt: null, status: "lost" }, false)).toBeNull();
    expect(problemaDaReabertura({ archivedAt: null, status: "open" }, false)).toMatch(/já está aberto/);
    expect(problemaDaReabertura({ archivedAt: new Date(), status: "lost" }, false)).toMatch(/arquivado/);
    expect(problemaDaReabertura({ archivedAt: null, status: "lost" }, true)).toMatch(/pipeline/);
  });

  it("o contrato aceita corpo vazio, etapa, responsável e motivo opcional", () => {
    expect(reopenDealRequestSchema.safeParse({}).success).toBe(true);
    expect(reopenDealRequestSchema.parse({ stageId: ID, ownerId: ID, note: "  Cliente voltou  ", version: 3 })).toMatchObject({ note: "Cliente voltou", version: 3 });
    expect(reopenDealRequestSchema.parse({ note: "" }).note).toBeNull();
    expect(reopenDealRequestSchema.safeParse({ note: "x".repeat(501) }).success).toBe(false);
    expect(reopenDealRequestSchema.safeParse({ stageId: "nao-e-uuid" }).success).toBe(false);
    expect(reopenDealRequestSchema.safeParse({ status: "open" }).success).toBe(false);
  });
});

describe("retorno de etapa", () => {
  it("voltar para uma etapa anterior exige o motivo; avançar, reordenar e o processo Solar não", () => {
    expect(problemaDoRetorno(3, 1, null, "quadro")?.campo).toBe("note");
    expect(problemaDoRetorno(3, 1, undefined, "api")?.campo).toBe("note");
    expect(problemaDoRetorno(3, 1, "   ", "ficha")?.campo).toBe("note");
    expect(problemaDoRetorno(3, 1, "Cliente pediu nova visita", "quadro")).toBeNull();
    expect(problemaDoRetorno(1, 3, null, "quadro")).toBeNull();
    expect(problemaDoRetorno(2, 2, null, "quadro")).toBeNull();
    expect(problemaDoRetorno(3, 1, null, "processo")).toBeNull();
  });

  it("o contrato aceita o motivo ao mover e no lote, limpa vazio e limita o tamanho", () => {
    expect(moveDealStageRequestSchema.parse({ stageId: ID, note: "  Voltou  " }).note).toBe("Voltou");
    expect(moveDealStageRequestSchema.parse({ stageId: ID, note: "" }).note).toBeNull();
    expect(moveDealStageRequestSchema.safeParse({ stageId: ID, note: "x".repeat(2001) }).success).toBe(false);
    expect(bulkDealsActionSchema.safeParse({ type: "stage", stageId: ID, note: "Voltou" }).success).toBe(true);
    expect(bulkDealsActionSchema.safeParse({ type: "stage", stageId: ID }).success).toBe(true);
  });
});

describe("possível duplicidade", () => {
  it("tira máscara e maiúsculas e ignora o que está incompleto", () => {
    expect(criteriosDeDuplicidade({ email: "  Maria@Exemplo.COM ", phone: "(92) 99999-0000", document: "123.456.789-09" })).toEqual({
      email: "maria@exemplo.com", telefones: ["92999990000", "5592999990000"], documento: "12345678909",
    });
    expect(criteriosDeDuplicidade({ email: "maria@", phone: "9299", document: "123.456" })).toEqual({ email: null, telefones: [], documento: null });
    expect(criteriosDeDuplicidade({})).toEqual({ email: null, telefones: [], documento: null });
  });

  it("o telefone casa com e sem o 55 do Brasil, e o CNPJ vale como documento", () => {
    expect(criteriosDeDuplicidade({ phone: "+55 92 99999-0000" }).telefones.sort()).toEqual(["5592999990000", "92999990000"]);
    expect(criteriosDeDuplicidade({ phone: "9232220000" }).telefones.sort()).toEqual(["559232220000", "9232220000"]);
    expect(criteriosDeDuplicidade({ document: "12.345.678/0001-95" }).documento).toBe("12345678000195");
  });
});
