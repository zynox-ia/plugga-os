import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Acesso } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { AcessoGuard } from "../core/auth/acesso.guard";
import { RelatoriosSalvosController } from "./relatorios-salvos.controller";

type Metodo = "listar" | "obter" | "criar" | "editar" | "apagar";
const METODOS: readonly Metodo[] = ["listar", "obter", "criar", "editar", "apagar"];

const contexto = (metodo: Metodo, acesso: Acesso | undefined): ExecutionContext =>
  ({
    getHandler: () => RelatoriosSalvosController.prototype[metodo],
    getClass: () => RelatoriosSalvosController,
    switchToHttp: () => ({ getRequest: () => ({ authPrincipal: acesso ? { id: "u", kind: "user", acesso } : undefined }) }),
  }) as unknown as ExecutionContext;

const guard = new AcessoGuard(new Reflector());
const financeiro = (telas: string[], nivel: "membro" | "gerente" = "membro"): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] }) as Acesso;
const passa = (metodo: Metodo, acesso: Acesso | undefined): boolean => {
  try {
    return guard.canActivate(contexto(metodo, acesso));
  } catch (erro) {
    if (erro instanceof ForbiddenException) return false;
    throw erro;
  }
};

describe("Relatórios salvos: o acesso à rota (PLU-360)", () => {
  it("abre com a tela Relatórios, em toda rota (listar, abrir, criar, editar e apagar); o admin passa", () => {
    for (const metodo of METODOS) {
      expect(passa(metodo, financeiro(["financeiro.relatorios"])), metodo).toBe(true);
      expect(passa(metodo, financeiro(["financeiro.relatorios"], "gerente")), metodo).toBe(true);
      expect(passa(metodo, { plataforma: "admin", departamentos: [] }), metodo).toBe(true);
    }
  });

  it("outras telas do Financeiro (mesmo da gerência), outro departamento e sessão sem acesso levam 403", () => {
    for (const metodo of METODOS) {
      expect(passa(metodo, financeiro(["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.centro-de-custo"])), metodo).toBe(false);
      expect(passa(metodo, financeiro(["financeiro.pagar", "financeiro.receber"], "gerente")), metodo).toBe(false);
      expect(passa(metodo, financeiro([])), metodo).toBe(false);
      expect(passa(metodo, { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }), metodo).toBe(false);
      expect(passa(metodo, { plataforma: null, departamentos: [] }), metodo).toBe(false);
    }
  });
});
