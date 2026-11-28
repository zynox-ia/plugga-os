import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import type { Acesso, Tela } from "@plugga/shared";

import { fechadaPeloPortaoDoFinanceiro, podeAbrirPagina } from "../app/lib/acesso-paginas.ts";

// O menu monta ao carregar o módulo: o ambiente é fixado ANTES de importar (o portão do Financeiro aberto, como nos testes de navegação).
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
const daCi = { NODE_ENV: "production", NEXT_PUBLIC_FINANCEIRO_HABILITADO: "true" };

describe("a tela de Notas fiscais é real: só o portão do Financeiro e a tela Fiscal a controlam (PLU-361)", () => {
  it("com o Financeiro ligado (a CI, o build de produção com a variável) e em qualquer NODE_ENV, a rota abre para quem tem a tela Fiscal", () => {
    for (const ambiente of [daCi, { NODE_ENV: "development", NEXT_PUBLIC_FINANCEIRO_HABILITADO: "true" }, { NODE_ENV: "test" }]) {
      for (const caminho of [ROTA, `${ROTA}/`, "/financeiro/Notas-Fiscais"]) {
        assert.equal(fechadaPeloPortaoDoFinanceiro(caminho, ambiente), false, `${JSON.stringify(ambiente)} ${caminho}`);
      }
      assert.equal(podeAbrirPagina(fiscal, ROTA, ambiente), true, JSON.stringify(ambiente));
    }
  });

  it("sem a tela Fiscal, não abre: nem com outra tela do Financeiro, nem sem departamento", () => {
    for (const acesso of [com("financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.relatorios"), com(), { plataforma: null, departamentos: [] } as Acesso]) {
      assert.equal(podeAbrirPagina(acesso, ROTA, daCi), false);
    }
  });

  it("com o Financeiro desligado (produção sem a variável), a rota e as variações do caminho continuam fechadas (404 do middleware)", () => {
    for (const ambiente of [{ NODE_ENV: "production" }, {}]) {
      for (const caminho of [ROTA, `${ROTA}/`, "/financeiro/Notas-Fiscais", "/financeiro//notas-fiscais", "/financeiro/%6Eotas-fiscais"]) {
        assert.equal(fechadaPeloPortaoDoFinanceiro(caminho, ambiente), true, `${JSON.stringify(ambiente)} ${caminho}`);
        assert.equal(podeAbrirPagina(fiscal, caminho, ambiente), false, `${JSON.stringify(ambiente)} ${caminho}`);
      }
    }
    assert.equal(fechadaPeloPortaoDoFinanceiro("/financeiro/notas-fiscais-de-verdade", daCi), false);
  });

  it("o item do menu só aparece a quem tem a tela Fiscal", () => {
    const itensDe = (acesso: Acesso) => navGroupsForAccess(acesso).find((g) => g.label === "Financeiro")?.items.filter((i) => i.id === ROTA) ?? [];
    assert.ok(itensDe(fiscal).some((i) => !i.disabled));
    assert.equal(itensDe(com("financeiro.pagar", "financeiro.relatorios")).filter((i) => !i.disabled).length, 0);
  });
});
