import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum";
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

describe("Relatórios salvos: excluir e duplicar não pedem motivo (Entrega 7)", () => {
  it("DELETE só leva o id: sem corpo, sem motivo, resposta 204; quem apaga (autor ou gerência) é decidido pelo banco", async () => {
    // O manipulador só recebe o id e quem apaga; não há parâmetro de corpo (`@Body`) nem de consulta.
    const argumentos = Reflect.getMetadata("__routeArguments__", RelatoriosSalvosController, "apagar") as Record<string, unknown>;
    const tipos = Object.keys(argumentos).map((chave) => Number(chave.split(":")[0]));
    expect(tipos).not.toContain(RouteParamtypes.BODY);
    expect(tipos).not.toContain(RouteParamtypes.QUERY);
    expect(Reflect.getMetadata("__httpCode__", RelatoriosSalvosController.prototype.apagar)).toBe(204);
    const chamadas: unknown[][] = [];
    const controller = new RelatoriosSalvosController({ apagar: async (...args: unknown[]) => { chamadas.push(args); } } as never);
    await expect(controller.apagar("id-do-relatorio", { id: "u" } as never)).resolves.toBeUndefined();
    expect(chamadas).toEqual([["id-do-relatorio", { id: "u" }]]);
  });

  it("duplicar é criar com os mesmos dados: o contrato de criação aceita a definição do relatório salvo com outro nome", async () => {
    const { criarRelatorioSchema } = await import("@plugga/shared");
    const original = { nome: "Resultado de dezembro", modelo: "categorias", filtros: { base: "vencimento" }, periodo: { atalho: "mes" } };
    const copia = criarRelatorioSchema.parse({ ...original, nome: "Cópia de Resultado de dezembro" });
    expect(copia).toEqual({ especie: "relatorio", nome: "Cópia de Resultado de dezembro", modelo: "categorias", filtros: { base: "vencimento" }, periodo: { atalho: "mes" } });
  });
});
