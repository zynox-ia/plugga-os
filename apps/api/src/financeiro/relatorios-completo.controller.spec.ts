import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Acesso } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { AcessoGuard } from "../core/auth/acesso.guard";
import { RelatoriosCompletoController } from "./relatorios-completo.controller";

type Metodo = "doSalvo" | "completo";
const METODOS: readonly Metodo[] = ["doSalvo", "completo"];

const contexto = (metodo: Metodo, acesso: Acesso | undefined): ExecutionContext =>
  ({
    getHandler: () => RelatoriosCompletoController.prototype[metodo],
    getClass: () => RelatoriosCompletoController,
    switchToHttp: () => ({ getRequest: () => ({ authPrincipal: acesso ? { id: "u", kind: "user", acesso } : undefined }) }),
  }) as unknown as ExecutionContext;

const guard = new AcessoGuard(new Reflector());
const financeiro = (telas: string[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] }) as Acesso;
const passa = (metodo: Metodo, acesso: Acesso | undefined): boolean => {
  try {
    return guard.canActivate(contexto(metodo, acesso));
  } catch (erro) {
    if (erro instanceof ForbiddenException) return false;
    throw erro;
  }
};

describe("Relatórios: o acesso às rotas do relatório completo (Entrega 7)", () => {
  it("só abre com a tela Relatórios, mesmo sem Contas a pagar nem a receber; o admin passa", () => {
    for (const metodo of METODOS) {
      expect(passa(metodo, financeiro(["financeiro.relatorios"])), metodo).toBe(true);
      expect(passa(metodo, { plataforma: "admin", departamentos: [] }), metodo).toBe(true);
    }
  });

  it("outras telas do Financeiro, outro departamento e sessão sem acesso levam 403", () => {
    for (const metodo of METODOS) {
      expect(passa(metodo, financeiro(["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.centro-de-custo"])), metodo).toBe(false);
      expect(passa(metodo, financeiro([])), metodo).toBe(false);
      expect(passa(metodo, { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }), metodo).toBe(false);
      expect(passa(metodo, undefined), metodo).toBe(false);
    }
  });
});

describe("Relatórios: o completo repassa o formato da página, o nome e o hoje da ficha (Entrega 7)", () => {
  it("do relatório salvo e do avulso", async () => {
    const chamadas: { metodo: string; args: unknown[] }[] = [];
    const servico = {
      doSalvo: async (...args: unknown[]) => { chamadas.push({ metodo: "doSalvo", args }); return { paginas: [] }; },
      completo: async (...args: unknown[]) => { chamadas.push({ metodo: "completo", args }); return { paginas: [] }; },
    };
    const controller = new RelatoriosCompletoController(servico as never);
    const definicao = { modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } };
    await controller.doSalvo("id", { pagina: "a4" });
    await controller.doSalvo("id", {});
    await controller.completo({ definicao, nome: "Fechamento", pagina: "apresentacao" } as never, "2026-12-20");
    expect(chamadas).toEqual([
      { metodo: "doSalvo", args: ["id", "a4"] },
      { metodo: "doSalvo", args: ["id", undefined] },
      { metodo: "completo", args: [definicao, { pagina: "apresentacao", nome: "Fechamento", hoje: "2026-12-20" }] },
    ]);
  });
});
