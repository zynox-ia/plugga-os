import assert from "node:assert/strict";
import { it } from "node:test";
import { criarVisitaSolarSchema } from "../dist/visita-solar.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = { requestId: id(1), version: 1, proposalId: id(2), projectId: id(3), tecnicoId: id(4), data: "2027-01-15", horario: "14:30", local: "Rua Exemplo, 1", contato: "Pessoa de contato" };

it("aceita uma solicitação identificada de visita vinculada ao projeto e à proposta", () => {
  assert.equal(criarVisitaSolarSchema.parse(base).projectId, id(3));
});

it("recusa identificação, data, horário e versão inválidos", () => {
  for (const dados of [{ ...base, requestId: "x" }, { ...base, version: 0 }, { ...base, data: "2027-02-30" }, { ...base, horario: "25:00" }]) {
    assert.equal(criarVisitaSolarSchema.safeParse(dados).success, false);
  }
});
