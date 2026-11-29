import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Acesso } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { AcessoGuard } from "../core/auth/acesso.guard";
import { CentroDeCustoController } from "./centro-de-custo.controller";

const contexto = (metodo: "listar" | "obter", acesso: Acesso | undefined): ExecutionContext =>
  ({
    getHandler: () => CentroDeCustoController.prototype[metodo],
    getClass: () => CentroDeCustoController,
    switchToHttp: () => ({ getRequest: () => ({ authPrincipal: acesso ? { id: "u", kind: "user", acesso } : undefined }) }),
  }) as unknown as ExecutionContext;

const guard = new AcessoGuard(new Reflector());
const financeiro = (telas: string[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] }) as Acesso;
const passa = (metodo: "listar" | "obter", acesso: Acesso | undefined): boolean => {
  try {
    return guard.canActivate(contexto(metodo, acesso));
  } catch (erro) {
    if (erro instanceof ForbiddenException) return false;
    throw erro;
  }
};

describe("Centro de custo: o acesso à rota (PLU-362)", () => {
  it("só abre com a tela Centro de custo, na lista e na ficha; o admin passa", () => {
    for (const metodo of ["listar", "obter"] as const) {
      expect(passa(metodo, financeiro(["financeiro.centro-de-custo"])), metodo).toBe(true);
      expect(passa(metodo, { plataforma: "admin", departamentos: [] }), metodo).toBe(true);
    }
  });

  it("outras telas do Financeiro, outro departamento e sessão sem acesso levam 403, não a lista", () => {
    for (const metodo of ["listar", "obter"] as const) {
      expect(passa(metodo, financeiro(["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.relatorios"])), metodo).toBe(false);
      expect(passa(metodo, financeiro([])), metodo).toBe(false);
      expect(passa(metodo, { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }), metodo).toBe(false);
      expect(passa(metodo, { plataforma: null, departamentos: [] }), metodo).toBe(false);
    }
  });
});
