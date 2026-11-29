import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import { GET as projetoDoCentro } from "../app/api/financeiro/centro-de-custo/[projetoId]/route.ts";

/** O proxy do detalhe do projeto (PLU-362): leva o cookie, valida o id antes de chamar a API e devolve a resposta dela intacta. */
const fetchOriginal = globalThis.fetch;
const baseOriginal = process.env.API_INTERNAL_URL;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (baseOriginal === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = baseOriginal;
});

const ID = "00000000-0000-4000-8000-000000000010";
const pedido = (id: string) => new Request(`http://localhost:3000/api/financeiro/centro-de-custo/${id}`, { headers: { cookie: "sid=sessao-sintetica" } });
const contexto = (projetoId: string) => ({ params: Promise.resolve({ projetoId }) });

/** Portão do Financeiro aberto para o cenário (teste ou desenvolvimento); o fechado é coberto no proxy.test. */
async function comPortaoAberto<T>(fazer: () => Promise<T>): Promise<T> {
  const ambiente = process.env as Record<string, string | undefined>;
  const antes = ambiente.NODE_ENV;
  ambiente.NODE_ENV = "test";
  try {
    return await fazer();
  } finally {
    if (antes === undefined) delete ambiente.NODE_ENV;
    else ambiente.NODE_ENV = antes;
  }
}

it("encaminha o id e o cookie e devolve a resposta da API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `http://api.test/financeiro/centro-de-custo/${ID}`);
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("cookie"), "sid=sessao-sintetica");
    return Response.json({ hoje: "2026-11-27" });
  };
  const resposta = await comPortaoAberto(() => projetoDoCentro(pedido(ID), contexto(ID)));
  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { hoje: "2026-11-27" });
});

it("devolve a recusa e o não encontrado da API, para a ficha mostrar a causa", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  for (const status of [403, 404]) {
    globalThis.fetch = async () => Response.json({ codigo: "X", message: "recusado" }, { status });
    const resposta = await comPortaoAberto(() => projetoDoCentro(pedido(ID), contexto(ID)));
    assert.equal(resposta.status, status);
  }
});

it("um id que não é identificador vira 400 sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => assert.fail("não deveria chamar a API");
  for (const ruim of ["..", "a%2Fb", "usina-solar", "x/../../auth"]) {
    const resposta = await comPortaoAberto(() => projetoDoCentro(pedido(ruim), contexto(ruim)));
    assert.equal(resposta.status, 400, ruim);
  }
});
