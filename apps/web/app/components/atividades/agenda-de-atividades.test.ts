import assert from "node:assert/strict";
import { test } from "node:test";
import type { Activity } from "@plugga/shared";
import {
  atividadesPorResponsavel, concluidasPorSemana, entregasNoPrazo, proximoDiaUtil, TIPOS_DO_FIGMA,
  FILTROS_INICIAIS, agruparPorMes, atrasoPorExtenso, contarPorEstado, duracaoPorExtenso, estadoDaAtividade, eventosDoHistorico,
  filtrarAtividades, inicioRelativo, ordenarAgenda, ordenarPorPrazo, paginar, prazoCurto, rotuloDosMeses, alvoDaOpcao, opcoesDeAlvoDaTarefa, negocioDaAgenda, clientesSemNome, opcoesDeAlvoNaBusca,
} from "./agenda-de-atividades.ts";

const AGORA = new Date("2026-12-18T13:00:00.000Z"); // 09:00 em Manaus (UTC-4)

function atividade(id: string, over: { titulo?: string; tipo?: Activity["type"]; inicio: string; fim?: string; status?: "todo" | "doing" | "done" | "cancelled"; dono?: string }): Activity {
  const inicio = new Date(over.inicio).toISOString();
  const fim = new Date(over.fim ?? over.inicio).toISOString();
  return {
    id, version: 1, target: { kind: "deal", dealId: "d1" }, type: over.tipo ?? "task", title: over.titulo ?? id, notes: "", location: null, priority: "normal",
    origin: "manual", ruleKey: null, createdAt: inicio, createdBy: { type: "user", id: null },
    currentRound: {
      id: `${id}-r`, number: 1, status: over.status ?? "todo", ownerId: over.dono ?? "p1", startsAt: inicio, dueAt: fim, openedAt: inicio, openedBy: { type: "user", id: null },
      endedAt: null, endReason: null, cancelReason: null, completedAt: null, completedBy: null, outcome: null, nextActivityId: null,
    },
  } as Activity;
}

test("estado: concluída, atrasada (prazo passou) e pendente", () => {
  assert.equal(estadoDaAtividade(atividade("a", { inicio: "2026-12-18T13:00:00Z", status: "done" }), AGORA), "concluida");
  assert.equal(estadoDaAtividade(atividade("b", { inicio: "2026-12-18T11:00:00Z", fim: "2026-12-18T12:00:00Z" }), AGORA), "atrasada");
  assert.equal(estadoDaAtividade(atividade("c", { inicio: "2026-12-18T17:00:00Z", fim: "2026-12-18T18:00:00Z" }), AGORA), "pendente");
});

test("formata no fuso de Manaus", () => {
  assert.equal(prazoCurto("2026-12-18T14:00:00Z"), "18 dez · 10:00");
  assert.equal(prazoCurto("2026-12-05T03:30:00Z"), "4 dez · 23:30");
});

test("duração e início relativo", () => {
  assert.equal(duracaoPorExtenso("2026-12-18T14:00:00Z", "2026-12-18T15:00:00Z"), "1 hora");
  assert.equal(duracaoPorExtenso("2026-12-18T14:00:00Z", "2026-12-18T15:30:00Z"), "1 hora e 30 min");
  assert.equal(duracaoPorExtenso("2026-12-18T14:00:00Z", "2026-12-18T14:00:00Z"), "Sem duração");
  assert.equal(inicioRelativo("2026-12-18T15:00:00Z", AGORA), "começa em 2 horas");
  assert.equal(inicioRelativo("2026-12-17T13:00:00Z", AGORA), "começou há 1 dia");
  assert.equal(atrasoPorExtenso("2026-12-17T13:00:00Z", AGORA), "Atrasada há 1 dia");
});

const LISTA = [
  atividade("visita", { titulo: "Visita técnica", tipo: "visit", inicio: "2026-12-18T14:00:00Z", fim: "2026-12-18T15:00:00Z", dono: "ana" }),
  atividade("ligar", { titulo: "Ligar para Marina", tipo: "call", inicio: "2026-12-17T18:30:00Z", fim: "2026-12-17T19:00:00Z", dono: "lucas" }),
  atividade("proposta", { titulo: "Reunião de proposta", tipo: "meeting", inicio: "2026-12-19T13:00:00Z", fim: "2026-12-19T14:00:00Z", dono: "ana" }),
  atividade("feita", { titulo: "Enviar contrato", inicio: "2026-12-16T20:00:00Z", status: "done", dono: "bruno" }),
  atividade("janeiro", { titulo: "Revisar kit", inicio: "2027-01-05T19:00:00Z", dono: "bruno" }),
];
const contexto = { agora: AGORA, nomeDoAlvo: (a: Activity) => (a.id === "proposta" ? "Hotel Mar Verde" : "Solar Ponta Negra") };

