import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { proximaNotaAposExcluir, camposDaNota, cancelarNota, editarNota, excluirNota, podeAlterarNota } from "../app/lib/notas-fiscais-acoes.ts";
import { CONTRAPARTES_DE_EXEMPLO, lancamentosDeExemplo, notasDeExemplo } from "../app/lib/notas-fiscais-exemplo.ts";
import { filtrarNotas, lancamentosParaVincular, notasDoLado, resumoDoLado, saldoDasNotas } from "../app/lib/notas-fiscais.ts";

const HOJE = "2026-11-27";
const notas = notasDeExemplo(HOJE);
const lancamentos = lancamentosDeExemplo(HOJE);
const contexto = { hoje: HOJE, contrapartes: CONTRAPARTES_DE_EXEMPLO, lancamentos };
const nota = (id: string) => notas.find((n) => n.id === id)!;

describe("editar a nota fiscal", () => {
  it("os campos do formulário saem da nota, com o código do lançamento e o arquivo", () => {
    const campos = camposDaNota(nota("nf-e1"));
    assert.equal(campos.numero, "1287");
    assert.equal(campos.lancamento, "CR-0912");
    assert.equal(campos.contraparteId, nota("nf-e1").contraparte.id);
    assert.equal(campos.arquivo?.nome, "NF-1287-alameda.pdf");
    assert.equal(camposDaNota(nota("nf-e3")).lancamento, "");
  });

  it("salvar sem mudar nada vale: o número e o lançamento da própria nota não acusam a si mesma", () => {
    const original = nota("nf-e1");
    const { erros, nota: editada } = editarNota(notas, original.id, camposDaNota(original), { ...contexto, notas });
    assert.deepEqual(erros, {});
    assert.deepEqual(editada, original);
  });

  it("muda os dados e mantém o id, o registro e quem registrou", () => {
    const original = nota("nf-e1");
    const campos = { ...camposDaNota(original), valor: "13000.00", emitidaEm: "2026-11-20", numero: "1290" };
    const { erros, nota: editada } = editarNota(notas, original.id, campos, { ...contexto, notas });
    assert.deepEqual(erros, {});
    assert.equal(editada?.id, original.id);
    assert.equal(editada?.valor, "13000.00");
    assert.equal(editada?.numero, "1290");
    assert.equal(editada?.emitidaEm, "2026-11-20");
    assert.equal(editada?.registradaEm, original.registradaEm);
    assert.equal(editada?.registradaPor, original.registradaPor);
  });

  it("o número de OUTRA nota continua repetido; o da própria não", () => {
    const original = nota("nf-e1");
    const outra = nota("nf-e3");
    const repetido = editarNota(notas, original.id, { ...camposDaNota(original), numero: outra.numero }, { ...contexto, notas });
    assert.equal(repetido.nota, null);
    assert.match(repetido.erros.numero ?? "", /já tem a nota de entrada nº 1286/);
    const proprio = editarNota(notas, original.id, { ...camposDaNota(original), numero: "0001287" }, { ...contexto, notas });
    assert.deepEqual(proprio.erros, {});
  });

  it("as mesmas validações do cadastro: obrigatórios e valor", () => {
    const original = nota("nf-e1");
    const { erros, nota: editada } = editarNota(notas, original.id, { ...camposDaNota(original), numero: "", valor: "" }, { ...contexto, notas });
    assert.equal(editada, null);
    assert.equal(erros.numero, "Informe o número da nota.");
    assert.equal(erros.valor, "Informe o valor da nota.");
  });

  it("trocar o lançamento libera o antigo e recusa um que já tem outra nota", () => {
    const original = nota("nf-e1");
    const ocupado = editarNota(notas, original.id, { ...camposDaNota(original), lancamento: "CR-0905" }, { ...contexto, notas });
    assert.match(ocupado.erros.lancamento ?? "", /CR-0905 já tem a nota nº 1284/);
    const semVinculo = editarNota(notas, original.id, { ...camposDaNota(original), lancamento: "" }, { ...contexto, notas });
    assert.equal(semVinculo.nota?.lancamento, null);
  });

  it("nota cancelada não se edita, e id que não existe não vira nota", () => {
    const cancelada = cancelarNota(nota("nf-e1"), "Emitida em duplicidade", HOJE, "Você").nota!;
    const lista = notas.map((n) => (n.id === cancelada.id ? cancelada : n));
    const recusada = editarNota(lista, cancelada.id, camposDaNota(cancelada), { ...contexto, notas: lista });
    assert.equal(recusada.nota, null);
    assert.equal(recusada.recusa, "Uma nota cancelada não pode ser editada.");
    assert.equal(editarNota(notas, "nao-existe", camposDaNota(nota("nf-e1")), { ...contexto, notas }).nota, null);
  });
});

