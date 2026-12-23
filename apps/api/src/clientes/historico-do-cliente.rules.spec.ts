import { describe, expect, it } from "vitest";

import { LIMITE_DO_HISTORICO, montarHistoricoDoCliente, type FontesDoHistorico } from "./historico-do-cliente.rules";

const ANA = { id: "00000000-0000-4000-8000-000000000001", name: "Ana" };
const BRUNO = { id: "00000000-0000-4000-8000-000000000002", name: "Bruno" };
const id = (n: number) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;
const d = (iso: string) => new Date(`${iso}Z`);
const vazio: FontesDoHistorico = { contratos: [], propostas: [], atividades: [] };

describe("montarHistoricoDoCliente", () => {
  it("sem registros, sem eventos", () => {
    expect(montarHistoricoDoCliente(vazio)).toEqual([]);
  });

  it("contrato vira criado, assinado e encerrado, só com as datas que existem", () => {
    const eventos = montarHistoricoDoCliente({ ...vazio, contratos: [{ id: id(1), createdAt: d("2026-10-01T10:00:00"), signedAt: d("2026-10-05T10:00:00"), closedAt: null, owner: ANA }] });
    expect(eventos.map((e) => [e.kind, e.title, e.author?.name])).toEqual([
      ["contrato_assinado", "Contrato assinado", "Ana"],
      ["contrato_criado", "Contrato criado", "Ana"],
    ]);
    const encerrado = montarHistoricoDoCliente({ ...vazio, contratos: [{ id: id(1), createdAt: d("2026-10-01T10:00:00"), signedAt: null, closedAt: d("2026-11-01T10:00:00"), owner: null }] });
    expect(encerrado[0]).toMatchObject({ kind: "contrato_encerrado", source: "contrato", entityId: id(1), dealId: null, author: null });
  });

  it("proposta vira criada e uma geração por versão, ligada ao negócio e sem autor", () => {
    const eventos = montarHistoricoDoCliente({
      ...vazio,
      propostas: [{ id: id(2), code: "PROP-0007-01", dealId: id(9), createdAt: d("2026-10-02T09:00:00"), versions: [{ version: 1, createdAt: d("2026-10-02T09:30:00") }, { version: 2, createdAt: d("2026-10-03T09:30:00") }] }],
    });
    expect(eventos.map((e) => e.title)).toEqual(["Proposta PROP-0007-01 gerada (versão 2)", "Proposta PROP-0007-01 gerada", "Proposta PROP-0007-01 criada"]);
    expect(eventos.every((e) => e.dealId === id(9) && e.author === null && e.source === "proposta")).toBe(true);
  });

  it("atividade vira criada e uma conclusão por rodada concluída, cada uma com o seu autor", () => {
    const eventos = montarHistoricoDoCliente({
      ...vazio,
      atividades: [{ id: id(3), title: "Ligar para o financeiro", dealId: null, createdAt: d("2026-10-04T08:00:00"), creator: ANA, completions: [{ roundId: id(31), completedAt: d("2026-10-06T08:00:00"), completedBy: BRUNO }] }],
    });
    expect(eventos.map((e) => [e.kind, e.title, e.author?.name])).toEqual([
      ["atividade_concluida", "Atividade concluída: Ligar para o financeiro", "Bruno"],
      ["atividade_criada", "Atividade criada: Ligar para o financeiro", "Ana"],
    ]);
  });

  it("mistura as fontes do mais recente ao mais antigo, com desempate estável pelo id", () => {
    const mesmaHora = d("2026-10-10T12:00:00");
    const fontes: FontesDoHistorico = {
      contratos: [{ id: id(1), createdAt: mesmaHora, signedAt: null, closedAt: null, owner: null }],
      propostas: [{ id: id(2), code: "PROP-0009-01", dealId: id(9), createdAt: mesmaHora, versions: [] }],
      atividades: [{ id: id(3), title: "Visita", dealId: null, createdAt: d("2026-10-11T12:00:00"), creator: null, completions: [] }],
    };
    const primeira = montarHistoricoDoCliente(fontes).map((e) => e.id);
    expect(primeira).toEqual([`atividade:${id(3)}:criada`, `contrato:${id(1)}:criado`, `proposta:${id(2)}:criada`]);
    expect(montarHistoricoDoCliente({ ...fontes, contratos: [...fontes.contratos] }).map((e) => e.id)).toEqual(primeira);
  });

  it("guarda só os mais recentes quando passa do teto", () => {
    const contratos = Array.from({ length: LIMITE_DO_HISTORICO + 20 }, (_, i) => ({ id: id(i + 1), createdAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000), signedAt: null, closedAt: null, owner: null }));
    const eventos = montarHistoricoDoCliente({ ...vazio, contratos });
    expect(eventos).toHaveLength(LIMITE_DO_HISTORICO);
    expect(eventos[0]!.entityId).toBe(id(LIMITE_DO_HISTORICO + 20));
  });
});
