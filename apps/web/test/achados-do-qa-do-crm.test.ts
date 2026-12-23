import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { clientesDoMesmoDocumento, descricaoDoRetorno } from "../app/lib/achados-do-pipeline.ts";

const fonte = (caminho: string) => readFileSync(new URL(`../app/components/pipelines/${caminho}`, import.meta.url), "utf8");


const candidato = (matchedOn: ("document" | "email")[]) => ({
  id: "00000000-0000-4000-8000-000000001005", name: "Cliente sintético", personType: "pj" as const, matchedOn, city: null, state: null, active: true,
});

test("recusa de criação por documento repetido entrega só o dono do documento ao passo Vincular", () => {
  const dono = candidato(["document"]);
  assert.deepEqual(clientesDoMesmoDocumento({ mensagem: "x", porCampo: {}, candidatos: [dono, candidato(["email"])] }), [dono]);
  assert.deepEqual(clientesDoMesmoDocumento({ mensagem: "x", porCampo: {} }), []);
});

test("Retornar etapa só promete retomar tarefa em pipeline com processo", () => {
  assert.match(descricaoDoRetorno(true), /tarefa original será retomada/);
  assert.doesNotMatch(descricaoDoRetorno(false), /tarefa|evidências/);
});

test("Visita agendada mostra a data da O.S., não o prazo da tarefa", () => {
  const resumo = fonte("resumo-do-lead.tsx");
  assert.match(resumo, /<dt>Visita agendada<\/dt><dd>\{diaEHora\(visitaMarcadaPara\)\}<\/dd>/);
  assert.doesNotMatch(resumo, /currentRound\.dueAt/);
});

test("Converter em cliente: razão social quebra linha e ocupa a linha inteira sem Contato", () => {
  assert.match(fonte("ganho-solar.tsx"), /valor=\{negocio\.lead\.legalName \|\| negocio\.lead\.name\} somenteLeitura quebraLinha/);
  assert.match(fonte("ganho-solar.module.css"), /\.par > :only-child \{ grid-column: 1 \/ -1; \}/);
});
