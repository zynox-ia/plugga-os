import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Acesso } from "@plugga/shared";

import { proximoItemDoMenu } from "../app/lib/navegacao-de-menu.ts";
import { permissoesNasAtividades, permissoesNoCrm } from "../app/lib/negocios.ts";

const fonte = (caminho: string) => readFileSync(new URL(`../app/components/${caminho}`, import.meta.url), "utf8");
const crm = (nivel: "leitura" | "membro" | "gerente"): Acesso => ({ plataforma: null, departamentos: [{ departamento: "crm", nivel }] });

test("quem só lê não cria, edita nem exclui no CRM; os demais níveis seguem a API", () => {
  assert.deepEqual(permissoesNoCrm(crm("leitura")), { criar: false, editar: false, excluir: false });
  assert.deepEqual(permissoesNoCrm(crm("membro")), { criar: true, editar: true, excluir: false });
  assert.deepEqual(permissoesNoCrm(crm("gerente")), { criar: true, editar: true, excluir: true });
  assert.deepEqual(permissoesNoCrm({ plataforma: "admin", departamentos: [] }), { criar: true, editar: true, excluir: true });
  assert.deepEqual(permissoesNoCrm(undefined), { criar: false, editar: false, excluir: false });
  assert.deepEqual(permissoesNoCrm(crm("leitura"), "crm.propostas"), { criar: false, editar: false, excluir: false });
  assert.deepEqual(permissoesNasAtividades(crm("leitura"), "deal"), { criar: false, editar: false });
  assert.deepEqual(permissoesNasAtividades(crm("membro"), "deal"), { criar: true, editar: true });
});

