import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  alternarItemDoChecklist,
  alternarNaSelecao,
  atalhoDaTarefa,
  colunasDoQuadro,
  itensFeitos,
  contagemRegressiva,
  ESCALA_DO_DIA,
  agruparNaLinha,
  equipeDeHoje,
  faixaDaSemana,
  fracaoQuePassou,
  proximaTarefa,
  resumoDoDia,
  rotuloDaSelecao,
  textoDoVinculo,
  tituloDoDia,
} from "../app/lib/painel-de-tarefas.ts";

const H = "2026-12-21";
const o = (extra: Record<string, unknown>) => ({ id: "", dia: H, situacao: "no_prazo" as const, prazoEm: "2026-12-21T18:00:00.000Z", checklistFeito: [] as number[], conclusao: null, responsavel: { id: "a", nome: "Ana" }, ...extra });

describe("a tela de Tarefas do Financeiro", () => {
  it("textos do dia", () => {
    assert.equal(tituloDoDia("2026-12-21"), "Segunda, 21 de dezembro");
    assert.equal(resumoDoDia(9, 2), "9 para fazer · 2 concluídas");
    assert.equal(resumoDoDia(0, 1), "0 para fazer · 1 concluída");
    assert.equal(rotuloDaSelecao(1), "1 selecionada");
    assert.equal(rotuloDaSelecao(3), "3 selecionadas");
  });

  it("a próxima é a pendente de hoje de prazo mais cedo que ainda não passou", () => {
    const agora = new Date("2026-12-21T15:50:00Z");
    const itens = [o({ id: "1", prazoEm: "2026-12-21T22:00:00.000Z" }), o({ id: "2", prazoEm: "2026-12-21T18:00:00.000Z" }), o({ id: "3", prazoEm: "2026-12-21T14:00:00.000Z" }), o({ id: "4", situacao: "concluida", prazoEm: "2026-12-21T17:00:00.000Z" }), o({ id: "5", dia: "2026-12-20", situacao: "atrasada" })];
    assert.equal(proximaTarefa(itens, H, agora)?.id, "2");
    // Depois de todos os prazos, a de prazo mais cedo ainda é a "próxima" (está atrasada para hoje).
    assert.equal(proximaTarefa(itens, H, new Date("2026-12-21T23:30:00Z"))?.id, "3");
    assert.equal(proximaTarefa([o({ id: "9", situacao: "concluida" })], H, agora), null);
  });

  it("contagem regressiva e o quanto da janela já passou", () => {
    const agora = new Date("2026-12-21T15:50:00Z");
    assert.equal(contagemRegressiva("2026-12-21T18:00:00.000Z", agora), "2h10");
    assert.equal(contagemRegressiva("2026-12-21T16:35:00.000Z", agora), "45 min");
    assert.equal(contagemRegressiva("2026-12-21T15:50:00.000Z", agora), "agora");
    assert.equal(contagemRegressiva("2026-12-21T15:00:00.000Z", agora), "atrasada");
    assert.equal(fracaoQuePassou("2026-12-21T18:00:00.000Z", new Date("2026-12-21T14:00:00Z"), new Date("2026-12-21T10:00:00Z")), 0.5);
    assert.equal(fracaoQuePassou("2026-12-21T18:00:00.000Z", new Date("2026-12-21T09:00:00Z"), new Date("2026-12-21T10:00:00Z")), 0);
  });

  it("equipe de hoje: por pessoa, só as de hoje, na ordem da lista de pessoas e sem quem não tem tarefa", () => {
    const itens = [o({ responsavel: { id: "a", nome: "Ana" }, situacao: "concluida" }), o({ responsavel: { id: "a", nome: "Ana" } }), o({ responsavel: { id: "b", nome: "Bruno" } }), o({ dia: "2026-12-20", situacao: "atrasada", responsavel: { id: "b", nome: "Bruno" } })];
    const equipe = equipeDeHoje(itens, H, [{ id: "c", nome: "Lucas" }, { id: "a", nome: "Ana" }, { id: "b", nome: "Bruno" }]);
    assert.deepEqual(equipe, [{ id: "a", nome: "Ana", feitas: 1, total: 2 }, { id: "b", nome: "Bruno", feitas: 0, total: 1 }]);
  });

  it("faixa da semana: segunda a sexta, com pontos pela quantidade, e fim de semana só com tarefa", () => {
    const itens = Array.from({ length: 11 }, () => ({ dia: "2026-12-21" })).concat([{ dia: "2026-12-22" }, { dia: "2026-12-26" }]);
    const faixa = faixaDaSemana("2026-12-23", itens);
    assert.deepEqual(faixa.map((d) => `${d.semana} ${d.numero}`), ["seg 21", "ter 22", "qua 23", "qui 24", "sex 25", "sáb 26"]);
    assert.deepEqual(faixa.map((d) => d.pontos), [4, 1, 0, 0, 0, 1]);
  });

  it("a escala é fixa, das 06:00 às 20:00, de 2 em 2 horas", () => {
    assert.deepEqual([ESCALA_DO_DIA.inicio, ESCALA_DO_DIA.fim], [6, 20]);
    assert.deepEqual([...ESCALA_DO_DIA.marcas], [6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it("na linha, cada cartão começa na hora dele e o que se sobrepõe vira um grupo só, com a hora do primeiro", () => {
    const opcoes = { largura: 912, larguraDoCartao: 124, folga: 4 };
    const g = agruparNaLinha([{ id: "c", hora: 18 }, { id: "a", hora: 14 }, { id: "b", hora: 14.5 }, { id: "d", hora: 16 }], opcoes);
    assert.deepEqual(g.map((x) => x.ids), [["a", "b"], ["d"], ["c"]]);
    assert.equal(g[0]!.hora, 14);
    assert.equal(g[0]!.esquerda, (8 / 14) * 912);
    // Cartões a 2 h um do outro cabem lado a lado, sem se juntar.
    assert.equal(agruparNaLinha([{ id: "a", hora: 14 }, { id: "b", hora: 16 }, { id: "c", hora: 18 }], opcoes).length, 3);
  });

  it("fora da escala o cartão fica encostado na borda; 20:00 e 23:59 caem juntos na borda direita", () => {
    const opcoes = { largura: 912, larguraDoCartao: 124, folga: 4 };
    assert.equal(agruparNaLinha([{ id: "z", hora: 0.98 }], opcoes)[0]!.esquerda, 0);
    const g = agruparNaLinha([{ id: "a", hora: 20 }, { id: "b", hora: 23.98 }], opcoes);
    assert.equal(g.length, 1);
    assert.equal(g[0]!.esquerda, 912 - 124);
    assert.deepEqual(g[0]!.ids, ["a", "b"]);
  });

  it("muitas tarefas no mesmo horário continuam um grupo só (a linha não cresce)", () => {
    const muitas = Array.from({ length: 9 }, (_, i) => ({ id: "t" + i, hora: 0.98 }));
    const g = agruparNaLinha(muitas, { largura: 912, larguraDoCartao: 124, folga: 4 });
    assert.equal(g.length, 1);
    assert.equal(g[0]!.ids.length, 9);
  });

  it("quatro colunas: atrasadas, a fazer, em andamento e concluídas, cada uma na sua ordem", () => {
    const itens = [
      o({ id: "1", situacao: "atrasada", prazoEm: "2026-12-17T22:00:00Z" }), o({ id: "2", prazoEm: "2026-12-21T22:00:00Z" }), o({ id: "3", prazoEm: "2026-12-21T18:00:00Z" }),
      o({ id: "4", prazoEm: "2026-12-21T18:00:00Z", checklistFeito: [0] }), o({ id: "5", situacao: "concluida", conclusao: { em: "2026-12-21T11:48:00Z" } }), o({ id: "6", situacao: "concluida", conclusao: { em: "2026-12-21T13:40:00Z" } }),
    ];
    const c = colunasDoQuadro(itens as never);
    assert.deepEqual(c.atrasadas.map((x) => (x as { id?: string }).id), ["1"]);
    assert.deepEqual(c.a_fazer.map((x) => (x as { id?: string }).id), ["3", "2"]);
    assert.deepEqual(c.em_andamento.map((x) => (x as { id?: string }).id), ["4"]);
    assert.deepEqual(c.concluidas.map((x) => (x as { id?: string }).id), ["6", "5"]);
  });

  it("seleção e checklist alternam sem repetir", () => {
    assert.deepEqual(alternarNaSelecao(["a"], "b"), ["a", "b"]);
    assert.deepEqual(alternarNaSelecao(["a", "b"], "a"), ["b"]);
    assert.deepEqual(alternarItemDoChecklist([2], 0), [0, 2]);
    assert.deepEqual(alternarItemDoChecklist([0, 2], 0), [2]);
  });

  it("o chip mostra a contagem ao vivo, o texto do atalho sem número, ou nada; a concluída não recalcula", () => {
    const reais = (v: string) => `R$ ${v}`;
    assert.equal(textoDoVinculo({ atalho: "lancamentos", situacao: "no_prazo", vinculo: { quantidade: 12, valor: "69685.00" } }, "Abrir os lançamentos", reais), "12 em aberto · R$ 69685.00");
    assert.equal(textoDoVinculo({ atalho: "conciliacao", situacao: "no_prazo", vinculo: { quantidade: 7, valor: null } }, "Abrir a conciliação", reais), "7 para conferir");
    assert.equal(textoDoVinculo({ atalho: "lancamentos", situacao: "no_prazo", vinculo: { quantidade: 0, valor: "0.00" } }, "Abrir os lançamentos", reais), "Nada em aberto");
    assert.equal(textoDoVinculo({ atalho: "lancamentos", situacao: "no_prazo", vinculo: null }, "Abrir os lançamentos", reais), "Abrir os lançamentos");
    assert.equal(textoDoVinculo({ atalho: "lancamentos", situacao: "concluida", vinculo: { quantidade: 3, valor: "1.00" } }, "Abrir os lançamentos", reais), "Abrir os lançamentos");
    assert.equal(textoDoVinculo({ atalho: null, situacao: "no_prazo", vinculo: null }, null, reais), null);
  });
});

describe("atalho do card", () => {
  const atalhos = { lancamentos: { href: "/financeiro/lancamentos", rotulo: "Abrir os lançamentos" }, conciliacao: { href: "/financeiro/conciliacao", rotulo: "Abrir a conciliação" } };
  it("o de Lançamentos abre o que está em aberto da empresa da tarefa; as duas empresas, sem filtro", () => {
    assert.equal(atalhoDaTarefa({ atalho: "lancamentos", empresa: "waze" }, atalhos)?.href, "/financeiro/lancamentos?empresa=waze");
    assert.equal(atalhoDaTarefa({ atalho: "lancamentos", empresa: "ambas" }, atalhos)?.href, "/financeiro/lancamentos");
    assert.equal(atalhoDaTarefa({ atalho: "conciliacao", empresa: "waze" }, atalhos)?.href, "/financeiro/conciliacao");
    assert.equal(atalhoDaTarefa({ atalho: null, empresa: "waze" }, atalhos), null);
    assert.equal(atalhoDaTarefa({ atalho: "lancamentos", empresa: "waze" }, {}), null);
  });
});

describe("painel de tarefas: checklist da concluída", () => {
  it("concluir é um clique: a concluída mostra o checklist todo marcado; a pendente mostra só o que foi salvo", () => {
    assert.equal(itensFeitos({ situacao: "concluida", checklistFeito: [], instrucoes: [{ texto: "a" }, { texto: "b" }] }), 2);
    assert.equal(itensFeitos({ situacao: "no_prazo", checklistFeito: [1], instrucoes: [{ texto: "a" }, { texto: "b" }] }), 1);
  });
});
