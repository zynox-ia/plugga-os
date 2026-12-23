import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import { POST as exportar } from "../app/api/financeiro/centro-de-custo/exportar/route.ts";
import { GET as vencimentos } from "../app/api/financeiro/centro-de-custo/clientes/[clienteId]/vencimentos/route.ts";

/** Os proxies da tela de Centro de custo: exportar o resumo dos projetos marcados e ler os próximos vencimentos de um cliente. */
const fetchOriginal = globalThis.fetch;
const baseOriginal = process.env.API_INTERNAL_URL;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (baseOriginal === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = baseOriginal;
});

const ID = "00000000-0000-4000-8000-000000000010";
const contexto = (clienteId: string) => ({ params: Promise.resolve({ clienteId }) });

it("exportar leva o corpo e o cookie e devolve o arquivo da API com o nome dele", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "http://api.test/financeiro/centro-de-custo/exportar");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("cookie"), "sid=sessao-sintetica");
    assert.deepEqual(JSON.parse(String(init?.body)), { ids: [ID], formato: "csv" });
    return new Response("projeto;resultado\n", { status: 200, headers: { "content-type": "text/csv", "content-disposition": 'attachment; filename="resumo.csv"' } });
  };
  const pedido = new Request("http://localhost:3000/api/financeiro/centro-de-custo/exportar", {
    method: "POST", headers: { cookie: "sid=sessao-sintetica", "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ ids: [ID], formato: "csv" }),
  });
  const resposta = await exportar(pedido);
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get("content-disposition"), 'attachment; filename="resumo.csv"');
  assert.equal(resposta.headers.get("cache-control"), "private, no-store");
  assert.equal(await resposta.text(), "projeto;resultado\n");
});

it("exportar devolve a recusa da API e recusa a origem de fora sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => Response.json({ codigo: "RECUSADO", message: "sem acesso" }, { status: 403 });
  const dentro = new Request("http://localhost:3000/api/financeiro/centro-de-custo/exportar", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: "{}" });
  assert.equal((await exportar(dentro)).status, 403);
  globalThis.fetch = async () => assert.fail("não deveria chamar a API");
  const fora = new Request("http://localhost:3000/api/financeiro/centro-de-custo/exportar", { method: "POST", headers: { "content-type": "application/json", origin: "https://outro.exemplo" }, body: "{}" });
  assert.equal((await exportar(fora)).status, 403);
});

it("vencimentos encaminha o id e o cookie, e a resposta sai sem cache", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `http://api.test/financeiro/centro-de-custo/clientes/${ID}/vencimentos`);
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("cookie"), "sid=sessao-sintetica");
    return Response.json({ itens: [] });
  };
  const resposta = await vencimentos(new Request(`http://localhost:3000/api/financeiro/centro-de-custo/clientes/${ID}/vencimentos`, { headers: { cookie: "sid=sessao-sintetica" } }), contexto(ID));
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await resposta.json(), { itens: [] });
});

it("vencimentos: um id que não é identificador vira 400 sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => assert.fail("não deveria chamar a API");
  for (const ruim of ["..", "a%2Fb", "sem-cliente", "x/../../auth"]) {
    const resposta = await vencimentos(new Request("http://localhost:3000/api/financeiro/centro-de-custo/clientes/x/vencimentos"), contexto(ruim));
    assert.equal(resposta.status, 400, ruim);
  }
});
