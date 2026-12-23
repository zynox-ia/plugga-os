import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { acessoSchema, telasPorDepartamento, type Acesso, type MembroDaEquipe } from "@plugga/shared";

import { areasDoAcesso, contarPapel, filtrarEquipe, haQuanto, mudancasDoAcesso, mudarNivel, mudarPapel, mudarPermissao, nivelDaArea, quando, resumoDaEquipe, resumoDoAcesso, temPermissao, validadeDoConvite, avisoDaFalhaDoReenvio, soNoPrimeiroClique } from "../app/lib/equipe.ts";

const ADMIN: Acesso = { plataforma: "admin", departamentos: [] };
const crm = (nivel: "leitura" | "membro" | "gerente"): Acesso => mudarNivel({ plataforma: null, departamentos: [] }, "crm", nivel, ADMIN);
const pessoa = (o: Partial<MembroDaEquipe>) => ({ name: "Ana", email: "ana@x.test", status: "active", tipo: "pessoa", acesso: crm("membro"), ...o }) as MembroDaEquipe;

test("quando e há quanto tempo, no relógio de quem lê (sem escolha, Manaus)", () => {
  const agora = new Date("2026-12-21T15:00:00Z");
  assert.equal(quando("2026-12-21T13:12:00Z", agora), "Hoje, 09:12");
  assert.equal(quando("2026-12-20T22:05:00Z", agora), "Ontem, 18:05");
  assert.equal(quando("2026-12-12T18:30:00Z", agora), "12/12, 14:30");
  assert.equal(quando("2025-11-02T14:18:00Z", agora), "02/11/2025");
  assert.equal(haQuanto("2026-12-21T14:59:40Z", agora), "agora");
  assert.equal(haQuanto("2026-12-21T14:00:00Z", agora), "há 1 hora");
  assert.equal(haQuanto("2026-12-19T14:00:00Z", agora), "há 2 dias");
  assert.match(validadeDoConvite({ enviadoEm: "2026-12-21T14:00:00Z", expiraEm: "2026-12-24T14:00:00Z" }, agora), /até 24\/12, às 10:00/);
  assert.match(validadeDoConvite({ enviadoEm: "2026-12-10T14:00:00Z", expiraEm: "2026-12-13T14:00:00Z" }, agora), /venceu/);
});

test("contagens, filtro e busca sem acento", () => {
  const lista = [pessoa({}), pessoa({ name: "José", acesso: ADMIN }), pessoa({ status: "invited" }), pessoa({ status: "disabled", acesso: crm("leitura") }), pessoa({ tipo: "agente_ia" }), pessoa({ acesso: { plataforma: "desenvolvedor", departamentos: [] } })];
  assert.equal(resumoDaEquipe(lista), "4 pessoas, 1 convite pendente e 1 agente de IA");
  assert.equal(resumoDaEquipe([pessoa({})]), "1 pessoa");
  assert.equal(contarPapel(lista, "admin"), 2);
  assert.equal(contarPapel(lista, "membro"), 1);
  assert.equal(filtrarEquipe(lista, "convites").length, 1);
  assert.deepEqual(filtrarEquipe([pessoa({ name: "Érica" }), pessoa({ name: "Fábio" }), pessoa({ name: "Bruno" })], "todos").map((m) => m.name), ["Bruno", "Érica", "Fábio"]);
  assert.deepEqual(filtrarEquipe(lista, "todos", "jose").map((m) => m.name), ["José"]);
  assert.equal(areasDoAcesso(ADMIN), "Todas as áreas");
  assert.equal(resumoDoAcesso(crm("leitura")), "Leitura em CRM");
});

test("o nível libera a área inteira, guarda as telas e recomeça a personalização", () => {
  const editar = crm("membro");
  assert.deepEqual(editar.departamentos[0]?.telas, [...telasPorDepartamento.crm]);
  const semClientes = mudarPermissao(editar, "crm", "crm.clientes", "ver", false);
  const ajustado = mudarPermissao(semClientes, "crm", "crm.contratos", "excluir", true);
  assert.equal(temPermissao(ajustado.departamentos[0]!, "crm.contratos", "excluir"), true);
  const gerir = mudarNivel(ajustado, "crm", "gerente", ADMIN);
  assert.equal(gerir.departamentos[0]?.permissoes, undefined);
  assert.equal(gerir.departamentos[0]?.telas?.includes("crm.clientes"), false);
  assert.equal(nivelDaArea(mudarNivel(gerir, "crm", "nenhum", ADMIN), "crm"), "nenhum");
  for (const acesso of [editar, ajustado, gerir]) assert.equal(acessoSchema.safeParse(acesso).success, true);
});

