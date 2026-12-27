import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  acaoDoLancamentoCorpoSchema,
  acaoDoLancamentoSchema,
  lancamentoSchema,
  acoesDoLancamento,
  colunaDaEtapa,
  criarCobrancaSchema,
  criarContaAPagarSchema,
  editarLancamentoSchema,
  lancamentoResumoSchema,
  opcoesDoFinanceiroSchema,
  etapasDeEntrada,
  etapasDeLancamento,
  etapasDeSaida,
  listarLancamentosQuerySchema,
  quadroFinanceiroQuerySchema,
} from "../dist/financeiro.js";

const UUID = "00000000-0000-0000-0000-0000000000f1";
const CONTA = { empresa: "plugga", fornecedorId: UUID, categoriaId: UUID, contaCorrenteId: UUID, descricao: "Aluguel", valor: "6500.00", vencimento: "2026-11-10", forma: "boleto" };

describe("contrato do Financeiro", () => {
  it("toda etapa dos dois tipos está na lista geral e tem coluna no quadro", () => {
    assert.deepEqual([...new Set([...etapasDeSaida, ...etapasDeEntrada])].sort(), [...etapasDeLancamento].sort());
    for (const etapa of etapasDeLancamento) assert.ok(colunaDaEtapa[etapa]);
  });

  it("a lista de ações tem todas as ações da união", () => {
    const daUniao = acaoDoLancamentoSchema.options.map((opcao) => opcao.shape.acao.value).sort();
    assert.deepEqual([...acoesDoLancamento].sort(), daUniao);
  });

  it("nova conta: valor positivo, dia que existe e nada fora do contrato", () => {
    assert.equal(criarContaAPagarSchema.safeParse(CONTA).success, true);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, valor: "0" }).success, false);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, vencimento: "2026-02-30" }).success, false);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, etapa: "aprovada" }).success, false);
    assert.equal(criarContaAPagarSchema.parse({ ...CONTA, observacao: "  " }).observacao, null);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, valor: "999999999999.99" }).success, true);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, valor: "1000000000000.00" }).success, false);
    assert.equal(criarContaAPagarSchema.safeParse({ ...CONTA, valor: "000000000000010.00" }).success, true);
  });

  it("editar não aceita empresa nem valor", () => {
    assert.equal(editarLancamentoSchema.safeParse({ empresa: "waze" }).success, false);
    assert.equal(editarLancamentoSchema.safeParse({ valor: "1.00" }).success, false);
  });

  it("recusar exige o motivo; cancelar o aceita sem ele", () => {
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "recusar" }).success, false);
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "recusar", motivo: "  " }).success, false);
    assert.deepEqual(acaoDoLancamentoSchema.parse({ acao: "recusar", motivo: " Duplicada " }), { acao: "recusar", motivo: "Duplicada" });
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "cancelar" }).success, true);
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "recusar", motivo: "x", extra: 1 }).success, false);
  });

  it("cancelar e corrigir valor exigem motivo", () => {
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "cancelar", motivo: " " }).success, false);
    assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "corrigir_valor", valor: "10.00" }).success, false);
  });

  it("lista: tipo todos por padrão; o quadro não aceita situação", () => {
    assert.equal(listarLancamentosQuerySchema.parse({}).tipo, "todos");
    assert.equal(listarLancamentosQuerySchema.safeParse({ situacao: "pagas" }).success, false);
    assert.equal(quadroFinanceiroQuerySchema.safeParse({ situacao: "pagar" }).success, false);
    assert.equal(listarLancamentosQuerySchema.safeParse({ situacao: "cancelado", vencimento: "7" }).success, false);
    assert.equal(listarLancamentosQuerySchema.safeParse({ situacao: "cancelado" }).success, true);
  });
});

describe("registrar a NF pela ficha da cobrança (PLU-361)", () => {
  it("aceita só o número, e o resto da nota vem do lançamento (emissão e valor) ou do padrão", () => {
    const acao = acaoDoLancamentoSchema.parse({ acao: "registrar_nf", numero: "000.410" });
    assert.deepEqual(acao, { acao: "registrar_nf", numero: "410" });
  });
  it("aceita emissão, valor, modelo, série e chave, normalizados como na nota", () => {
    const acao = acaoDoLancamentoSchema.parse({ acao: "registrar_nf", numero: "410", emitidaEm: "2026-11-20", valor: "2640.00", modelo: "nfse", serie: "001", chaveDeAcesso: "1".repeat(44) });
    assert.deepEqual(acao, { acao: "registrar_nf", numero: "410", emitidaEm: "2026-11-20", valor: "2640.00", modelo: "nfse", serie: "1", chaveDeAcesso: "1".repeat(44) });
  });
  it("o número é o da nota (só algarismos, até 9): texto livre como NFS-e 2026/410 não vale mais", () => {
    for (const numero of ["NFS-e 7", "2026/000410", "", "1234567890", "0"]) assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "registrar_nf", numero }).success, false, numero);
  });
  it("recusa valor zero, data inexistente, modelo desconhecido e campo a mais", () => {
    for (const extra of [{ valor: "0" }, { emitidaEm: "2026-02-30" }, { modelo: "cupom" }, { empresa: "waze" }]) {
      assert.equal(acaoDoLancamentoSchema.safeParse({ acao: "registrar_nf", numero: "1", ...extra }).success, false, JSON.stringify(extra));
    }
  });
});

