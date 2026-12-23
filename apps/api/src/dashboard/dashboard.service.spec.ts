import { Prisma } from "@prisma/client";
import { telasPorDepartamento, type Acesso, type Dashboard, type Departamento, type NivelDeDepartamento } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import type { AuthPrincipal } from "../core/auth/auth.types";
import { DashboardService } from "./dashboard.service";

const zero = new Prisma.Decimal(0);

function montar() {
  const repositorio = {
    faturamento: vi.fn().mockResolvedValue({ porMes: new Map([["2026-12", new Prisma.Decimal("100.00")]]), previsto: new Prisma.Decimal("50.00") }),
    comercial: vi.fn().mockResolvedValue({ vendasNoMes: new Prisma.Decimal(300), fechadosNoMes: 2, ganhosComValor: 2, perdidosNoMes: 6, pipelineAberto: zero, leadsNoMes: 4, metaDoTrimestre: zero, realizadoNoTrimestre: zero }),
    operacao: vi.fn().mockResolvedValue({ concluidas: [], equipesEmCampo: 0, semana: [] }),
    ordens: vi.fn().mockResolvedValue({ emAberto: 0, atrasadas: 0, emCampoHoje: 0 }),
    compras: vi.fn().mockResolvedValue({ pedidos: 3, valor: zero, vencidos: 1, emAprovacao: 2 }),
  };
  const financeiro = {
    resumo: vi.fn().mockResolvedValue({
      resumo: {
        ate: "2026-12-31", aReceber: { valor: "10.00", quantidade: 1 }, aPagar: { valor: "5.00", quantidade: 1, paraAprovar: 1 }, saldoProjetado: { valor: "5.00" },
        vencidos: { valor: "0.00", quantidadeAReceber: 0, quantidadeAPagar: 0 },
      },
    }),
  };
  const tarefas = { contarDoDia: vi.fn().mockResolvedValue({ atrasadas: 2, concluidasHoje: 1, totalDeHoje: 3 }) };
  const servico = new DashboardService(repositorio as never, financeiro as never, tarefas as never, () => new Date("2026-12-23T15:00:00Z"));
  return { servico, repositorio, financeiro, tarefas };
}

const da = (departamento: Departamento, nivel: NivelDeDepartamento): Acesso => ({ plataforma: null, departamentos: [{ departamento, nivel, telas: [...telasPorDepartamento[departamento]] }] });
const pessoa = (acesso: Acesso) => ({ id: "u", kind: "user", acesso }) as unknown as AuthPrincipal;
const estados = (d: Dashboard) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "hoje").map(([k, v]) => [k, (v as { estado: string }).estado]));
const tudoNegado = { faturamento: "sem_acesso", comercial: "sem_acesso", operacao: "sem_acesso", contas: "sem_acesso", tarefas: "sem_acesso", ordens: "sem_acesso", compras: "sem_acesso", decisoes: "sem_acesso" };

describe("Dashboard por perfil", () => {
  it("o admin recebe todos os blocos", async () => {
    const { servico, tarefas } = montar();
    const d = await servico.obter(pessoa({ plataforma: "admin", departamentos: [] }));
    expect(Object.values(estados(d))).toEqual(Array(8).fill("ok"));
    expect(tarefas.contarDoDia).toHaveBeenCalledTimes(3);
    expect(d.faturamento).toMatchObject({ dados: { realizado: "100.00", projecao: "150.00", meta: null, ebitda: null } });
    expect(d.comercial).toMatchObject({ dados: { conversaoNoMes: 25, ticketMedio: "150.00", percentualDaMetaDoTrimestre: null } });
    expect(d.operacao).toMatchObject({ dados: { slaMedioEmDias: null, percentualDeRetrabalho: null } });
    expect(d.tarefas).toMatchObject({ dados: { concluidasHoje: 3, totalDeHoje: 9 } });
  });

  it.each(["gerente", "membro"] as const)("o %s do Financeiro recebe o Financeiro e Compras (que ele aprova e paga), e o resto nem é consultado", async (nivel) => {
    const { servico, repositorio, tarefas } = montar();
    const d = await servico.obter(pessoa(da("financeiro", nivel)));
    expect(estados(d)).toEqual({ ...tudoNegado, faturamento: "ok", contas: "ok", tarefas: "ok", compras: "ok", decisoes: "ok" });
    expect(d.decisoes).toMatchObject({ dados: { faturas: 1, compras: 2 } });
    expect(tarefas.contarDoDia.mock.calls.map((c) => c[0])).toEqual(["financeiro"]);
    for (const consulta of [repositorio.comercial, repositorio.operacao, repositorio.ordens]) expect(consulta).not.toHaveBeenCalled();
  });

  it("quem é de Compras só recebe compras e decisões", async () => {
    const { servico, financeiro, repositorio } = montar();
    const d = await servico.obter(pessoa(da("suprimentos", "membro")));
    expect(estados(d)).toEqual({ ...tudoNegado, compras: "ok", decisoes: "ok" });
    expect(d.decisoes).toMatchObject({ dados: { faturas: null, compras: 2 } });
    expect(financeiro.resumo).not.toHaveBeenCalled();
    expect(repositorio.faturamento).not.toHaveBeenCalled();
  });

  it("o Técnico recebe operação, ordens e as tarefas da Engenharia", async () => {
    const { servico, financeiro, repositorio } = montar();
    const d = await servico.obter(pessoa(da("engenharia-obras", "membro")));
    expect(estados(d)).toEqual({ ...tudoNegado, operacao: "ok", ordens: "ok", tarefas: "ok" });
    expect(financeiro.resumo).not.toHaveBeenCalled();
    expect(repositorio.compras).not.toHaveBeenCalled();
  });

  it("a falha de um bloco não derruba os outros", async () => {
    const { servico, repositorio } = montar();
    repositorio.compras.mockRejectedValue(new Error("banco"));
    const d = await servico.obter(pessoa({ plataforma: "admin", departamentos: [] }));
    expect(estados(d)).toMatchObject({ compras: "erro", decisoes: "erro", contas: "ok", ordens: "ok" });
  });
});