describe("cancelar a nota fiscal", () => {
  it("exige o motivo (sem espaços soltos) e limita o tamanho", () => {
    assert.equal(cancelarNota(nota("nf-e1"), "", HOJE, "Você").erro, "Informe o motivo do cancelamento.");
    assert.equal(cancelarNota(nota("nf-e1"), "    ", HOJE, "Você").erro, "Informe o motivo do cancelamento.");
    assert.equal(cancelarNota(nota("nf-e1"), "x".repeat(501), HOJE, "Você").erro, "O motivo passa de 500 caracteres.");
    assert.equal(cancelarNota(nota("nf-e1"), "x".repeat(500), HOJE, "Você").erro, undefined);
  });

  it("a nota continua na lista, cancelada, e sai do vínculo", () => {
    const original = nota("nf-e1");
    const { nota: cancelada } = cancelarNota(original, "  Emitida em duplicidade  ", HOJE, "Você");
    assert.deepEqual(cancelada?.cancelada, { em: HOJE, motivo: "Emitida em duplicidade", por: "Você" });
    assert.equal(cancelada?.lancamento, null);
    assert.equal(cancelada?.numero, original.numero);
    assert.equal(cancelada?.valor, original.valor);
    assert.equal(podeAlterarNota(original), true);
    assert.equal(podeAlterarNota(cancelada!), false);
  });

  it("cancelar de novo é recusado", () => {
    const cancelada = cancelarNota(nota("nf-e1"), "Duplicidade", HOJE, "Você").nota!;
    assert.equal(cancelarNota(cancelada, "Outra vez", HOJE, "Você").erro, "A nota já está cancelada.");
  });

  it("a cancelada sai dos totais dos blocos e do saldo, mas fica na lista", () => {
    const cancelada = cancelarNota(nota("nf-e1"), "Duplicidade", HOJE, "Você").nota!;
    const lista = notas.map((n) => (n.id === cancelada.id ? cancelada : n));
    const antes = resumoDoLado(notasDoLado(notas, "entrada"));
    const depois = resumoDoLado(notasDoLado(lista, "entrada"));
    assert.equal(depois.quantidade, antes.quantidade - 1);
    assert.equal(Number(depois.total), Number(antes.total) - Number(original12500()));
    assert.equal(depois.semLancamento, antes.semLancamento);
    assert.equal(notasDoLado(filtrarNotas(lista, {}, HOJE), "entrada").length, notasDoLado(notas, "entrada").length, "continua na lista");
    assert.equal(Number(saldoDasNotas(lista, {}, HOJE)), Number(saldoDasNotas(notas, {}, HOJE)) - Number(original12500()));
  });

  it("o lançamento da cancelada fica livre para outra nota", () => {
    const cancelada = cancelarNota(nota("nf-e1"), "Duplicidade", HOJE, "Você").nota!;
    const lista = notas.map((n) => (n.id === cancelada.id ? cancelada : n));
    const escolha = { tipo: "entrada" as const, empresa: "plugga" as const, contraparteId: "" };
    assert.equal(lancamentosParaVincular(lancamentos, notas, escolha).find((x) => x.lancamento.codigo === "CR-0912")?.jaTemNota, "1287");
    assert.equal(lancamentosParaVincular(lancamentos, lista, escolha).find((x) => x.lancamento.codigo === "CR-0912")?.jaTemNota, null);
  });
});

const original12500 = () => "12500.00";

describe("excluir a nota fiscal", () => {
  it("remove só a nota escolhida", () => {
    const sobra = excluirNota(notas, "nf-e2");
    assert.equal(sobra.length, notas.length - 1);
    assert.ok(!sobra.some((n) => n.id === "nf-e2"));
    assert.deepEqual(excluirNota(notas, "nao-existe"), notas);
  });

  it("depois de excluir, o foco vai para a nota seguinte da lista, ou para a anterior se era a última", () => {
    const ids = ["a", "b", "c"];
    assert.equal(proximaNotaAposExcluir(ids, "a"), "b");
    assert.equal(proximaNotaAposExcluir(ids, "b"), "c");
    assert.equal(proximaNotaAposExcluir(ids, "c"), "b");
    assert.equal(proximaNotaAposExcluir(["a"], "a"), null);
    assert.equal(proximaNotaAposExcluir(ids, "z"), null);
  });
});