describe("a NF na ficha do lançamento (PLU-361)", () => {
  it("o detalhe diz se a NF é uma nota do cadastro ou um registro anterior a ele", () => {
    const campo = lancamentoSchema.shape.nf;
    const registrada = { por: null, em: "2026-11-20T14:00:00.000Z" };
    assert.equal(campo.safeParse({ numero: "410", notaId: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", legado: false, registrada }).success, true);
    assert.equal(campo.safeParse({ numero: "NFS-e 7", notaId: null, legado: true, registrada }).success, true);
    assert.equal(campo.safeParse(null).success, true);
    assert.equal(campo.safeParse({ numero: "410", registrada }).success, false, "sem notaId e legado");
  });
});

describe("a NF com o arquivo na mesma requisição da ação (PLU-361)", () => {
  it("o corpo JSON de sempre continua valendo para toda ação", () => {
    const estorno = { acao: "estornar_pagamento", motivo: "Data errada", pagamentoVisto: "versao" };
    assert.deepEqual(acaoDoLancamentoCorpoSchema.parse(estorno), estorno);
    assert.equal(acaoDoLancamentoCorpoSchema.safeParse({ acao: "aprovar", dados: JSON.stringify(estorno) }).success, false);
    assert.deepEqual(acaoDoLancamentoCorpoSchema.parse({ acao: "aprovar" }), { acao: "aprovar" });
    assert.deepEqual(acaoDoLancamentoCorpoSchema.parse({ acao: "registrar_nf", numero: "410" }), { acao: "registrar_nf", numero: "410" });
  });
  it("no multipart, `dados` é o JSON da ação, em texto, e sai validado e normalizado", () => {
    const acao = acaoDoLancamentoCorpoSchema.parse({ dados: JSON.stringify({ acao: "registrar_nf", numero: "000.410", modelo: "nfe" }) });
    assert.deepEqual(acao, { acao: "registrar_nf", numero: "410", modelo: "nfe" });
  });
  it("`dados` quebrado, ação inválida ou campo a mais no multipart não passam", () => {
    for (const dados of ["{quebrado", JSON.stringify({ acao: "nao_existe" }), JSON.stringify({ acao: "registrar_nf", numero: "x" }), JSON.stringify({ acao: "registrar_nf", numero: "1", extra: 1 })]) {
      assert.equal(acaoDoLancamentoCorpoSchema.safeParse({ dados }).success, false, dados);
    }
  });
  it("o detalhe traz o arquivo da NF, do cadastro de notas, ou nada", () => {
    const campo = lancamentoSchema.shape.nf;
    const registrada = { por: null, em: "2026-11-20T14:00:00.000Z" };
    const base = { numero: "410", notaId: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", legado: false, registrada };
    assert.equal(campo.safeParse({ ...base, arquivo: { nome: "DANFE.pdf", formato: "pdf", tamanho: 1234 } }).success, true);
    assert.equal(campo.safeParse({ ...base, arquivo: null }).success, true);
    assert.equal(campo.safeParse({ ...base, arquivo: { nome: "x", formato: "docx", tamanho: 1 } }).success, false);
  });
});

describe("o projeto do lançamento, vindo do Centro de custo (PLU-362)", () => {
  const PROJETO = "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
  const COBRANCA = { empresa: "plugga", clientId: UUID, competencia: "2026-11", categoriaId: UUID, descricao: "Medição de novembro", valor: "1500.00", vencimento: "2026-12-10" };

  it("criar conta a pagar e cobrança aceitam projetoId (uuid ou nulo) e seguem valendo sem ele", () => {
    for (const schema of [criarContaAPagarSchema, criarCobrancaSchema]) {
      const base = schema === criarContaAPagarSchema ? CONTA : COBRANCA;
      assert.equal(schema.safeParse(base).success, true);
      assert.equal(schema.parse({ ...base, projetoId: PROJETO }).projetoId, PROJETO);
      assert.equal(schema.parse({ ...base, projetoId: null }).projetoId, null);
      assert.equal(schema.safeParse({ ...base, projetoId: "x" }).success, false);
      assert.equal(schema.safeParse({ ...base, projetoId: "" }).success, false);
    }
  });

  it("editar o lançamento troca o projeto (uuid) ou o tira (nulo); sozinho já é uma edição", () => {
    assert.equal(editarLancamentoSchema.parse({ projetoId: PROJETO }).projetoId, PROJETO);
    assert.equal(editarLancamentoSchema.parse({ projetoId: null }).projetoId, null);
    assert.equal(editarLancamentoSchema.safeParse({ projetoId: 7 }).success, false);
  });

  it("o resumo e a ficha mostram o projeto {id, nome} ou nulo, e o campo é opcional", () => {
    const campo = lancamentoResumoSchema.shape.projeto;
    assert.equal(campo.safeParse({ id: PROJETO, nome: "Usina Solar" }).success, true);
    assert.equal(campo.safeParse(null).success, true);
    assert.equal(campo.safeParse(undefined).success, true);
    assert.equal(campo.safeParse({ id: PROJETO }).success, false);
    assert.equal(lancamentoSchema.shape.projeto, campo);
  });

  it("as opções trazem os projetos ativos (id, nome e empresa), sem quebrar quem não os manda", () => {
    const base = { categorias: [], contasCorrentes: [], fornecedores: [], formasDePagamento: [] };
    assert.equal(opcoesDoFinanceiroSchema.safeParse(base).success, true);
    assert.equal(opcoesDoFinanceiroSchema.safeParse({ ...base, projetos: [{ id: PROJETO, nome: "Usina Solar", empresa: "waze" }] }).success, true);
    assert.equal(opcoesDoFinanceiroSchema.safeParse({ ...base, projetos: [{ id: PROJETO, nome: "Usina Solar" }] }).success, false);
    assert.equal(opcoesDoFinanceiroSchema.safeParse({ ...base, projetos: [{ id: PROJETO, nome: "Usina Solar", empresa: "outra" }] }).success, false);
  });
});
