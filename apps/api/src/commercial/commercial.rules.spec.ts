import { EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import { describe, expect, it } from "vitest";

import {
  assertContractCanActivate,
  assertContractCanBeDeleted,
  assertContractCloseReason,
  assertContractHasOwnerAndNextAction,
  assertContractTransitionAllowed,
  assertOpportunityHasOwnerAndNextAction,
  assertOpportunityOpen,
  contratoCombinaComBusca,
  contratoDentroDoPeriodo,
} from "./commercial.rules";

describe("assertOpportunityOpen", () => {
  it("allows an open opportunity", () => {
    expect(() => assertOpportunityOpen("aberta")).not.toThrow();
  });

  it.each(["ganha", "perdida", "revisitar"] as const)("rejects a decided opportunity (%s)", (status) => {
    expect(() => assertOpportunityOpen(status)).toThrow(EstadoInvalido);
  });
});

describe("assertOpportunityHasOwnerAndNextAction", () => {
  it("passes when both are set", () => {
    expect(() => assertOpportunityHasOwnerAndNextAction("owner-1", new Date())).not.toThrow();
  });

  it("blocks when the owner is missing", () => {
    expect(() => assertOpportunityHasOwnerAndNextAction(null, new Date())).toThrow(RequisicaoInvalida);
  });

  it("blocks when the next action is missing", () => {
    expect(() => assertOpportunityHasOwnerAndNextAction("owner-1", null)).toThrow(RequisicaoInvalida);
  });

  it("blocks when both are missing", () => {
    expect(() => assertOpportunityHasOwnerAndNextAction(null, null)).toThrow(RequisicaoInvalida);
  });
});

describe("assertContractTransitionAllowed", () => {
  it("allows advancing exactly one step in the sequence", () => {
    expect(() => assertContractTransitionAllowed("rascunho", "revisao_interna")).not.toThrow();
    expect(() => assertContractTransitionAllowed("revisao_interna", "aguardando_assinatura")).not.toThrow();
    expect(() => assertContractTransitionAllowed("aguardando_assinatura", "ativo")).not.toThrow();
    expect(() => assertContractTransitionAllowed("ativo", "vencendo")).not.toThrow();
    expect(() => assertContractTransitionAllowed("vencendo", "encerrado")).not.toThrow();
  });

  it.each(["ativo", "vencendo"] as const)("permite encerrar direto de %s, sem passar pelos intermediários", (status) => {
    expect(() => assertContractTransitionAllowed(status, "encerrado")).not.toThrow();
  });

  it.each(["rascunho", "revisao_interna", "aguardando_assinatura"] as const)(
    "recusa encerrar contrato %s, que ainda não vigorou",
    (status) => {
      expect(() => assertContractTransitionAllowed(status, "encerrado")).toThrow(EstadoInvalido);
    },
  );

  it("sugere excluir quando o contrato é rascunho", () => {
    expect(() => assertContractTransitionAllowed("rascunho", "encerrado")).toThrow(/se exclui/);
  });

  it("allows re-submitting the same status (e.g. to only update owner/next action)", () => {
    expect(() => assertContractTransitionAllowed("revisao_interna", "revisao_interna")).not.toThrow();
  });

  it("blocks skipping a state", () => {
    expect(() => assertContractTransitionAllowed("rascunho", "ativo")).toThrow(EstadoInvalido);
  });

  it("blocks moving backward", () => {
    expect(() => assertContractTransitionAllowed("ativo", "rascunho")).toThrow(EstadoInvalido);
  });

  it("blocks any transition once encerrado", () => {
    expect(() => assertContractTransitionAllowed("encerrado", "vencendo")).toThrow(EstadoInvalido);
  });

  it("blocks re-submitting encerrado — a closed contract cannot have its dates rewritten", () => {
    expect(() => assertContractTransitionAllowed("encerrado", "encerrado")).toThrow(EstadoInvalido);
  });
});

describe("assertContractCloseReason", () => {
  it("encerrar aceita o motivo e também a falta dele", () => {
    expect(() => assertContractCloseReason("encerrado", undefined)).not.toThrow();
    expect(() => assertContractCloseReason("encerrado", null)).not.toThrow();
    expect(() => assertContractCloseReason("encerrado", "   ")).not.toThrow();
    expect(() => assertContractCloseReason("encerrado", "Fim da vigência sem renovação")).not.toThrow();
  });

  it("recusa motivo fora do encerramento", () => {
    expect(() => assertContractCloseReason("vencendo", "Qualquer motivo")).toThrow(RequisicaoInvalida);
    expect(() => assertContractCloseReason("vencendo", undefined)).not.toThrow();
  });
});

describe("assertContractCanBeDeleted", () => {
  it("permite excluir contrato em rascunho", () => {
    expect(() => assertContractCanBeDeleted("rascunho")).not.toThrow();
  });

  it.each(["revisao_interna", "aguardando_assinatura", "ativo", "vencendo", "encerrado"] as const)(
    "recusa excluir contrato %s — só rascunho se exclui",
    (status) => {
      expect(() => assertContractCanBeDeleted(status)).toThrow(EstadoInvalido);
    },
  );
});

describe("assertContractCanActivate", () => {
  it("allows activation when signed", () => {
    expect(() => assertContractCanActivate(new Date())).not.toThrow();
  });

  it("blocks activation without a signature — never assume signed", () => {
    expect(() => assertContractCanActivate(null)).toThrow(EstadoInvalido);
  });
});

describe("assertContractHasOwnerAndNextAction", () => {
  it("does not require owner/next action for a draft", () => {
    expect(() => assertContractHasOwnerAndNextAction("rascunho", null, null)).not.toThrow();
  });

  it("does not require owner/next action once encerrado", () => {
    expect(() => assertContractHasOwnerAndNextAction("encerrado", null, null)).not.toThrow();
  });

  it.each(["revisao_interna", "aguardando_assinatura", "ativo", "vencendo"] as const)(
    "requires owner and next action while %s",
    (status) => {
      expect(() => assertContractHasOwnerAndNextAction(status, null, new Date())).toThrow(RequisicaoInvalida);
      expect(() => assertContractHasOwnerAndNextAction(status, "owner-1", null)).toThrow(RequisicaoInvalida);
      expect(() => assertContractHasOwnerAndNextAction(status, "owner-1", new Date())).not.toThrow();
    },
  );
});

describe("contratoDentroDoPeriodo", () => {
  const assinado = { signedAt: "2026-12-10T12:00:00.000Z", createdAt: "2026-01-05T12:00:00.000Z" };
  const rascunho = { signedAt: null, createdAt: "2026-12-18T12:00:00.000Z" };

  it("usa a assinatura como referência; sem assinatura, a criação", () => {
    expect(contratoDentroDoPeriodo(assinado, "2026-12-01T00:00:00.000Z")).toBe(true);
    expect(contratoDentroDoPeriodo(assinado, "2026-12-11T00:00:00.000Z")).toBe(false);
    expect(contratoDentroDoPeriodo(rascunho, "2026-12-11T00:00:00.000Z")).toBe(true);
    expect(contratoDentroDoPeriodo(rascunho, undefined, "2026-12-17T00:00:00.000Z")).toBe(false);
  });

  it("limites são inclusivos e a ausência deles não restringe", () => {
    expect(contratoDentroDoPeriodo(assinado, "2026-12-10T12:00:00.000Z", "2026-12-10T12:00:00.000Z")).toBe(true);
    expect(contratoDentroDoPeriodo(assinado)).toBe(true);
  });
});

describe("contratoCombinaComBusca", () => {
  const contrato = { title: "Usina Solar · 75 kWp", code: "CT-0018", clientName: "Frigorífico São João" };

  it("casa título, código e cliente sem diferenciar acento nem caixa", () => {
    for (const termo of ["usina solar", "ct-0018", "0018", "frigorifico", "SÃO JOAO"]) {
      expect(contratoCombinaComBusca(contrato, termo)).toBe(true);
    }
    expect(contratoCombinaComBusca(contrato, "shopping")).toBe(false);
  });

  it("termo vazio não restringe, e contrato sem título ainda é achado pelo código", () => {
    expect(contratoCombinaComBusca(contrato, "  ")).toBe(true);
    expect(contratoCombinaComBusca({ ...contrato, title: null }, "ct-0018")).toBe(true);
  });
});
