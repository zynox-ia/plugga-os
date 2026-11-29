import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import type { Acesso, Tela } from "@plugga/shared";

import { podeAbrirPagina } from "../app/lib/acesso-paginas.ts";

// O menu monta ao carregar o módulo: o ambiente é fixado ANTES de importar (como nos testes de navegação).
const ambienteDoProcesso = process.env as Record<string, string | undefined>;
const nodeEnvAnterior = ambienteDoProcesso.NODE_ENV;
ambienteDoProcesso.NODE_ENV = "test";
after(() => {
  if (nodeEnvAnterior === undefined) delete ambienteDoProcesso.NODE_ENV;
  else ambienteDoProcesso.NODE_ENV = nodeEnvAnterior;
});
const { navGroupsForAccess } = await import("../app/lib/navigation.ts");

const ROTA = "/financeiro/notas-fiscais";
const com = (...telas: Tela[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] });
const fiscal = com("financeiro.fiscal");
const producao = { NODE_ENV: "production" };

describe("a tela de Notas fiscais é real: só a tela Fiscal a controla (PLU-361, PLU-365)", () => {
  it("em qualquer NODE_ENV, inclusive produção sem variável, a rota abre para quem tem a tela Fiscal", () => {
    for (const ambiente of [producao, { NODE_ENV: "development" }, { NODE_ENV: "test" }, {}]) {
      for (const caminho of [ROTA, `${ROTA}/`, "/financeiro/Notas-Fiscais"]) {
        assert.equal(podeAbrirPagina(fiscal, caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
      }
    }
  });

  it("sem a tela Fiscal, não abre: nem com outra tela do Financeiro, nem sem departamento", () => {
    for (const acesso of [com("financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.relatorios"), com(), { plataforma: null, departamentos: [] } as Acesso]) {
      assert.equal(podeAbrirPagina(acesso, ROTA, producao), false);
    }
  });

  it("o item do menu só aparece a quem tem a tela Fiscal", () => {
    const itensDe = (acesso: Acesso) => navGroupsForAccess(acesso).find((g) => g.label === "Financeiro")?.items.filter((i) => i.id === ROTA) ?? [];
    assert.ok(itensDe(fiscal).some((i) => !i.disabled));
    assert.equal(itensDe(com("financeiro.pagar", "financeiro.relatorios")).filter((i) => !i.disabled).length, 0);
  });
});