test("segmentos e contagens", () => {
  assert.deepEqual(contarPorEstado(LISTA, AGORA), { total: 5, pendentes: 3, atrasadas: 1 });
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, segmento: "atrasadas" }, contexto).map((a) => a.id), ["ligar"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, segmento: "proximas" }, contexto).map((a) => a.id), ["visita", "ligar", "proposta", "janeiro"]);
});

test("busca ignora acento e caixa, e olha o nome do negócio", () => {
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, busca: "REUNIAO" }, contexto).map((a) => a.id), ["proposta"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, busca: "mar verde" }, contexto).map((a) => a.id), ["proposta"]);
});

test("filtros de responsável, tipo e período", () => {
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, responsavelId: "ana" }, contexto).map((a) => a.id), ["visita", "proposta"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, tipo: "call" }, contexto).map((a) => a.id), ["ligar"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, periodo: "hoje" }, contexto).map((a) => a.id), ["visita"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, periodo: "7dias" }, contexto).map((a) => a.id), ["visita", "proposta"]);
  assert.deepEqual(filtrarAtividades(LISTA, { ...FILTROS_INICIAIS, periodo: "30dias" }, contexto).map((a) => a.id), ["ligar", "feita"]);
});

test("ordena por prazo e agrupa por mês", () => {
  const ordenadas = ordenarPorPrazo(LISTA);
  assert.deepEqual(ordenadas.map((a) => a.id), ["feita", "ligar", "visita", "proposta", "janeiro"]);
  const grupos = agruparPorMes(ordenadas);
  assert.deepEqual(grupos.map((g) => [g.titulo, g.atividades.length]), [["Dezembro de 2026", 4], ["Janeiro de 2027", 1]]);
  assert.equal(rotuloDosMeses(grupos), "Dezembro e janeiro");
});

test("agenda: abertas por prazo, concluídas no fim", () => {
  assert.deepEqual(ordenarAgenda(LISTA).map((a) => a.id), ["ligar", "visita", "proposta", "janeiro", "feita"]);
});

test("paginação", () => {
  const itens = Array.from({ length: 48 }, (_, i) => i);
  const pagina = paginar(itens, 2, 6);
  assert.deepEqual([pagina.primeiro, pagina.ultimo, pagina.totalDePaginas, pagina.itens.length], [7, 12, 8, 6]);
  assert.equal(paginar(itens, 99, 6).pagina, 8);
  assert.deepEqual(paginar([], 1, 6), { itens: [], pagina: 1, totalDePaginas: 1, primeiro: 0, ultimo: 0 });
});

test("histórico: criada, reagendada e concluída", () => {
  const base = atividade("x", { inicio: "2026-12-17T14:00:00Z" });
  const reagendada = atividade("x", { inicio: "2026-12-18T14:00:00Z" });
  const eventos = eventosDoHistorico([
    { id: "1", kind: "created", occurredAt: "2026-12-15T13:12:00Z", actor: { type: "user", id: "ana" }, snapshot: base },
    { id: "2", kind: "updated", occurredAt: "2026-12-16T21:40:00Z", actor: { type: "user", id: "ana" }, snapshot: reagendada },
    { id: "3", kind: "completed", occurredAt: "2026-12-18T15:00:00Z", actor: { type: "user", id: "ana" }, snapshot: reagendada },
  ], (id) => (id === "ana" ? "Ana Souza" : "Alguém"));
  assert.deepEqual(eventos.map((e) => e.texto), ["Criada por Ana Souza", "Reagendada de 17 dez para 18 dez", "Concluída por Ana Souza"]);
  assert.deepEqual(eventos.map((e) => e.cor), ["verde", "ambar", "verde"]);
});

