import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { proximoCodigoDeGrupo, type CategoriaFinanceira, type ContaCorrente } from "@plugga/shared";

import {
  camposDaCategoria, camposDaConta, categoriaDasTarifas, codigoDaNova, comCategoriaSalva, comContaSalva, corpoDaCategoria, corpoDaConta, podeCadastrarNoFinanceiro, saldoDigitado, saldoParaDigitar,
} from "../app/lib/cadastros-do-financeiro.ts";
import { bancoDaLista, categoriasAgrupadas, contagemDasCategorias, contasDaTela, detalheDaConta, resumoDasContas, saldoDaConta } from "../app/lib/configuracoes-do-financeiro.ts";

const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
// `saldo` e `saldoLidoEm` (lidos do OMIE) saem do contrato com a extinção (24/11/2026). Por espalhamento,
// o objeto vale com o contrato de antes e com o de depois; sai daqui junto com os campos.
const conta = (n: number, parcial: Partial<ContaCorrente>): ContaCorrente => ({
  id: u(n), empresa: "plugga", nome: `Conta ${n}`, banco: null, agencia: null, numero: null, ativa: true, ...parcial,
});
const categoria = (n: number, codigo: string, parcial: Partial<CategoriaFinanceira> = {}): CategoriaFinanceira => ({
  id: u(n), empresa: "plugga", codigo, nome: `Categoria ${codigo}`, tipo: "despesa", natureza: "outros",
  grupo: { codigo: codigo.split(".").slice(0, 2).join("."), nome: `Grupo ${codigo.split(".").slice(0, 2).join(".")}` }, ativa: true, ...parcial,
});

describe("contas correntes", () => {
  it("filtra pela empresa e põe as ativas primeiro", () => {
    const opcoes = { contasCorrentes: [conta(1, { nome: "Sicoob", ativa: false }), conta(2, { nome: "Itaú" }), conta(3, { nome: "BB", empresa: "waze" })] };
    assert.deepEqual(contasDaTela(opcoes, "plugga").map((c) => c.nome), ["Itaú", "Sicoob"]);
    assert.deepEqual(contasDaTela(opcoes, null).map((c) => c.nome), ["Itaú", "BB", "Sicoob"]);
  });

  it("o saldo diz por que falta: sem saldo inicial, ou escondido de quem só paga ou só recebe", () => {
    assert.deepEqual(saldoDaConta({ saldoCalculado: "1520.30", saldoInicial: "1000.00" }), { valor: "1520.30", nota: "saldo inicial mais o pago e o recebido" });
    assert.deepEqual(saldoDaConta({ saldoCalculado: null, saldoInicial: "1000.00" }), { valor: null, nota: "visível só para quem acompanha pagar e receber" });
    assert.deepEqual(saldoDaConta({ saldoCalculado: null, saldoInicial: null }), { valor: null, nota: "sem saldo inicial" });
    assert.deepEqual(saldoDaConta({}), { valor: null, nota: "sem saldo inicial" });
  });

  it("o detalhe mostra só o que a conta tem cadastrado", () => {
    assert.equal(detalheDaConta({ banco: "Itaú", agencia: "0412", numero: "23456-7" }), "Itaú · ag 0412 · cc 23456-7");
    assert.equal(detalheDaConta({ banco: "Itaú", agencia: null, numero: null }), "Itaú");
    assert.equal(detalheDaConta({ banco: null, agencia: null, numero: null }), "");
  });
});

