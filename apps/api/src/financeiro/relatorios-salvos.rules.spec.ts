import type { RelatorioSalvo } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { camposAlterados, dataDoDia, paraRelatorioSalvo, periodoParaColunas } from "./relatorios-salvos.rules";

const ID = "11111111-1111-4111-8111-111111111111";
const AUTOR = "22222222-2222-4222-8222-222222222222";
const CONTA = "33333333-3333-4333-8333-333333333333";
const OUTRA = "44444444-4444-4444-8444-444444444444";

const salvo = (extra: Partial<RelatorioSalvo> = {}): RelatorioSalvo => ({
  id: ID, especie: "relatorio", nome: "Fechamento", modelo: "categorias", filtros: { empresa: ["plugga"], conta: [CONTA, OUTRA] }, periodo: { atalho: "mes" },
  autor: { id: AUTOR, nome: "Ana" }, createdAt: "2037-04-02T14:00:00.000Z", updatedAt: "2037-04-02T14:00:00.000Z", ...extra,
});

describe("relatórios salvos: regras", () => {
  it("o período vira o atalho OU as duas datas (meia-noite UTC, sem fuso) e volta igual", () => {
    expect(periodoParaColunas({ atalho: "anterior" })).toEqual({ atalho: "anterior", de: null, ate: null });
    expect(periodoParaColunas({ de: "2037-03-01", ate: "2037-03-31" })).toEqual({ atalho: null, de: dataDoDia("2037-03-01"), ate: dataDoDia("2037-03-31") });
    const linha = { id: ID, criadoPorId: AUTOR, especie: "modelo", nome: "M", modelo: "fluxo", filtros: {}, createdAt: new Date("2037-04-02T14:00:00Z"), updatedAt: new Date("2037-04-03T14:00:00Z") };
    expect(paraRelatorioSalvo({ ...linha, atalho: "ano", de: null, ate: null }, "Ana").periodo).toEqual({ atalho: "ano" });
    expect(paraRelatorioSalvo({ ...linha, atalho: null, de: dataDoDia("2037-03-01"), ate: dataDoDia("2037-03-31") }, "Ana")).toMatchObject({
      periodo: { de: "2037-03-01", ate: "2037-03-31" }, especie: "modelo", autor: { id: AUTOR, nome: "Ana" }, updatedAt: "2037-04-03T14:00:00.000Z",
    });
  });

  it("uma linha que o contrato recusa (modelo com filtro que não é dele, período quebrado) não sai da API", () => {
    const linha = { id: ID, criadoPorId: AUTOR, especie: "relatorio", nome: "M", createdAt: new Date(), updatedAt: new Date() };
    expect(() => paraRelatorioSalvo({ ...linha, modelo: "impostos", filtros: { base: "vencimento" }, atalho: "mes", de: null, ate: null }, "Ana")).toThrow();
    expect(() => paraRelatorioSalvo({ ...linha, modelo: "categorias", filtros: {}, atalho: null, de: null, ate: null }, "Ana")).toThrow();
  });

  it("o que mudou na edição são só nomes de campos; a ordem das listas não conta", () => {
    const base = { nome: "Fechamento", modelo: "categorias" as const, filtros: { empresa: ["plugga" as const], conta: [OUTRA, CONTA] }, periodo: { atalho: "mes" as const } };
    expect(camposAlterados(salvo(), base)).toEqual([]);
    expect(camposAlterados(salvo(), { ...base, nome: "Outro" })).toEqual(["nome"]);
    expect(camposAlterados(salvo(), { ...base, periodo: { de: "2037-01-01", ate: "2037-01-31" } })).toEqual(["periodo"]);
    expect(camposAlterados(salvo(), { ...base, modelo: "fluxo", filtros: { empresa: ["plugga" as const], conta: [CONTA, OUTRA], tipo: "saida" as const } })).toEqual(["modelo", "filtros.tipo"]);
    expect(camposAlterados(salvo(), { ...base, filtros: { conta: [CONTA] } })).toEqual(["filtros.conta", "filtros.empresa"]);
  });
});