test("desempenho: por responsável, entregas no prazo e concluídas por semana", () => {
  const feita = (id: string, fim: string, concluidaEm: string, dono: string) => {
    const a = atividade(id, { inicio: fim, fim, status: "done", dono });
    a.currentRound.completedAt = new Date(concluidaEm).toISOString();
    return a;
  };
  const lista = [
    feita("a", "2026-12-17T14:00:00Z", "2026-12-17T13:00:00Z", "ana"),
    feita("b", "2026-12-10T14:00:00Z", "2026-12-12T13:00:00Z", "ana"),
    atividade("c", { inicio: "2026-12-16T14:00:00Z", dono: "ana" }),
    atividade("d", { inicio: "2026-12-19T14:00:00Z", dono: "bruno" }),
    atividade("velha", { inicio: "2026-10-01T14:00:00Z", dono: "bruno" }),
    atividade("cancelada", { inicio: "2026-12-15T14:00:00Z", status: "cancelled", dono: "ana" }),
  ];
  assert.deepEqual(atividadesPorResponsavel(lista, AGORA), [
    { responsavelId: "ana", concluidas: 2, pendentes: 0, atrasadas: 1, total: 3 },
    { responsavelId: "bruno", concluidas: 0, pendentes: 1, atrasadas: 0, total: 1 },
  ]);
  assert.deepEqual(entregasNoPrazo(lista), { noPrazo: 1, atrasadas: 1, canceladas: 1, total: 3 });
  assert.deepEqual(concluidasPorSemana(lista, AGORA), [0, 0, 0, 0, 0, 2]);
});

test("atividade cancelada: estado, ordem na agenda, segmento Próximas e histórico", () => {
  const cancelada = atividade("x", { inicio: "2026-12-20T14:00:00Z", status: "cancelled" });
  const aberta = atividade("y", { inicio: "2026-12-19T14:00:00Z" });
  assert.equal(estadoDaAtividade(cancelada, AGORA), "cancelada");
  assert.deepEqual(ordenarAgenda([cancelada, aberta]).map((a) => a.id), ["y", "x"]);
  const contexto = { agora: AGORA, nomeDoAlvo: () => "" };
  assert.deepEqual(filtrarAtividades([cancelada, aberta], { ...FILTROS_INICIAIS, segmento: "proximas" }, contexto).map((a) => a.id), ["y"]);
  assert.deepEqual(filtrarAtividades([cancelada, aberta], { ...FILTROS_INICIAIS, estado: "cancelada" }, contexto).map((a) => a.id), ["x"]);
  const eventos = eventosDoHistorico([
    { id: "1", kind: "created", occurredAt: "2026-12-15T12:00:00Z", actor: { type: "user", id: "ana" }, snapshot: aberta },
    { id: "2", kind: "cancelled", occurredAt: "2026-12-16T12:00:00Z", actor: { type: "user", id: "ana" }, snapshot: cancelada },
  ], () => "Ana Souza");
  assert.deepEqual(eventos.map((e) => e.texto), ["Criada por Ana Souza", "Cancelada por Ana Souza"]);
});

test("sem prazo: nunca atrasada; tipos novos têm rótulo e filtro", () => {
  const semPrazo = atividade("s", { inicio: "2026-12-01T14:00:00Z", tipo: "whatsapp" });
  semPrazo.currentRound.dueAt = null;
  assert.equal(estadoDaAtividade(semPrazo, AGORA), "pendente");
  const contexto = { agora: AGORA, nomeDoAlvo: () => "" };
  assert.deepEqual(filtrarAtividades([semPrazo], { ...FILTROS_INICIAIS, tipo: "whatsapp" }, contexto).map((a) => a.id), ["s"]);
  assert.deepEqual(filtrarAtividades([semPrazo], { ...FILTROS_INICIAIS, tipo: "email" }, contexto), []);
  assert.deepEqual(filtrarAtividades([atividade("t", { inicio: "2026-12-20T14:00:00Z", tipo: "task" })], { ...FILTROS_INICIAIS, tipo: "internal_task" }, contexto).map((a) => a.id), ["t"]);
  assert.deepEqual(TIPOS_DO_FIGMA.map((t) => t.rotulo), ["Visita", "Ligação", "Reunião", "E-mail", "WhatsApp", "Tarefa interna"]);
});