describe("categorias", () => {
  const opcoes = { categorias: [categoria(1, "2.01.10"), categoria(2, "1.01.01", { tipo: "receita", nome: "Gestão de energia" }), categoria(3, "2.01.2"), categoria(4, "1.02.01", { empresa: "waze", nome: "Serviços de engenharia" })] };

  it("agrupa pelos dois primeiros níveis do código, na ordem numérica", () => {
    const grupos = categoriasAgrupadas(opcoes, null);
    assert.deepEqual(grupos.map((g) => [g.codigo, g.categorias.map((c) => c.codigo)]), [["1.01", ["1.01.01"]], ["1.02", ["1.02.01"]], ["2.01", ["2.01.2", "2.01.10"]]]);
    assert.equal(contagemDasCategorias(grupos), "4 categorias em 3 grupos");
  });

  it("com as duas empresas, o grupo de mesmo código e nome diferente não leva o nome do outro", () => {
    const plano = { categorias: [
      categoria(5, "2.03.01", { grupo: { codigo: "2.03", nome: "Locações" } }),
      categoria(6, "2.03.01", { empresa: "waze", grupo: { codigo: "2.03", nome: "Aluguéis" } }),
      categoria(7, "2.03.02", { empresa: "waze", grupo: { codigo: "2.03", nome: "Locações" } }),
    ] };
    assert.deepEqual(categoriasAgrupadas(plano, null).map((g) => [g.codigo, g.nome, g.categorias.map((c) => c.id)]),
      [["2.03", "Locações", [u(5), u(7)]], ["2.03", "Aluguéis", [u(6)]]]);
  });

  it("filtra por empresa e busca sem acento por nome, código ou grupo", () => {
    assert.deepEqual(categoriasAgrupadas(opcoes, "waze").map((g) => g.codigo), ["1.02"]);
    assert.deepEqual(categoriasAgrupadas(opcoes, null, "gestao").flatMap((g) => g.categorias.map((c) => c.codigo)), ["1.01.01"]);
    assert.deepEqual(categoriasAgrupadas(opcoes, null, "2.01.").flatMap((g) => g.categorias.map((c) => c.codigo)), ["2.01.2", "2.01.10"]);
    assert.equal(contagemDasCategorias(categoriasAgrupadas(opcoes, null, "nada")), "0 categorias em 0 grupos");
    assert.equal(contagemDasCategorias(categoriasAgrupadas(opcoes, "waze")), "1 categoria em 1 grupo");
  });
});

// ---------------------------------------------------------------- cadastro pela gerência (PLU-340, fatia 6)

describe("quem cadastra", () => {
  const telas = ["financeiro.pagar"] as const;
  it("a gerência do Financeiro com alguma tela do módulo e a plataforma; o membro só lê", () => {
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: [...telas] }] }), true);
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: ["financeiro.fiscal"] }] }), true);
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: [...telas] }] }), false);
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: [] }] }), false);
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente" }] }), false);
    assert.equal(podeCadastrarNoFinanceiro({ plataforma: "admin", departamentos: [] }), true);
    assert.equal(podeCadastrarNoFinanceiro(undefined), false);
  });
});

describe("saldo inicial digitado", () => {
  it("lê o valor em reais, inclusive negativo (cheque especial), e diz quando não entendeu", () => {
    assert.equal(saldoDigitado("1.234,56"), "1234.56");
    assert.equal(saldoDigitado("R$ 1500"), "1500.00");
    assert.equal(saldoDigitado("-200,5"), "-200.50");
    assert.equal(saldoDigitado("−200,00"), "-200.00");
    assert.equal(saldoDigitado("1500.25"), "1500.25");
    assert.equal(saldoDigitado("  "), null);
    assert.equal(saldoDigitado("12,345"), undefined);
    assert.equal(saldoDigitado("abc"), undefined);
  });

  it("volta para o formato de digitar", () => {
    assert.equal(saldoParaDigitar("1234.5"), "1.234,50");
    assert.equal(saldoParaDigitar("-200.00"), "-200,00");
    assert.equal(saldoParaDigitar(null), "");
  });
});

