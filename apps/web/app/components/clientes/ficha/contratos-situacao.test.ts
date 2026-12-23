import assert from "node:assert/strict";
import { test } from "node:test";

import type { ContractSummary } from "@plugga/shared";

import { paraTela, podeExcluirContrato, resumoDosContratos, somaDosContratos, valorDoContrato } from "./contratos-situacao.ts";

const contrato = (dados: Partial<ContractSummary>) => paraTela({ code: "CT-0001", title: null, value: null, valuePeriod: null, status: "ativo", ...dados } as ContractSummary);

test("a ficha lê código, título e valor com os nomes da API", () => {
  const tela = contrato({ code: "CT-0018", title: "Usina solar", value: "186400.00", valuePeriod: "unico" });
  assert.deepEqual([tela.codigo, tela.titulo, tela.valor], ["CT-0018", "Usina solar", 186400]);
  assert.equal(valorDoContrato(tela), "R$ 186.400,00");
});

test("valor mostra o período e, sem dado, um traço", () => {
  assert.equal(valorDoContrato(contrato({ value: "4800.00", valuePeriod: "anual" })), "R$ 4.800,00/ano");
  assert.equal(valorDoContrato(contrato({ value: "400.00", valuePeriod: "mensal" })), "R$ 400,00/mês");
  assert.equal(valorDoContrato(contrato({ valuePeriod: "mensal" })), "—");
});

test("a soma só aparece quando todos os contratos têm valor", () => {
  const comValor = [contrato({ value: "186400.00" }), contrato({ value: "4800.00", status: "encerrado" })];
  assert.equal(somaDosContratos(comValor), 191200);
  assert.equal(resumoDosContratos(comValor), "2 contratos · 1 vigente · R$ 191.200,00");
  assert.equal(somaDosContratos([...comValor, contrato({})]), null);
  assert.equal(somaDosContratos([]), null);
});

test("excluir contrato: só rascunho, e só para quem tem a permissão", () => {
  assert.equal(podeExcluirContrato({ status: "rascunho" }, { excluir: true }), true);
  assert.equal(podeExcluirContrato({ status: "rascunho" }, { excluir: false }), false);
  assert.equal(podeExcluirContrato({ status: "aguardando_assinatura" }, { excluir: true }), false);
  assert.equal(podeExcluirContrato({ status: "ativo" }, { excluir: true }), false);
});
