import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Acesso } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { AcessoGuard } from "../core/auth/acesso.guard";
import { RelatoriosExportacaoController } from "./relatorios-exportacao.controller";

type Metodo = "exportarSalvo" | "exportar";
const METODOS: readonly Metodo[] = ["exportarSalvo", "exportar"];

const contexto = (metodo: Metodo, acesso: Acesso | undefined): ExecutionContext =>
  ({
    getHandler: () => RelatoriosExportacaoController.prototype[metodo],
    getClass: () => RelatoriosExportacaoController,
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

describe("Relatórios: o acesso às rotas de exportação (PLU-360, R5)", () => {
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
      expect(passa(metodo, { plataforma: null, departamentos: [] }), metodo).toBe(false);
    }
  });
});

describe("Relatórios: a exportação por definição leva o nome do relatório (PLU-360, rev.)", () => {
  it("repassa a definição, o formato e o nome ao serviço, e o arquivo sai como anexo sem cache", async () => {
    const chamadas: unknown[][] = [];
    const servico = { exportar: async (...args: unknown[]) => { chamadas.push(args); return { nome: "relatorio_x.csv", tipo: "text/csv", conteudo: Buffer.from("a") }; } };
    const cabecalhos: Record<string, string> = {};
    const res = { status: () => res, setHeader: (k: string, v: string) => { cabecalhos[k] = v; }, end: () => undefined };
    const definicao = { modelo: "categorias", filtros: {}, periodo: { de: "2026-11-01", ate: "2026-11-30" } };
    const controller = new RelatoriosExportacaoController(servico as never);
    await controller.exportar({ formato: "csv", nome: "Fechamento", definicao } as never, undefined, res as never);
    // O hoje da ficha (o que o resultado devolveu) segue até o serviço; sem ele, o serviço usa o do relógio.
    await controller.exportar({ formato: "csv", nome: "Fechamento", definicao } as never, "2026-11-30", res as never);
    expect(chamadas).toEqual([
      [definicao, "csv", "Fechamento", undefined, { pagina: undefined }],
      [definicao, "csv", "Fechamento", "2026-11-30", { pagina: undefined }],
    ]);
    expect(cabecalhos["Cache-Control"]).toBe("no-store");
  });

  it("o formato da página (só no PDF) segue até o serviço, no relatório salvo e no avulso", async () => {
    const chamadas: { metodo: string; args: unknown[] }[] = [];
    const arquivo = { nome: "relatorio_x.pdf", tipo: "application/pdf", conteudo: Buffer.from("a") };
    const servico = {
      exportar: async (...args: unknown[]) => { chamadas.push({ metodo: "exportar", args }); return arquivo; },
      exportarSalvo: async (...args: unknown[]) => { chamadas.push({ metodo: "exportarSalvo", args }); return arquivo; },
    };
    const res = { status: () => res, setHeader: () => undefined, end: () => undefined };
    const controller = new RelatoriosExportacaoController(servico as never);
    const definicao = { modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } };
    await controller.exportarSalvo("id", { formato: "pdf", pagina: "a4" }, res as never);
    await controller.exportar({ formato: "pdf", pagina: "apresentacao", definicao } as never, undefined, res as never);
    expect(chamadas).toEqual([
      { metodo: "exportarSalvo", args: ["id", "pdf", "a4"] },
      { metodo: "exportar", args: [definicao, "pdf", undefined, undefined, { pagina: "apresentacao" }] },
    ]);
  });
});
