import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import { GET as listar } from "../app/api/financeiro/relatorios/salvos/route.ts";
import { DELETE as apagar } from "../app/api/financeiro/relatorios/salvos/[id]/route.ts";

/** Os proxies que as janelas Novo relatório e Novo modelo usam (PLU-360): ler os modelos da equipe e apagar um modelo. */
const fetchOriginal = globalThis.fetch;
const baseOriginal = process.env.API_INTERNAL_URL;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (baseOriginal === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = baseOriginal;
});

const ID = "00000000-0000-4000-8000-000000000010";
const pedido = (caminho: string, init: RequestInit = {}) => new Request(`http://localhost:3000${caminho}`, { headers: { cookie: "sid=sessao-sintetica", origin: "http://localhost:3000" }, ...init });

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

it("a leitura dos salvos leva a espécie e o cookie, sem cache", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "http://api.test/financeiro/relatorios/salvos?especie=modelo");
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("cookie"), "sid=sessao-sintetica");
    return Response.json({ hoje: "2026-12-22", itens: [], total: 0 });
  };
  const resposta = await comPortaoAberto(() => listar(pedido("/api/financeiro/relatorios/salvos?especie=modelo")));
  assert.equal(resposta.status, 200);
  assert.match(resposta.headers.get("cache-control") ?? "", /no-store/);
});

it("apagar leva o id e a origem, devolve o 204 da API e recusa id inválido sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  let chamadas = 0;
  globalThis.fetch = async (url, init) => {
    chamadas += 1;
    assert.equal(String(url), `http://api.test/financeiro/relatorios/salvos/${ID}`);
    assert.equal(init?.method, "DELETE");
    return new Response(null, { status: 204 });
  };
  const apagado = await comPortaoAberto(() => apagar(pedido(`/api/financeiro/relatorios/salvos/${ID}`, { method: "DELETE" }), { params: Promise.resolve({ id: ID }) }));
  assert.equal(apagado.status, 204);
  assert.equal(chamadas, 1);
  const invalido = await comPortaoAberto(() => apagar(pedido("/api/financeiro/relatorios/salvos/x", { method: "DELETE" }), { params: Promise.resolve({ id: "x" }) }));
  assert.equal(invalido.status, 400);
  assert.equal(chamadas, 1);
});

it("a recusa da API (403 de quem não é o autor) volta intacta", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => Response.json({ codigo: "ACESSO_NEGADO", mensagem: "Só o autor apaga." }, { status: 403 });
  const resposta = await comPortaoAberto(() => apagar(pedido(`/api/financeiro/relatorios/salvos/${ID}`, { method: "DELETE" }), { params: Promise.resolve({ id: ID }) }));
  assert.equal(resposta.status, 403);
});
