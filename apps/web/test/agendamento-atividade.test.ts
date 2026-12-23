import assert from "node:assert/strict";
import { test } from "node:test";
import { alteracoesDoAgendamento, horarioDaPessoa, instanteDaPessoa, validarHorarioDaAtividade } from "../app/lib/agendamento-atividade.ts";

test("agenda em Manaus preserva o horário mesmo na virada UTC", () => {
  assert.equal(instanteDaPessoa("2026-11-09T23:30"), "2026-11-10T03:30:00.000Z");
  assert.equal(horarioDaPessoa("2026-11-10T03:30:00.000Z"), "2026-11-09T23:30");
  assert.equal(horarioDaPessoa("2026-11-10T00:15:00+02:00"), "2026-11-09T18:15");
});

test("recusa dias impossíveis e horário incompleto, sem normalizar silenciosamente", () => {
  for (const valor of ["2026-02-29T10:00", "2028-04-31T10:00", "2026-11-09T24:00", "2026-11-09T10:60", "2026-11-09", "", "2026-11-09T10:00Z"]) {
    assert.equal(instanteDaPessoa(valor), null, valor);
  }
  assert.equal(instanteDaPessoa("2028-02-29T00:00"), "2028-02-29T04:00:00.000Z");
});

test("prazo opcional usa o agendamento e prazo anterior é recusado", () => {
  assert.deepEqual(validarHorarioDaAtividade("2026-11-09T23:30", ""), {});
  assert.deepEqual(validarHorarioDaAtividade("2026-11-09T23:30", "2026-11-10T00:00"), {});
  assert.ok(validarHorarioDaAtividade("2026-11-09T23:30", "2026-11-09T23:29").dueAt);
  assert.ok(validarHorarioDaAtividade("2026-02-29T10:00", "").startsAt);
  assert.ok(validarHorarioDaAtividade("2026-11-09T10:00", "2026-11-09T24:00").dueAt);
});

test("editar notas de atividade do processo omite agenda protegida e não altera segundos de um agendamento manual", () => {
  const original = { title: "Conferir conta", notes: "", priority: "normal" as const, origin: "process" as const,
    currentRound: { ownerId: "pessoa", startsAt: "2026-11-09T14:00:37.000Z", dueAt: "2026-11-09T22:00:45.000Z" } };
  const dados = { type: "task" as const, title: original.title, notes: "Conta conferida.", priority: original.priority, ownerId: "pessoa", startsAt: "2026-11-09T14:00:00.000Z", dueAt: "2026-11-09T22:00:00.000Z" };
  assert.deepEqual(alteracoesDoAgendamento(original, dados), { notes: "Conta conferida." });
  assert.deepEqual(alteracoesDoAgendamento({ ...original, origin: "manual" }, dados), { notes: "Conta conferida." });
  assert.deepEqual(alteracoesDoAgendamento({ ...original, origin: "manual" }, { ...dados, dueAt: "2026-11-09T22:30:00.000Z" }), { notes: "Conta conferida.", dueAt: "2026-11-09T22:30:00.000Z" });
});

test("remover o prazo de uma tarefa manual manda dueAt null; criar um prazo onde não havia manda a data", () => {
  const manual = { title: "Ligar", notes: "", priority: "normal" as const, origin: "manual" as const,
    currentRound: { ownerId: "pessoa", startsAt: "2026-11-09T14:00:00.000Z", dueAt: "2026-11-09T22:00:00.000Z" as string | null } };
  const dados = { type: "call" as const, title: "Ligar", notes: "", priority: "normal" as const, ownerId: "pessoa", startsAt: "2026-11-09T14:00:00.000Z" };
  assert.deepEqual(alteracoesDoAgendamento(manual, { ...dados, dueAt: null }), { dueAt: null });
  assert.deepEqual(alteracoesDoAgendamento(manual, dados), { dueAt: null });
  const semPrazo = { ...manual, currentRound: { ...manual.currentRound, dueAt: null } };
  assert.deepEqual(alteracoesDoAgendamento(semPrazo, dados), {});
  assert.deepEqual(alteracoesDoAgendamento(semPrazo, { ...dados, dueAt: "2026-11-10T22:00:00.000Z" }), { dueAt: "2026-11-10T22:00:00.000Z" });
});
