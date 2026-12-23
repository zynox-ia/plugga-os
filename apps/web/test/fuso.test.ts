import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, test } from "node:test";

import { formatarData, formatarDataHoraCurta } from "../app/lib/format.ts";
import {
  definirFuso, deslocamentoEmMinutos, diaDaPessoa, formatadorNoFuso, fusoAtual, fusoValido, horaDaPessoa, instanteNoFuso, paraOFusoDaOperacao, paraOFusoDaPessoa, relogioNoFuso, rotuloDoFuso,
} from "../app/lib/fuso.ts";
import { descricaoNoFusoDaPessoa } from "../app/lib/ordens-de-servico.ts";
import { recorrenciaNoFusoDaPessoa } from "../app/lib/tarefas.ts";

const global = globalThis as Record<string, unknown>;

/** Simula o navegador de quem usa o fuso; a variável do módulo é trocada por `definirFuso`. */
function navegadorEm(fuso: string) {
  global.window = { location: { protocol: "http:" } };
  global.document = { cookie: "" };
  definirFuso(fuso);
}

afterEach(() => {
  if (global.window) definirFuso("America/Manaus");
  delete global.window;
  delete global.document;
});

test("a mesma reunião: 15:00 em Brasília é 14:00 em Manaus, ao ver e ao marcar", () => {
  navegadorEm("America/Sao_Paulo");
  const instante = instanteNoFuso("2026-12-21T15:00").toISOString();
  assert.equal(instante, "2026-12-21T18:00:00.000Z");
  assert.equal(horaDaPessoa(instante), "15:00");
  assert.equal(formatarDataHoraCurta(instante), "21/12/2026, 15:00");
  navegadorEm("America/Manaus");
  assert.equal(horaDaPessoa(instante), "14:00");
  assert.equal(formatarDataHoraCurta(instante), "21/12/2026, 14:00");
});

test("dia e hora mudam juntos na virada; só data continua no dia da operação", () => {
  const instante = "2026-12-22T03:30:00.000Z"; // 23:30 em Manaus, 00:30 do dia seguinte em Brasília
  navegadorEm("America/Sao_Paulo");
  assert.deepEqual([diaDaPessoa(instante), horaDaPessoa(instante)], ["2026-12-22", "00:30"]);
  assert.equal(formatarData(instante), "21/12/2026");
  assert.equal(formatarData("2026-12-21T16:00:00.000Z"), "21/12/2026");
});

test("o agendamento da O.S. vai em Manaus e volta igual, inclusive trocando de dia", () => {
  navegadorEm("America/Sao_Paulo");
  assert.deepEqual(paraOFusoDaOperacao({ data: "2026-12-22", horario: "00:30" }), { data: "2026-12-21", horario: "23:30" });
  assert.deepEqual(paraOFusoDaPessoa({ data: "2026-12-21", horario: "23:30" }), { data: "2026-12-22", horario: "00:30" });
  assert.deepEqual(paraOFusoDaOperacao({ data: "", horario: "08:00" }), { data: "", horario: "08:00" });
});

test("os textos que a API escreve em Manaus passam para o relógio da pessoa", () => {
  navegadorEm("America/Sao_Paulo");
  assert.equal(descricaoNoFusoDaPessoa({ descricao: "Agendada para 25/11 às 09:00 com Igor", agendadaPara: "2026-11-25T13:00:00.000Z" }), "Agendada para 25/11 às 10:00 com Igor");
  assert.equal(descricaoNoFusoDaPessoa({ descricao: "O.S. aberta" }), "O.S. aberta");
  assert.equal(recorrenciaNoFusoDaPessoa("Todo dia útil, até 18:00", "2026-12-21"), "Todo dia útil, até 19:00");
});

test("horário de verão de outros países: o deslocamento sai da data, não de hoje", () => {
  assert.equal(deslocamentoEmMinutos("America/New_York", new Date("2026-07-01T12:00:00Z")), -240);
  assert.equal(deslocamentoEmMinutos("America/New_York", new Date("2026-12-01T12:00:00Z")), -300);
  assert.equal(instanteNoFuso("2026-07-01T09:00", "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z");
  assert.equal(relogioNoFuso(new Date("2026-12-01T14:00:00Z"), "America/New_York"), "2026-12-01T09:00");
});

test("rótulos como no Figma, e as cidades do horário de Brasília aparecem como Brasília", () => {
  assert.equal(rotuloDoFuso("America/Sao_Paulo"), "(GMT-03:00) Brasília");
  assert.equal(rotuloDoFuso("America/Fortaleza"), "(GMT-03:00) Brasília");
  assert.equal(rotuloDoFuso("America/Manaus"), "(GMT-04:00) Manaus");
  assert.equal(rotuloDoFuso("Asia/Kolkata"), "(GMT+05:30) Kolkata");
});

test("cookie inválido não vira fuso; sem requisição vale o da operação", () => {
  for (const ruim of ["", null, undefined, "Marte/Base", "America/Sao_Paulo; Path=/", "<script>"]) assert.equal(fusoValido(ruim), false);
  assert.equal(fusoAtual(), "America/Manaus");
  navegadorEm("America/Sao_Paulo");
  const formatador = formatadorNoFuso("pt-BR", { hour: "2-digit", minute: "2-digit" });
  assert.equal(formatador.format(new Date("2026-12-21T18:00:00Z")), "15:00");
  definirFuso("America/Manaus");
  assert.equal(formatador.format(new Date("2026-12-21T18:00:00Z")), "14:00");
});

test("o Next ainda entrega os cookies da requisição pelo armazenamento que fuso.ts lê", () => {
  const caminho = createRequire(new URL("../package.json", import.meta.url)).resolve("next/dist/server/app-render/work-unit-async-storage.external");
  assert.ok(existsSync(caminho));
  assert.match(readFileSync(caminho, "utf8"), /workUnitAsyncStorage/);
});