describe("formulário da conta corrente", () => {
  const HOJE = "2026-12-23";
  it("a nova conta exige empresa e nome, e o saldo vale antes dos movimentos de hoje", () => {
    assert.deepEqual(corpoDaConta(camposDaConta(), HOJE), { ok: false, erros: { empresa: "escolha a empresa da conta.", nome: "informe o nome da conta, com ao menos 2 letras." } });
    const campos = { ...camposDaConta(undefined, "waze"), nome: " Itaú PJ ", banco: "Itaú" };
    assert.deepEqual(corpoDaConta(campos, HOJE), { ok: true, corpo: { empresa: "waze", nome: "Itaú PJ", banco: "Itaú" } });
    assert.deepEqual(corpoDaConta({ ...campos, saldoInicial: "1.500,5" }, HOJE), { ok: true, corpo: { empresa: "waze", nome: "Itaú PJ", banco: "Itaú", saldoInicial: "1500.50", saldoInicialEm: "2026-12-22" } });
    assert.deepEqual(corpoDaConta({ ...campos, saldoInicial: "10,00" }, "2027-01-01"), { ok: true, corpo: { empresa: "waze", nome: "Itaú PJ", banco: "Itaú", saldoInicial: "10.00", saldoInicialEm: "2026-12-31" } });
    assert.equal(corpoDaConta({ ...campos, saldoInicial: "abc" }, HOJE).ok, false);
  });

  it("a edição manda só o que mudou: sem mudar o saldo, o dia gravado fica; agência e número não vão", () => {
    const original = conta(1, { nome: "Itaú PJ", banco: "Itaú", agencia: "0412", numero: "23456-7", saldoInicial: "100.00", saldoInicialEm: "2026-11-01" });
    assert.deepEqual(corpoDaConta(camposDaConta(original), HOJE, original), { ok: true, corpo: {} });
    assert.deepEqual(corpoDaConta({ ...camposDaConta(original), nome: "Itaú", ativa: false }, HOJE, original), { ok: true, corpo: { nome: "Itaú", ativa: false } });
    assert.deepEqual(corpoDaConta({ ...camposDaConta(original), saldoInicial: "200,00" }, HOJE, original), { ok: true, corpo: { saldoInicial: "200.00", saldoInicialEm: "2026-11-01" } });
    const semSaldo = conta(2, { nome: "Caixa", saldoInicial: null, saldoInicialEm: null });
    assert.deepEqual(corpoDaConta({ ...camposDaConta(semSaldo), saldoInicial: "5,00" }, HOJE, semSaldo), { ok: true, corpo: { saldoInicial: "5.00", saldoInicialEm: "2026-12-22" } });
    assert.deepEqual(corpoDaConta({ ...camposDaConta(original), saldoInicial: "" }, HOJE, original), { ok: true, corpo: { saldoInicial: null, saldoInicialEm: null } });
  });
});

describe("formulário da categoria", () => {
  const grupo = { id: "g1", empresa: "plugga", tipo: "despesa", codigo: "2.01", nome: "Materiais", ordem: 1 } as const;
  const base = categoria(1, "2.01.01", { nome: "Cabos", natureza: "material" });

  it("o código da nova vem do grupo: o seguinte ao maior da empresa", () => {
    const campos = { ...camposDaCategoria(undefined, "plugga"), grupoId: "g1", nome: "Ferramentas" };
    assert.equal(codigoDaNova(campos, [base, categoria(2, "2.01.07", { empresa: "waze" })], [grupo]), "2.01.02");
    assert.deepEqual(corpoDaCategoria(campos, [base], [grupo]), { ok: true, corpo: { empresa: "plugga", codigo: "2.01.02", nome: "Ferramentas", tipo: "despesa", natureza: "outros", grupoNome: "Materiais" } });
  });

  it("exige empresa, grupo do tipo escolhido e nome; só despesa ativa é a das tarifas", () => {
    const campos = { ...camposDaCategoria(), grupoId: "g1", tipo: "receita" as const, tarifaBancaria: true };
    const r = corpoDaCategoria(campos, [], [grupo]);
    assert.deepEqual(r.ok ? [] : Object.keys(r.erros).sort(), ["empresa", "grupoId", "nome", "tarifaBancaria"]);
  });

  it("a edição manda só o que mudou, e inativar não manda a marca das tarifas junto", () => {
    const marcada = { ...base, tarifaBancaria: true };
    assert.deepEqual(corpoDaCategoria(camposDaCategoria(marcada), [marcada], [grupo], marcada), { ok: true, corpo: {} });
    assert.deepEqual(corpoDaCategoria({ ...camposDaCategoria(marcada), ativa: false, tarifaBancaria: false }, [marcada], [grupo], marcada), { ok: true, corpo: { ativa: false } });
    assert.equal(categoriaDasTarifas([marcada], "plugga")?.id, u(1));
  });
});

