import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import { GET as exportar } from "../app/api/financeiro/relatorios/exportar/route.ts";
import { GET as opcoes } from "../app/api/financeiro/relatorios/opcoes/route.ts";
import { GET as resultado } from "../app/api/financeiro/relatorios/resultado/route.ts";
import { GET as lancamentosDaLinha } from "../app/api/financeiro/relatorios/resultado/lancamentos/route.ts";
import { POST as criar } from "../app/api/financeiro/relatorios/salvos/route.ts";
import { PATCH as editar } from "../app/api/financeiro/relatorios/salvos/[id]/route.ts";
import { GET as exportarSalvo } from "../app/api/financeiro/relatorios/salvos/[id]/exportar/route.ts";

/** Os proxies dos Relatórios (PLU-360): levam o cookie e a consulta, validam o id antes de chamar a API e devolvem a resposta dela, inclusive o arquivo. */
const fetchOriginal = globalThis.fetch;
const baseOriginal = process.env.API_INTERNAL_URL;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (baseOriginal === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = baseOriginal;
});

const ID = "00000000-0000-4000-8000-000000000010";
const COOKIE = { cookie: "sid=sessao-sintetica" };
const pedido = (caminho: string, init: RequestInit = {}) => new Request(`http://localhost:3000${caminho}`, { headers: { ...COOKIE, origin: "http://localhost:3000" }, ...init });
const contexto = (id: string) => ({ params: Promise.resolve({ id }) });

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

it("as leituras levam a consulta inteira e o cookie, e devolvem a resposta da API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  const consulta = "?modelo=categorias&atalho=mes&empresa=plugga%2Cwaze";
  const rotas = [
    { nome: "resultado", rota: resultado, caminho: "/api/financeiro/relatorios/resultado", destino: "/financeiro/relatorios/resultado" },
    { nome: "lancamentos", rota: lancamentosDaLinha, caminho: "/api/financeiro/relatorios/resultado/lancamentos", destino: "/financeiro/relatorios/resultado/lancamentos" },
    { nome: "opcoes", rota: opcoes, caminho: "/api/financeiro/relatorios/opcoes", destino: "/financeiro/relatorios/opcoes" },
  ];
  for (const { nome, rota, caminho, destino } of rotas) {
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), `http://api.test${destino}${consulta}`);
      assert.equal(init?.method, "GET");
      assert.equal(new Headers(init?.headers).get("cookie"), "sid=sessao-sintetica");
      return Response.json({ ok: nome });
    };
    const resposta = await comPortaoAberto(() => rota(pedido(`${caminho}${consulta}`)));
    assert.equal(resposta.status, 200, nome);
    assert.deepEqual(await resposta.json(), { ok: nome });
  }
});

it("devolve a recusa da API intacta, para a ficha mostrar a causa", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  for (const status of [400, 403, 404, 422]) {
    globalThis.fetch = async () => Response.json({ codigo: "X", message: "recusado" }, { status });
    const resposta = await comPortaoAberto(() => resultado(pedido("/api/financeiro/relatorios/resultado?modelo=x")));
    assert.equal(resposta.status, status);
    assert.equal(((await resposta.json()) as { message: string }).message, "recusado");
  }
});

it("criar e editar levam o corpo e a origem; o id inválido vira 400 sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  const corpo = { especie: "relatorio", nome: "Fechamento", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "http://api.test/financeiro/relatorios/salvos");
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), corpo);
    return Response.json({ id: ID }, { status: 201 });
  };
  const criada = await comPortaoAberto(() => criar(pedido("/api/financeiro/relatorios/salvos", { method: "POST", body: JSON.stringify(corpo) })));
  assert.equal(criada.status, 201);

  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `http://api.test/financeiro/relatorios/salvos/${ID}`);
    assert.equal(init?.method, "PATCH");
    return Response.json({ id: ID });
  };
  const editada = await comPortaoAberto(() => editar(pedido(`/api/financeiro/relatorios/salvos/${ID}`, { method: "PATCH", body: JSON.stringify(corpo) }), contexto(ID)));
  assert.equal(editada.status, 200);

  globalThis.fetch = async () => assert.fail("não deveria chamar a API");
  for (const ruim of ["..", "a%2Fb", "x/../../auth"]) {
    const recusada = await comPortaoAberto(() => editar(pedido("/api/financeiro/relatorios/salvos/x", { method: "PATCH", body: "{}" }), contexto(ruim)));
    assert.equal(recusada.status, 400, ruim);
    const baixar = await comPortaoAberto(() => exportarSalvo(pedido("/api/financeiro/relatorios/salvos/x/exportar?formato=csv"), contexto(ruim)));
    assert.equal(baixar.status, 400, ruim);
  }
});

it("criar de outra origem é recusado antes de chegar à API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => assert.fail("não deveria chamar a API");
  const resposta = await comPortaoAberto(() => criar(new Request("http://localhost:3000/api/financeiro/relatorios/salvos", {
    method: "POST", headers: { ...COOKIE, origin: "http://outro.test" }, body: "{}",
  })));
  assert.equal(resposta.status, 403);
});

it("a exportação repassa o arquivo com o tipo e o nome que a API mandou", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  const disposicao = "attachment; filename=\"relatorio_fechamento.csv\"; filename*=UTF-8''relatorio_fechamento.csv";
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/financeiro\/relatorios\/(salvos\/[0-9a-f-]+\/)?exportar\?formato=csv/);
    return new Response("a;b\r\n1;2\r\n", { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": disposicao, "x-content-type-options": "nosniff" } });
  };
  const salvo = await comPortaoAberto(() => exportarSalvo(pedido(`/api/financeiro/relatorios/salvos/${ID}/exportar?formato=csv`), contexto(ID)));
  assert.equal(salvo.status, 200);
  assert.equal(salvo.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(salvo.headers.get("content-disposition"), disposicao);
  assert.equal(await salvo.text(), "a;b\r\n1;2\r\n");

  const solto = await comPortaoAberto(() => exportar(pedido("/api/financeiro/relatorios/exportar?formato=csv&modelo=categorias&atalho=mes")));
  assert.equal(solto.status, 200);
  assert.equal(solto.headers.get("content-disposition"), disposicao);
});

