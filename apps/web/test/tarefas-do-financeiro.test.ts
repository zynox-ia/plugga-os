import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  dataCurta,
  destaqueDoPrazo,
  listaEmPortugues,
  mensagemDeErro,
  proximaDaTarefa,
  categoriasParaEscolher,
  quemConcluiu,
  resumoDaTarefa,
  SELO_DA_SITUACAO,
  textoDaPrevia,
} from "../app/lib/tarefas-do-financeiro.ts";
import { definirFuso } from "../app/lib/fuso.ts";
import { rascunhoVazio, type RascunhoDeTarefa } from "../app/lib/tarefas.ts";

const HOJE = "2026-12-21"; // segunda
const recorrente = (parcial: Partial<RascunhoDeTarefa> = {}): RascunhoDeTarefa => ({ ...rascunhoVazio(HOJE), tipo: "recorrente", inicio: "2026-12-22", ...parcial });

describe("tarefas do Financeiro: prévia da Nova tarefa", () => {
  it("recorrente: as três próximas datas, no mesmo mês", () => {
    assert.equal(textoDaPrevia(recorrente(), HOJE), "Próximas: ter 22, qua 23 e qui 24 de dezembro");
  });

  it("recorrente que atravessa o mês diz o mês de cada data", () => {
    assert.equal(textoDaPrevia(recorrente({ inicio: "2026-12-30" }), HOJE), "Próximas: qua 30 de dezembro, qui 31 de dezembro e sex 1 de janeiro");
  });

  it("recorrente mensal: uma data por mês", () => {
    assert.equal(textoDaPrevia(recorrente({ recorrencia: "mensal_dia", diaDoMes: "5", inicio: "2026-12-22" }), HOJE), "Próximas: ter 5 de janeiro, sex 5 de fevereiro e sex 5 de março");
  });

  it("uma vez: o dia escolhido", () => {
    assert.equal(textoDaPrevia({ ...rascunhoVazio(HOJE), data: "2026-12-24" }, HOJE), "Acontece em qui 24 de dezembro");
  });

  it("sem prévia quando a regra ou a data estão incompletas ou no passado", () => {
    assert.equal(textoDaPrevia(recorrente({ recorrencia: "dias_da_semana", dias: [] }), HOJE), null);
    assert.equal(textoDaPrevia(recorrente({ inicio: "" }), HOJE), null);
    assert.equal(textoDaPrevia({ ...rascunhoVazio(HOJE), data: "2026-12-01" }, HOJE), null);
  });
});

describe("tarefas do Financeiro: faixa de prazo e próxima ocorrência", () => {
  it("o dia curto, por extenso", () => {
    assert.equal(dataCurta("2026-12-22"), "22 dez 2026");
    assert.equal(dataCurta("2027-01-05"), "5 jan 2027");
  });

  it("a próxima é a primeira depois do dia da aberta", () => {
    const proximas = ["2026-12-21", "2026-12-22", "2026-12-23"];
    assert.deepEqual(proximaDaTarefa(proximas, "2026-12-21", HOJE), { titulo: "Próxima amanhã", data: "22 dez 2026" });
    assert.deepEqual(proximaDaTarefa(["2026-12-21", "2026-12-28"], "2026-12-21", HOJE), { titulo: "Próxima em 7 dias", data: "28 dez 2026" });
    assert.equal(proximaDaTarefa(["2026-12-21"], "2026-12-21", HOJE), null);
    assert.equal(proximaDaTarefa([], "2026-12-21", HOJE), null);
  });

  it("a aberta é de ontem e a próxima é hoje", () => {
    assert.deepEqual(proximaDaTarefa(["2026-12-21", "2026-12-22"], "2026-12-20", HOJE), { titulo: "Próxima hoje", data: "21 dez 2026" });
  });

  it("o destaque do prazo usa Hoje, Amanhã ou o dia curto, com a hora", () => {
    const o = (dia: string) => ({ dia, prazoEm: `${dia}T22:00:00.000Z` }); // 18:00 em Manaus
    assert.match(destaqueDoPrazo(o("2026-12-21"), HOJE), /^Hoje, \d{2}:\d{2}$/);
    assert.match(destaqueDoPrazo(o("2026-12-22"), HOJE), /^Amanhã, \d{2}:\d{2}$/);
    assert.match(destaqueDoPrazo(o("2026-12-25"), HOJE), /^Sex 25\/12, \d{2}:\d{2}$/);
  });
});

