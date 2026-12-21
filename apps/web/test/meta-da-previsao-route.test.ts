import assert from "node:assert/strict";
import { afterEach, it } from "node:test";

import { PUT } from "../app/api/pipelines/meta-da-previsao/[companyId]/route.ts";

const fetchOriginal = globalThis.fetch;
const baseOriginal = process.env.API_INTERNAL_URL;

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  if (baseOriginal === undefined) delete process.env.API_INTERNAL_URL;
  else process.env.API_INTERNAL_URL = baseOriginal;
});

const definir = (companyId: string, body: string) =>
  PUT(new Request(`http://localhost:3000/api/pipelines/meta-da-previsao/${companyId}`, {
    method: "PUT", body, headers: { origin: "http://localhost:3000", cookie: "sid=sessao-sintetica" },
  }), { params: Promise.resolve({ companyId }) });

it("encaminha a meta de cada empresa do grupo, pela chave, e preserva a resposta da API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  for (const empresa of ["waze", "plugga"]) {
    const body = JSON.stringify({ quarterlyGoal: "4400000" });
    let chamada = "";
    globalThis.fetch = async (url, init) => {
      chamada = String(url);
      assert.equal(init?.method, "PUT");
      assert.equal(init?.body, body);
      return Response.json({ companyId: empresa, quarterlyGoal: "4400000.00" });
    };
    const resposta = await definir(empresa, body);
    assert.equal(resposta.status, 200);
    assert.equal(chamada, `http://api.test/pipelines/meta-da-previsao/${empresa}`);
  }
});

it("recusa empresa fora do catálogo com 400, sem chamar a API", async () => {
  process.env.API_INTERNAL_URL = "http://api.test";
  globalThis.fetch = async () => { throw new Error("a API não deveria ser chamada"); };
  for (const empresa of ["outra", "..", "waze/../x", ""]) {
    const resposta = await definir(empresa, "{}");
    assert.equal(resposta.status, 400, empresa);
  }
});
