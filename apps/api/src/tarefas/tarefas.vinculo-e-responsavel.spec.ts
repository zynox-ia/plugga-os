import type { Acesso } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import type { PrismaTarefasRepository } from "./prisma-tarefas.repository";
import { TarefasService } from "./tarefas.service";
import { problemaDaTrocaDeResponsavel, vinculoDoAtalho, type AgregadosDosAtalhos } from "./tarefas.rules";

const P = "6f1c2a3b-0000-4000-8000-000000000011";
const O1 = "6f1c2a3b-0000-4000-8000-000000000021";
const O2 = "6f1c2a3b-0000-4000-8000-000000000022";
const principal = (nivel: "leitura" | "membro" | "gerente", telas: string[] = ["financeiro.pagar"]): AuthPrincipal =>
  ({ id: "6f1c2a3b-0000-4000-8000-000000000099", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] } as unknown as Acesso }) as unknown as AuthPrincipal;

/** Duas empresas, as duas pontas dos lançamentos e a conciliação. */
const AGREGADOS: AgregadosDosAtalhos = {
  lancamentos: [
    { empresa: "plugga", tipo: "entrada", quantidade: 12, centavos: 6_968_500 },
    { empresa: "plugga", tipo: "saida", quantidade: 3, centavos: 150_000 },
    { empresa: "waze", tipo: "entrada", quantidade: 5, centavos: 1_000_000 },
    { empresa: "waze", tipo: "saida", quantidade: 2, centavos: 99_950 },
  ],
  conciliacao: [{ empresa: "plugga", quantidade: 7 }, { empresa: "waze", quantidade: 4 }],
};
const TUDO = { saidas: true, entradas: true, conciliacao: true };

describe("o chip do card: o que o atalho abre, contado na hora", () => {
  it("respeita a empresa da tarefa; 'ambas' soma as duas", () => {
    expect(vinculoDoAtalho("lancamentos", "plugga", AGREGADOS, TUDO)).toEqual({ quantidade: 15, valor: "71185.00" });
    expect(vinculoDoAtalho("lancamentos", "waze", AGREGADOS, TUDO)).toEqual({ quantidade: 7, valor: "10999.50" });
    expect(vinculoDoAtalho("lancamentos", "ambas", AGREGADOS, TUDO)).toEqual({ quantidade: 22, valor: "82184.50" });
    expect(vinculoDoAtalho("conciliacao", "waze", AGREGADOS, TUDO)).toEqual({ quantidade: 4, valor: null });
    expect(vinculoDoAtalho("conciliacao", "ambas", AGREGADOS, TUDO)).toEqual({ quantidade: 11, valor: null });
  });

  it("respeita o que a pessoa alcança: só a ponta dela entra, e sem acesso não há número", () => {
    expect(vinculoDoAtalho("lancamentos", "plugga", AGREGADOS, { ...TUDO, saidas: false })).toEqual({ quantidade: 12, valor: "69685.00" });
    expect(vinculoDoAtalho("lancamentos", "plugga", AGREGADOS, { ...TUDO, entradas: false })).toEqual({ quantidade: 3, valor: "1500.00" });
    expect(vinculoDoAtalho("lancamentos", "plugga", AGREGADOS, { saidas: false, entradas: false, conciliacao: true })).toBeNull();
    expect(vinculoDoAtalho("conciliacao", "plugga", AGREGADOS, { ...TUDO, conciliacao: false })).toBeNull();
  });

  it("atalho sem contagem possível ou sem atalho: nulo", () => {
    expect(vinculoDoAtalho("usinas", "plugga", AGREGADOS, TUDO)).toBeNull();
    expect(vinculoDoAtalho(null, "plugga", AGREGADOS, TUDO)).toBeNull();
  });

  it("nada em aberto devolve zero, não nulo", () => {
    expect(vinculoDoAtalho("lancamentos", "plugga", { lancamentos: [], conciliacao: [] }, TUDO)).toEqual({ quantidade: 0, valor: "0.00" });
  });
});

describe("trocar o responsável em lote", () => {
  it("a tarefa encerrada e a pessoa que já é a substituta travam a troca", () => {
    expect(problemaDaTrocaDeResponsavel(P, [{ titulo: "A", substitutoId: null, encerrada: false }])).toBeNull();
    expect(problemaDaTrocaDeResponsavel(P, [{ titulo: "A", substitutoId: null, encerrada: true }])).toMatch(/encerrada/);
    expect(problemaDaTrocaDeResponsavel(P, [{ titulo: "A", substitutoId: null, encerrada: false }, { titulo: "B", substitutoId: P, encerrada: false }])).toMatch(/substituta de "B"/);
  });

  function montar() {
    const repositorio = { trocarResponsavel: vi.fn(async () => 2) };
    const service = new TarefasService(repositorio as unknown as PrismaTarefasRepository, {} as ArmazenamentoDeDocumentos, () => new Date("2026-12-21T15:00:00Z"));
    return { repositorio, service };
  }

  it("quem pode criar tarefas troca, e o serviço devolve quantas tarefas mudaram", async () => {
    const { repositorio, service } = montar();
    await expect(service.trocarResponsavel("financeiro", [O1, O2], P, principal("membro"))).resolves.toEqual({ tarefasAlteradas: 2 });
    expect(repositorio.trocarResponsavel).toHaveBeenCalledWith("financeiro", [O1, O2], P, expect.anything());
  });

  it("só leitura é recusada, sem tocar no repositório", async () => {
    const { repositorio, service } = montar();
    await expect(service.trocarResponsavel("financeiro", [O1], P, principal("leitura"))).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.trocarResponsavel).not.toHaveBeenCalled();
  });

  it("quem é de outro departamento é recusado", async () => {
    const { repositorio, service } = montar();
    const fora = { id: "x", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] } } as unknown as AuthPrincipal;
    await expect(service.trocarResponsavel("financeiro", [O1], P, fora)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.trocarResponsavel).not.toHaveBeenCalled();
  });
});
