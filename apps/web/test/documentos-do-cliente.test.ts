import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { carregarNegociosParaEnvio } from "../app/components/clientes/ficha/documentos-dados.ts";

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

const negocio = (n: number, createdAt: string) => ({
  id: `00000000-0000-4000-8000-00000000001${n}`, number: n, title: `Negócio ${n}`, status: "open",
  pipelineId: CLIENTE, pipelineName: "Energia", stageId: CLIENTE, stageName: "Novo", solar: false, createdAt, archived: false,
});

test("os negócios para o envio vêm de uma consulta só, do mais recente ao mais antigo", async () => {
  const chamadas: string[] = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return Response.json({ deals: [negocio(1, "2026-12-01T12:00:00.000Z"), negocio(2, "2026-12-20T12:00:00.000Z")], projects: [], proposals: [], failures: 0 });
  };
  assert.deepEqual((await carregarNegociosParaEnvio(CLIENTE))?.map((n) => n.titulo), ["Negócio 2", "Negócio 1"]);
  assert.deepEqual(chamadas, [`/api/clientes/${CLIENTE}/negocios`]);
});

test("falha na consulta não vira cliente sem negócio", async () => {
  globalThis.fetch = async () => Response.json({ codigo: "ERRO", mensagem: "Falhou" }, { status: 500 });
  assert.equal(await carregarNegociosParaEnvio(CLIENTE), null);
});

test("o documento não vai para lead arquivado, mesmo sendo o mais recente", async () => {
  globalThis.fetch = async () => Response.json({ deals: [negocio(1, "2026-12-01T12:00:00.000Z"), { ...negocio(2, "2026-12-20T12:00:00.000Z"), archived: true }], projects: [], proposals: [], failures: 0 });
  assert.deepEqual((await carregarNegociosParaEnvio(CLIENTE))?.map((n) => n.titulo), ["Negócio 1"]);
});