test("10I agenda no próximo dia útil, das 9h às 18h de Manaus", () => {
  // 18/12/2026 é sexta: o próximo dia útil é segunda, 21/12.
  assert.deepEqual(proximoDiaUtil(AGORA), { startsAt: "2026-12-21T13:00:00.000Z", dueAt: "2026-12-21T22:00:00.000Z" });
  assert.equal(proximoDiaUtil(new Date("2026-12-22T13:00:00Z")).startsAt, "2026-12-23T13:00:00.000Z");
});

test("nova tarefa: só oferece o alvo que a pessoa pode criar, com lead aberto e cliente ativo", () => {
  const negocios = { d2: { titulo: "Zeta", etapa: "Contato", aberto: true }, d1: { titulo: "Alfa", etapa: "Visita", aberto: true }, d3: { titulo: "Perdido", etapa: "Visita", aberto: false } };
  const clientes = { c1: "Mercado Sintético", c2: "Cliente Parado" };
  const todas = opcoesDeAlvoDaTarefa(negocios, clientes, ["c2"], { deal: true, client: true });
  assert.deepEqual(todas.map((opcao) => [opcao.grupo, opcao.value, opcao.label]), [["Leads", "deal:d1", "Alfa"], ["Leads", "deal:d2", "Zeta"], ["Clientes", "client:c1", "Mercado Sintético"]]);
  assert.deepEqual(opcoesDeAlvoDaTarefa(negocios, clientes, [], { deal: false, client: true }).map((opcao) => opcao.value), ["client:c2", "client:c1"]);
  assert.deepEqual(opcoesDeAlvoDaTarefa(negocios, clientes, [], { deal: false, client: false }), []);
  assert.deepEqual(alvoDaOpcao("deal:d1"), { kind: "deal", dealId: "d1" });
  assert.deepEqual(alvoDaOpcao("client:c1"), { kind: "client", clientId: "c1" });
  assert.equal(alvoDaOpcao(""), null);
});

test("lead arquivado entra com o nome, mas não recebe tarefa nova", () => {
  const negocio = { id: "d1", title: "Alfa", pipelineId: "p", stageId: "s", status: "open" as const, owner: { id: "p1", name: "Ana" }, createdAt: "2026-12-01T12:00:00.000Z" };
  const etapas = new Map([["s", "Visita"]]);
  assert.equal(negocioDaAgenda({ ...negocio, archivedAt: null }, etapas).aberto, true);
  const arquivado = negocioDaAgenda({ ...negocio, archivedAt: "2026-12-10T12:00:00.000Z" }, etapas);
  assert.deepEqual([arquivado.titulo, arquivado.etapa, arquivado.aberto], ["Alfa", "Visita", false]);
});

test("nova tarefa: a busca oferece o cliente achado na API, mesmo fora da lista inicial", () => {
  const negocios = { d1: { titulo: "Usina da padaria", etapa: "Proposta", aberto: true } };
  const iniciais = { c1: "Alfa" };
  const pode = { deal: true, client: true };
  const achados = [{ id: "c150", name: "Zeta Mercado" }];
  assert.deepEqual(opcoesDeAlvoNaBusca(negocios, "zet", iniciais, [], achados, pode).map((o) => o.value), ["client:c150"]);
  // O servidor busca também por contato e documento: o que ele devolve não é filtrado de novo pelo nome.
  assert.deepEqual(opcoesDeAlvoNaBusca(negocios, "maria", iniciais, [], achados, pode).map((o) => o.value), ["client:c150"]);
  assert.deepEqual(opcoesDeAlvoNaBusca(negocios, "padaria", iniciais, [], [], pode).map((o) => o.value), ["deal:d1"]);
  assert.deepEqual(opcoesDeAlvoNaBusca(negocios, "", iniciais, [], null, pode).map((o) => o.value), ["deal:d1", "client:c1"]);
  assert.deepEqual(opcoesDeAlvoNaBusca(negocios, "zet", iniciais, [], achados, { deal: true, client: false }), []);
});

test("agenda: os clientes citados nas atividades que ainda não têm nome são pedidos uma vez cada", () => {
  const doCliente = (id: string, clientId: string): Activity => ({ ...atividade(id, { inicio: "2026-12-18T13:00:00Z" }), target: { kind: "client", clientId } });
  const lista = [doCliente("a", "c150"), doCliente("b", "c150"), doCliente("c", "c1"), atividade("d", { inicio: "2026-12-18T13:00:00Z" })];
  assert.deepEqual(clientesSemNome(lista, { c1: "Alfa" }), ["c150"]);
});
