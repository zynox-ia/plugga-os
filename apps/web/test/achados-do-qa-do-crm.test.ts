import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bloqueioDoGanho, clientesDoMesmoDocumento, descricaoDoRetorno, detalheDoCandidato } from "../app/lib/achados-do-pipeline.ts";

const fonte = (caminho: string) => readFileSync(new URL(`../app/components/pipelines/${caminho}`, import.meta.url), "utf8");

const candidato = (matchedOn: ("document" | "email")[]) => ({
  id: "00000000-0000-4000-8000-000000001005", name: "Cliente sintético", personType: "pj" as const, matchedOn, city: null, state: null, active: true,
});

test("recusa de criação por documento repetido entrega só o dono do documento ao passo Vincular", () => {
  const dono = candidato(["document"]);
  assert.deepEqual(clientesDoMesmoDocumento({ mensagem: "x", porCampo: {}, candidatos: [dono, candidato(["email"])] }), [dono]);
  assert.deepEqual(clientesDoMesmoDocumento({ mensagem: "x", porCampo: {} }), []);
});

test("Ganho é recusado no início quando as pendências já trazem a vistoria", () => {
  assert.equal(bloqueioDoGanho([{ code: "visita.vistoria", message: "Conclua a vistoria antes de avançar." }]), "Conclua a vistoria antes de avançar.");
  assert.equal(bloqueioDoGanho([{ code: "proposta.visita", message: "Solicite uma OS de visita antes de avançar." }]), null);
  assert.equal(bloqueioDoGanho([]), null);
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

// Sem o ref, o mousedown da caixa tratava o próprio campo como "fora" e impedia selecionar o texto com o mouse.
test("Campo de várias linhas: o ref é do próprio textarea, e o mouse seleciona o texto", () => {
  assert.match(fonte("campos-solar.tsx"), /<textarea ref=\{ligar\} /);
});

test("o dono do documento aparece com o documento, nunca como \"Sem documento\"", () => {
  const dono = candidato(["document"]);
  assert.equal(detalheDoCandidato({ ...dono, documentDisplay: "99.999.000/0001-04" }), "99.999.000/0001-04");
  assert.equal(detalheDoCandidato({ ...dono, city: "Manaus" }), "Mesmo documento do lead · Manaus");
  // O que vem da busca continua como era.
  assert.equal(detalheDoCandidato({ city: "Manaus", primaryContactName: "Ana", documentDisplay: "99.999.000/0001-04" }), "Ana · Manaus");
  assert.equal(detalheDoCandidato({ city: null }), "Sem documento");
});

test("no celular o título das janelas de projeto quebra em vez de ser cortado", () => {
  const css = readFileSync(new URL("../app/components/pipelines/novo-projeto-solar-modal.module.css", import.meta.url), "utf8");
  assert.match(css.slice(css.indexOf("@media (max-width: 600px)")), /\.titulos h2 \{ font-size: 20px; white-space: normal; \}/);
});
