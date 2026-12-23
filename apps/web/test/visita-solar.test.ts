import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { FalhaVisita, solicitarVisitaSolar } from "../app/lib/visita-solar.ts";

const dealId = "00000000-0000-4000-8000-000000000001";
const dados = { requestId: "00000000-0000-4000-8000-000000000002", version: 1, proposalId: "00000000-0000-4000-8000-000000000003", projectId: "00000000-0000-4000-8000-000000000004", tecnicoId: "00000000-0000-4000-8000-000000000005", data: "2099-01-15", horario: "14:30", local: "Local sintético" };
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

test("preserva a mesma solicitação ao tentar novamente após falha de conexão", async () => {
  const enviados: string[] = [];
  globalThis.fetch = async (_url, init) => {
    enviados.push(String(init?.body));
    if (enviados.length === 1) throw new TypeError("sem conexão");
    return Response.json({ id: dados.requestId, codigo: "OS-001", dealId });
  };
  await assert.rejects(solicitarVisitaSolar(dealId, dados), (erro) => erro instanceof FalhaVisita && erro.incerta);
  assert.equal((await solicitarVisitaSolar(dealId, dados)).codigo, "OS-001");
  assert.deepEqual(enviados, [JSON.stringify(dados), JSON.stringify(dados)]);
});

test("distingue recusa confirmada de resposta que pode ter sido processada", async () => {
  globalThis.fetch = async () => Response.json({ message: "Dados inválidos" }, { status: 400 });
  await assert.rejects(solicitarVisitaSolar(dealId, dados), (erro) => erro instanceof FalhaVisita && !erro.incerta);
  globalThis.fetch = async () => new Response("incompleto", { status: 200 });
  await assert.rejects(solicitarVisitaSolar(dealId, dados), (erro) => erro instanceof FalhaVisita && erro.incerta);
});