test("atividade pede a permissão da tela do alvo, não a de qualquer uma das duas", () => {
  const soClientes: Acesso = { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", permissoes: { "crm.pipelines": [] } }] };
  assert.deepEqual(permissoesNasAtividades(soClientes, "deal"), { criar: false, editar: false });
  assert.deepEqual(permissoesNasAtividades(soClientes, "client"), { criar: true, editar: true });
  assert.match(fonte("atividades/atividades-view.tsx"), /permissoesNasAtividades\(usuario\?\.acesso, atividade\.target\.kind\)/);
  assert.match(fonte("atividades/menu-da-atividade.tsx"), /acoes\.podeEditar\(atividade\)/);
  assert.match(fonte("atividades/lista-de-atividades.tsx"), /acoes\.podeEditar\(atividade\)/);
});

test("as telas do lead perguntam o nível antes de oferecer escrita", () => {
  assert.match(fonte("pipelines-view.tsx"), /pode\.criar \? \(\s*<button[\s\S]{0,200}aria-label="Novo lead"/);
  assert.match(fonte("pipelines/kanban-do-pipeline.tsx"), /acoes\.pode\.criar \? \(/);
  assert.match(fonte("pipelines/cartao-de-negocio.tsx"), /draggable=\{acoes\.pode\.editar\}/);
  assert.match(fonte("pipelines/lista-de-negocios.tsx"), /acoes\.pode/);
  for (const arquivo of ["cabecalho-do-lead", "resumo-do-lead", "projetos-do-lead", "documentos-do-lead", "tarefas-do-lead", "propostas-do-lead"]) {
    assert.match(fonte(`pipelines/${arquivo}.tsx`), /pode/, arquivo);
  }
});

test("lead perdido reabre pela ficha, que é o caminho do celular", () => {
  assert.match(fonte("pipelines/cabecalho-do-lead.tsx"), /Reabrir negócio/);
  assert.match(fonte("pipelines/detalhes-do-lead-modal.tsx"), /acoes\.reabrir/);
});

test("menu: setas dão a volta, Home e End vão às pontas, outras teclas passam", () => {
  assert.equal(proximoItemDoMenu("ArrowDown", 2, 3), 0);
  assert.equal(proximoItemDoMenu("ArrowUp", 0, 3), 2);
  assert.equal(proximoItemDoMenu("ArrowUp", -1, 3), 2);
  assert.equal(proximoItemDoMenu("Home", 2, 3), 0);
  assert.equal(proximoItemDoMenu("End", 0, 3), 2);
  assert.equal(proximoItemDoMenu("Enter", 0, 3), -1);
  assert.equal(proximoItemDoMenu("ArrowDown", 0, 0), -1);
});

test("menu do cartão leva o foco para dentro e o Esc devolve ao botão", () => {
  const cartao = fonte("pipelines/cartao-de-negocio.tsx");
  assert.match(cartao, /proximoItemDoMenu\(/);
  assert.match(cartao, /botao\.current\?\.focus\(/);
  assert.match(fonte("clientes/base/menu-de-acoes.tsx"), /proximoItemDoMenu\(/);
});

test("recusa de vínculo leva ao cliente dono do documento, com a mensagem", () => {
  assert.match(fonte("pipelines/ganho-solar.tsx"), /const donos = destino \? clientesDoMesmoDocumento\(resposta\.erro\) : \[\];/);
  assert.match(fonte("pipelines-view.tsx"), /erro: destino \? resposta\.erro\.mensagem : null/);
});

test("a tela nasce com a sessão lida no servidor: quem edita não espera o /me para mover ou abrir o menu", () => {
  for (const pagina of ["pipelines", "atividades"]) {
    const codigo = readFileSync(new URL(`../app/comercial/${pagina}/page.tsx`, import.meta.url), "utf8");
    assert.match(codigo, /const usuario = await exigirPagina\(/);
    assert.match(codigo, /<SessaoDaPagina usuario=\{usuario\}>/);
  }
});

test("Dashboard só oferece Nova proposta a quem cria no CRM", () => {
  assert.match(fonte("dashboard-view.tsx"), /ver\("\/comercial\/pipelines"\) && permissoesNoCrm\(usuario\.acesso\)\.criar/);
});

test("Clientes: a tela nasce sabendo o nível e só oferece o que a API aceita", () => {
  const leitura = crm("leitura");
  for (const recurso of ["crm.clientes", "crm.pipelines", "crm.contratos"] as const) {
    assert.deepEqual(permissoesNoCrm(leitura, recurso), { criar: false, editar: false, excluir: false }, recurso);
  }
  assert.match(readFileSync(new URL("../app/clientes/page.tsx", import.meta.url), "utf8"), /<SessaoDaPagina usuario=\{usuario\}>/);
  assert.match(fonte("clientes-view.tsx"), /pode\.criar \? <button[^\n]*aria-label="\+ Novo cliente"/);
  assert.match(fonte("clientes/lista-clientes.tsx"), /podeEditar/);
  assert.match(fonte("clientes/menu-do-cliente.tsx"), /podeEditar \?/);
  assert.match(fonte("clientes/barra-em-lote.tsx"), /podeEditar \?/);
  assert.match(fonte("ficha-cliente.tsx"), /pode\.editar/);
  assert.match(fonte("ficha-cliente.tsx"), /permissoesNoCrm\(usuario\?\.acesso, "crm\.pipelines"\)/);
  assert.match(fonte("clientes/ficha/aba-perfil.tsx"), /pode\.editar \? <button[^\n]*Novo contato/);
  assert.match(fonte("clientes/ficha/aba-visao-geral.tsx"), /pode\.editar \? <form/);
  assert.match(fonte("clientes/ficha/aba-projetos.tsx"), /permissoesNoCrm\(usuario\?\.acesso, "crm\.pipelines"\)\.editar/);
  assert.match(fonte("clientes/ficha/aba-documentos.tsx"), /permissoesNoCrm\(usuario\?\.acesso, "crm\.pipelines"\)\.editar/);
  assert.match(fonte("clientes/ficha/aba-contratos.tsx"), /permissoesNoCrm\(usuario\?\.acesso, "crm\.contratos"\)/);
});