it("toda resposta dos proxies dos relatórios sai com Cache-Control: private, no-store, a de sucesso, a recusa e o arquivo (PLU-360)", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  const esperado = "private, no-store";
  const corpoCriar = JSON.stringify({ especie: "relatorio", nome: "F", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } });
  const chamadas: [string, () => Promise<Response>][] = [
    ["resultado", () => resultado(pedido("/api/financeiro/relatorios/resultado?modelo=categorias&atalho=mes"))],
    ["lancamentos", () => lancamentosDaLinha(pedido("/api/financeiro/relatorios/resultado/lancamentos?modelo=categorias&atalho=mes"))],
    ["opcoes", () => opcoes(pedido("/api/financeiro/relatorios/opcoes?busca=a"))],
    ["criar", () => criar(pedido("/api/financeiro/relatorios/salvos", { method: "POST", body: corpoCriar }))],
    ["editar", () => editar(pedido(`/api/financeiro/relatorios/salvos/${ID}`, { method: "PATCH", body: corpoCriar }), contexto(ID))],
    ["exportar", () => exportar(pedido("/api/financeiro/relatorios/exportar?formato=csv&modelo=categorias&atalho=mes"))],
    ["exportar salvo", () => exportarSalvo(pedido(`/api/financeiro/relatorios/salvos/${ID}/exportar?formato=csv`), contexto(ID))],
  ];
  const respostas: [string, () => Response][] = [
    ["sucesso", () => Response.json({ ok: true })],
    ["recusa", () => Response.json({ codigo: "X", message: "recusado" }, { status: 403 })],
    ["arquivo", () => new Response("a;b", { status: 200, headers: { "content-type": "text/csv", "content-disposition": "attachment; filename=\"r.csv\"", "cache-control": "no-store" } })],
  ];
  for (const [nome, chamar] of chamadas) {
    for (const [situacao, responder] of respostas) {
      globalThis.fetch = async () => responder();
      const resposta = await comPortaoAberto(chamar);
      assert.equal(resposta.headers.get("cache-control"), esperado, `${nome} / ${situacao}`);
    }
  }
});

it("as recusas locais dos proxies dos relatórios também saem com Cache-Control: private, no-store: UUID inválido, origem recusada, JSON inválido e API indisponível (PLU-360)", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  const esperado = "private, no-store";
  let chamouAApi = false;
  globalThis.fetch = async () => { chamouAApi = true; throw new Error("sem conexão"); };
  const corpo = JSON.stringify({ especie: "relatorio", nome: "F", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" } });
  const locais: [string, number, () => Promise<Response>][] = [
    ["uuid inválido (editar)", 400, () => editar(pedido("/api/financeiro/relatorios/salvos/nao-e-uuid", { method: "PATCH", body: corpo }), contexto("nao-e-uuid"))],
    ["uuid inválido (exportar salvo)", 400, () => exportarSalvo(pedido("/api/financeiro/relatorios/salvos/nao-e-uuid/exportar?formato=csv"), contexto("nao-e-uuid"))],
    ["origem recusada (criar)", 403, () => criar(new Request("http://localhost:3000/api/financeiro/relatorios/salvos", { method: "POST", body: corpo, headers: { ...COOKIE, origin: "http://invasor.test" } }))],
    ["origem recusada (editar)", 403, () => editar(new Request(`http://localhost:3000/api/financeiro/relatorios/salvos/${ID}`, { method: "PATCH", body: corpo, headers: { ...COOKIE, origin: "http://invasor.test" } }), contexto(ID))],
    ["json inválido (criar)", 400, () => criar(pedido("/api/financeiro/relatorios/salvos", { method: "POST", body: "{nao-e-json" }))],
  ];
  for (const [nome, status, chamar] of locais) {
    const resposta = await comPortaoAberto(chamar);
    assert.equal(resposta.status, status, nome);
    assert.equal(resposta.headers.get("cache-control"), esperado, nome);
  }
  assert.equal(chamouAApi, false, "a recusa local não chega à API");
  // API indisponível: o fetch lança, e o 503 local sai sem cache também.
  for (const [nome, chamar] of [
    ["resultado", () => resultado(pedido("/api/financeiro/relatorios/resultado?modelo=categorias&atalho=mes"))],
    ["exportar", () => exportar(pedido("/api/financeiro/relatorios/exportar?formato=csv&modelo=categorias&atalho=mes"))],
    ["criar", () => criar(pedido("/api/financeiro/relatorios/salvos", { method: "POST", body: corpo }))],
  ] as [string, () => Promise<Response>][]) {
    const resposta = await comPortaoAberto(chamar);
    assert.equal(resposta.status, 503, nome);
    assert.equal(resposta.headers.get("cache-control"), esperado, nome);
  }
});

it("a recusa do Excel (422) chega com a mensagem, e não como arquivo", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => Response.json({ codigo: "NAO_PROCESSAVEL", message: "O Excel está indisponível por enquanto." }, { status: 422 });
  const resposta = await comPortaoAberto(() => exportarSalvo(pedido(`/api/financeiro/relatorios/salvos/${ID}/exportar?formato=xlsx`), contexto(ID)));
  assert.equal(resposta.status, 422);
  assert.equal(((await resposta.json()) as { message: string }).message, "O Excel está indisponível por enquanto.");
});
