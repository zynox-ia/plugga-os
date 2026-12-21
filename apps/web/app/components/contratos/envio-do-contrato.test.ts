import assert from "node:assert/strict";
import { test } from "node:test";

import { criarEEnviarContrato, MENSAGEM_NAO_ENVIADO } from "./envio-do-contrato.ts";

const criado = async () => ({ ok: true as const, data: { id: "c1" } });
const recusado = async () => ({ ok: false as const, message: "transição inválida" });

test("cria e envia: concluído com o id criado", async () => {
  const enviados: string[] = [];
  const resultado = await criarEEnviarContrato({
    idJaCriado: null,
    criar: criado,
    enviar: async (id) => { enviados.push(id); return { ok: true }; },
  });
  assert.deepEqual(resultado, { tipo: "concluido", id: "c1" });
  assert.deepEqual(enviados, ["c1"]);
});

test("criação recusada: devolve a mensagem da API e não tenta enviar", async () => {
  const resultado = await criarEEnviarContrato({
    idJaCriado: null,
    criar: recusado,
    enviar: async () => assert.fail("não devia enviar"),
  });
  assert.deepEqual(resultado, { tipo: "nao-criado", mensagem: "transição inválida" });
});

test("mudança de situação recusada: não conclui e avisa que o contrato ficou Em revisão", async () => {
  const resultado = await criarEEnviarContrato({ idJaCriado: null, criar: criado, enviar: recusado });
  assert.deepEqual(resultado, { tipo: "nao-enviado", id: "c1", mensagem: MENSAGEM_NAO_ENVIADO });
  assert.match(MENSAGEM_NAO_ENVIADO, /criado.*Em revisão.*não foi enviado para assinatura/);
});

test("falha inesperada no envio também guarda o id criado", async () => {
  const resultado = await criarEEnviarContrato({
    idJaCriado: null,
    criar: criado,
    enviar: async () => { throw new Error("rede"); },
  });
  assert.equal(resultado.tipo, "nao-enviado");
});

test("ao repetir, não cria de novo: só tenta o envio do contrato já criado", async () => {
  const enviados: string[] = [];
  const resultado = await criarEEnviarContrato({
    idJaCriado: "c1",
    criar: async () => assert.fail("não devia criar de novo"),
    enviar: async (id) => { enviados.push(id); return { ok: true }; },
  });
  assert.deepEqual(resultado, { tipo: "concluido", id: "c1" });
  assert.deepEqual(enviados, ["c1"]);
});