test("desmarcar Ver tira as ações, marcar uma ação liga o Ver, e voltar ao padrão limpa a personalização", () => {
  const base = crm("membro");
  const semVer = mudarPermissao(base, "crm", "crm.contratos", "ver", false);
  assert.equal(temPermissao(semVer.departamentos[0]!, "crm.contratos", "editar"), false);
  const soCriar = mudarPermissao(semVer, "crm", "crm.contratos", "criar", true);
  assert.deepEqual(["ver", "criar", "editar"].map((a) => temPermissao(soCriar.departamentos[0]!, "crm.contratos", a as "ver")), [true, true, false]);
  assert.deepEqual(mudarPermissao(soCriar, "crm", "crm.contratos", "editar", true), base);
});

test("o gestor só concede o que ele tem", () => {
  const gestor: Acesso = { plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente", telas: ["crm.pipelines", "crm.contratos"], permissoes: { "crm.contratos": ["criar"] } }] };
  const dado = mudarNivel({ plataforma: null, departamentos: [] }, "crm", "membro", gestor).departamentos[0]!;
  assert.deepEqual(dado.telas, ["crm.pipelines", "crm.contratos"]);
  assert.deepEqual(dado.permissoes, { "crm.contratos": ["criar"] });
});

test("a revisão diz só o que mudou", () => {
  const antes = crm("gerente");
  const depois = mudarPermissao(mudarNivel(antes, "energia-opm", "leitura", ADMIN), "crm", "crm.contratos", "excluir", false);
  assert.deepEqual(mudancasDoAcesso(antes, depois).map((m) => [m.titulo, m.detalhe, m.de, m.para]), [
    ["CRM · Contratos", "Permissão de excluir", "Sim", "Não"],
    ["Energia", "Acesso à área", "Sem acesso", "Ver"],
  ]);
  assert.deepEqual(mudancasDoAcesso(antes, mudarNivel(antes, "crm", "leitura", ADMIN)).map((m) => m.frase), ["CRM passa de Gerir para Ver."]);
  assert.deepEqual(mudancasDoAcesso(antes, antes), []);
  assert.deepEqual(mudancasDoAcesso(antes, mudarPapel(antes, "admin", ADMIN)).map((m) => m.frase), ["Papel passa de Gestor para Administrador."]);
  assert.equal(nivelDaArea(mudarPapel(depois, "membro", ADMIN), "energia-opm"), "membro");
});

test("o segundo clique do clique duplo não confirma; um clique e o teclado confirmam", () => {
  let vezes = 0;
  const confirmar = soNoPrimeiroClique(() => { vezes += 1; });
  confirmar({ detail: 2 });
  assert.equal(vezes, 0);
  confirmar({ detail: 1 });
  confirmar({ detail: 0 });
  assert.equal(vezes, 2);
});

test("reenviar um convite que já não existe diz isso, e não que o e-mail não saiu", () => {
  const sumiu = Object.assign(new Error("Pessoa não encontrada."), { status: 404 });
  assert.deepEqual(avisoDaFalhaDoReenvio(sumiu, { status: "invited", email: "a@x.test", name: "Ana" }), { titulo: "O convite não existe mais", texto: "O convite de a@x.test foi cancelado. Você pode convidar de novo." });
  assert.deepEqual(avisoDaFalhaDoReenvio(sumiu, { status: "active", email: "a@x.test", name: "Ana" }), { titulo: "A pessoa não está mais na equipe", texto: "Ana já foi removida." });
  assert.deepEqual(avisoDaFalhaDoReenvio(new Error("Sem envio."), { status: "invited", email: "a@x.test", name: "Ana" }), { titulo: "O e-mail não saiu", texto: "Sem envio." });
});

test("Remover da equipe não confirma no segundo clique do clique duplo", () => {
  const janelas = readFileSync(new URL("../app/configuracoes/equipe-modais.tsx", import.meta.url), "utf8");
  assert.match(janelas, /aoConfirmar=\{soNoPrimeiroClique\(\(\) => void remover\(\)\)\}/);
});