describe("grupos, bancos e resumo", () => {
  it("o código do grupo novo segue o nível do tipo, sem repetir o de outro tipo", () => {
    const grupos = [{ tipo: "despesa" as const, codigo: "2.06" }, { tipo: "receita" as const, codigo: "1.01" }];
    assert.equal(proximoCodigoDeGrupo(grupos, "despesa"), "2.07");
    assert.equal(proximoCodigoDeGrupo(grupos, "receita"), "1.02");
    assert.equal(proximoCodigoDeGrupo([], "receita"), "1.01");
    // Com o 99 usado, vale o primeiro livre.
    assert.equal(proximoCodigoDeGrupo([...grupos, { tipo: "despesa", codigo: "2.99" }], "despesa"), "2.01");
  });

  it("reconhece o banco da lista sem acento; o que não está nela é outro banco", () => {
    assert.equal(bancoDaLista("itau"), "Itaú");
    assert.equal(bancoDaLista("Cooperativa X"), null);
  });

  it("soma só as ativas com saldo visível, por empresa", () => {
    const resumo = resumoDasContas([
      conta(1, { saldoCalculado: "100.10" }), conta(2, { empresa: "waze", saldoCalculado: "-0.10" }),
      conta(3, { ativa: false, saldoCalculado: "999.00" }), conta(4, {}),
    ]);
    assert.equal(resumo.ativas, 3);
    assert.equal(resumo.total, "100.00");
    assert.deepEqual(resumo.partes.map((p) => p.id), [u(1)]);
    assert.deepEqual(resumo.porEmpresa, [{ empresa: "plugga", total: "100.10" }, { empresa: "waze", total: "-0.10" }]);
  });

  it("os grupos saem na ordem cadastrada, receitas primeiro", () => {
    const grupos = [
      { id: "1", empresa: "plugga" as const, tipo: "despesa" as const, codigo: "2.01", nome: "Grupo 2.01", ordem: 2 },
      { id: "2", empresa: "plugga" as const, tipo: "despesa" as const, codigo: "2.02", nome: "Grupo 2.02", ordem: 1 },
    ];
    const categorias = [categoria(1, "2.01.01"), categoria(2, "2.02.01"), categoria(3, "1.01.01", { tipo: "receita" })];
    assert.deepEqual(categoriasAgrupadas({ categorias, grupos }, null).map((g) => g.codigo), ["1.01", "2.02", "2.01"]);
  });
});

describe("a lista depois de salvar", () => {
  it("a categoria salva entra no lugar, a desmarcada perde a marca, e o agrupamento e a contagem seguem", () => {
    const plano = [categoria(31, "2.01.01", { tarifaBancaria: true }), categoria(32, "2.01.02")];
    const salva = { ...categoria(32, "2.01.02", { nome: "Tarifas novas", tarifaBancaria: true }), desmarcada: { id: u(31), codigo: "2.01.01", nome: "Categoria 2.01.01" } };
    const depois = comCategoriaSalva(plano, salva);
    assert.deepEqual(depois.map((c) => [c.id, c.nome, c.tarifaBancaria]), [[u(31), "Categoria 2.01.01", false], [u(32), "Tarifas novas", true]]);
    assert.equal("desmarcada" in depois[1]!, false);
    const nova = comCategoriaSalva(depois, categoria(33, "2.02.01", { grupo: { codigo: "2.02", nome: "Pessoal" } }));
    assert.equal(contagemDasCategorias(categoriasAgrupadas({ categorias: nova }, null)), "3 categorias em 2 grupos");
    assert.deepEqual(categoriasAgrupadas({ categorias: nova }, null, "tarifas").flatMap((g) => g.categorias.map((c) => c.id)), [u(32)]);
  });

  it("a conta salva entra no lugar e só guarda o saldo calculado se o saldo inicial não mudou", () => {
    const contas = [conta(41, { nome: "Itaú", saldoInicial: "1000.00", saldoInicialEm: "2026-11-01", saldoCalculado: "1500.00" })];
    assert.deepEqual(comContaSalva(contas, conta(41, { nome: "Itaú PJ", saldoInicial: "1000.00", saldoInicialEm: "2026-11-01" })).map((c) => [c.nome, c.saldoCalculado]), [["Itaú PJ", "1500.00"]]);
    assert.deepEqual(comContaSalva(contas, conta(41, { saldoInicial: "2000.00", saldoInicialEm: "2026-11-01" })).map((c) => c.saldoCalculado), [null]);
    assert.deepEqual(contasDaTela({ contasCorrentes: comContaSalva(contas, conta(42, { nome: "Caixa", empresa: "waze" })) }, "waze").map((c) => c.nome), ["Caixa"]);
  });
});