describe("tarefas do Financeiro: textos dos detalhes e da concluída", () => {
  it("o resumo tira o 'até HH:mm' da recorrência e junta a empresa", () => {
    assert.equal(resumoDaTarefa({ recorrenciaTexto: "Todo dia útil, até 12:00", dia: "2026-12-21", empresa: "ambas" }), "Todo dia útil · Plugga e Waze");
    assert.equal(resumoDaTarefa({ recorrenciaTexto: "Única · sex 20/11, até 17:00", dia: "2026-11-20", empresa: "plugga" }), "Única · sex 20/11 · Plugga");
    assert.equal(resumoDaTarefa({ recorrenciaTexto: "seg, qua, até 16:00", dia: "2026-12-21", empresa: "waze" }), "seg, qua · Waze Energia");
  });

  it("o selo: vence hoje e no prazo são Pendente; atrasada e concluída têm o seu", () => {
    assert.equal(SELO_DA_SITUACAO.vence_hoje.rotulo, "Pendente");
    assert.equal(SELO_DA_SITUACAO.no_prazo.tom, "pendente");
    assert.equal(SELO_DA_SITUACAO.atrasada.rotulo, "Atrasada");
    assert.equal(SELO_DA_SITUACAO.concluida.tom, "concluida");
  });

  it("quem concluiu: a pessoa, o sistema ou ninguém", () => {
    const base = { em: "2026-12-21T20:42:00.000Z", resultado: null, evidencias: [], checklist: [] };
    assert.equal(quemConcluiu({ ...base, por: { id: "x", nome: "Fulana" }, automatica: false }), "Por Fulana");
    assert.equal(quemConcluiu({ ...base, por: null, automatica: true }), "Concluída sozinha");
    assert.equal(quemConcluiu({ ...base, por: null, automatica: false }), null);
  });

  it("listas e mensagens", () => {
    assert.equal(listaEmPortugues([]), "");
    assert.equal(listaEmPortugues(["a"]), "a");
    assert.equal(listaEmPortugues(["a", "b"]), "a e b");
    assert.equal(listaEmPortugues(["a", "b", "c"]), "a, b e c");
    assert.equal(mensagemDeErro("dê um nome à tarefa."), "Dê um nome à tarefa.");
    assert.equal(mensagemDeErro(undefined), undefined);
  });
});

describe("campo de categoria", () => {
  const usadas = ["Fiscal", "Cobrança", "Bancos"];
  it("sem nada digitado: Sem categoria e todas as já usadas", () => {
    assert.deepEqual(categoriasParaEscolher(usadas, ""), [{ tipo: "sem", categoria: "" }, ...usadas.map((categoria) => ({ tipo: "existente", categoria }))]);
  });
  it("digitando: só as que combinam (sem diferença de maiúscula ou acento) e, se o nome é novo, Criar categoria", () => {
    assert.deepEqual(categoriasParaEscolher(usadas, "cobranca"), [{ tipo: "existente", categoria: "Cobrança" }]);
    assert.deepEqual(categoriasParaEscolher(usadas, "Folha  de pagamento "), [{ tipo: "criar", categoria: "Folha de pagamento" }]);
    assert.deepEqual(categoriasParaEscolher(usadas, "ban"), [{ tipo: "existente", categoria: "Bancos" }, { tipo: "criar", categoria: "ban" }]);
  });
  it("sem nenhuma categoria usada, o primeiro nome digitado já pode ser criado", () => {
    assert.deepEqual(categoriasParaEscolher([], ""), [{ tipo: "sem", categoria: "" }]);
    assert.deepEqual(categoriasParaEscolher([], "Fiscal"), [{ tipo: "criar", categoria: "Fiscal" }]);
  });
});

describe("tarefas do Financeiro: hora e dia no fuso da pessoa", () => {
  const global = globalThis as Record<string, unknown>;
  it("prazo de 23:30 em Manaus, visto em Brasília, é amanhã às 00:30", () => {
    global.window = { location: { protocol: "http:" } };
    global.document = { cookie: "" };
    try {
      definirFuso("America/Sao_Paulo");
      assert.equal(destaqueDoPrazo({ dia: HOJE, prazoEm: `${HOJE}T23:30:00-04:00` }, HOJE), "Amanhã, 00:30");
    } finally {
      definirFuso("America/Manaus");
      delete global.window;
      delete global.document;
    }
  });
});

describe("tarefas: a Nova tarefa não nasce com horário já passado", () => {
  const prazo = (hora: string) => {
    const r = rascunhoVazio(HOJE, undefined, new Date(`${HOJE}T${hora}:00-04:00`));
    return [r.data, r.inicio, r.horarioLimite];
  };
  it("antes das 18:00 fica em 18:00 de hoje", () => assert.deepEqual(prazo("09:00"), [HOJE, HOJE, "18:00"]));
  it("depois das 18:00 passa para o próximo horário do menu", () => assert.deepEqual(prazo("19:05"), [HOJE, HOJE, "19:30"]));
  it("depois do último horário passa para amanhã às 18:00", () => assert.deepEqual(prazo("20:00"), ["2026-12-22", "2026-12-22", "18:00"]));
});
