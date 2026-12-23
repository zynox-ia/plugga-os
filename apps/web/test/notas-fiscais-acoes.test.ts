import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NotaFiscal as NotaDaApi } from "@plugga/shared";

import { camposDaNota, MOTIVO_DA_EXCLUSAO, MOTIVO_DO_CANCELAMENTO_MAX, problemaDoMotivo, proximaNotaAposExcluir } from "../app/lib/notas-fiscais-acoes.ts";
import { notaDaApi } from "../app/lib/notas-fiscais.ts";

const CONTRAPARTE = "5f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const LANCAMENTO = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const daApi = (parcial: Partial<NotaDaApi> = {}): NotaDaApi => ({
  id: "8f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: "1287", serie: null, chaveDeAcesso: null, emitidaEm: "2026-11-25", valor: "12500.00",
  contraparte: { id: CONTRAPARTE, nome: "Condomínio Residencial Alameda", papel: "cliente", cidade: "Manaus", uf: "AM" },
  lancamento: { id: LANCAMENTO, codigo: "CR-0912", descricao: "Gestão de energia", valor: "12500.00", vencimento: "2026-12-05", etapa: "nf_emitida", cancelado: false, categoria: "Consultoria" },
  arquivo: { nome: "NF-1287.pdf", formato: "pdf", tamanho: 2048 },
  estado: "viva",
  registrada: { em: "2026-11-26T14:00:00.000Z", por: { id: "9f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", nome: "Marina Costa" } },
  cancelada: null,
  pode: { corrigir: true, cancelar: true, excluir: true },
  ...parcial,
});

describe("editar a nota fiscal", () => {
  it("os campos do formulário saem da nota, com o id do lançamento e o arquivo", () => {
    const campos = camposDaNota(notaDaApi(daApi()));
    assert.equal(campos.numero, "1287");
    assert.equal(campos.lancamento, LANCAMENTO);
    assert.equal(campos.contraparteId, CONTRAPARTE);
    assert.equal(campos.empresa, "plugga");
    assert.equal(campos.arquivo?.nome, "NF-1287.pdf");
    assert.equal(camposDaNota(notaDaApi(daApi({ lancamento: null, arquivo: null }))).lancamento, "");
    assert.equal(camposDaNota(notaDaApi(daApi({ arquivo: null }))).arquivo, null);
  });
});

describe("o motivo do cancelamento e o da correção", () => {
  it("é obrigatório (sem espaços soltos) e tem o limite da API", () => {
    assert.equal(MOTIVO_DO_CANCELAMENTO_MAX, 500);
    assert.equal(problemaDoMotivo("", "cancelamento"), "Informe o motivo do cancelamento.");
    assert.equal(problemaDoMotivo("    ", "cancelamento"), "Informe o motivo do cancelamento.");
    assert.equal(problemaDoMotivo("  ", "correção"), "Informe o motivo da correção.");
    assert.equal(problemaDoMotivo("x".repeat(501), "cancelamento"), "O motivo passa de 500 caracteres.");
    assert.equal(problemaDoMotivo(` ${"x".repeat(500)} `, "cancelamento"), null);
    assert.equal(problemaDoMotivo("Emitida em duplicidade", "cancelamento"), null);
  });

  it("a exclusão guarda um motivo fixo que a API aceita", () => {
    assert.equal(problemaDoMotivo(MOTIVO_DA_EXCLUSAO, "cancelamento"), null);
  });
});

describe("excluir a nota fiscal", () => {
  it("depois de excluir, o foco vai para a nota seguinte da lista, ou para a anterior se era a última", () => {
    const ids = ["a", "b", "c"];
    assert.equal(proximaNotaAposExcluir(ids, "a"), "b");
    assert.equal(proximaNotaAposExcluir(ids, "b"), "c");
    assert.equal(proximaNotaAposExcluir(ids, "c"), "b");
    assert.equal(proximaNotaAposExcluir(["a"], "a"), null);
    assert.equal(proximaNotaAposExcluir(ids, "z"), null);
  });
});
