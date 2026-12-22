import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { modelosDoRelatorio, rotulosDasSituacoesDoRelatorio } from "@plugga/shared";

import {
  campoDaJanela, chipsDoTipo, corpoDaEdicao, corpoDaGravacao, empresaDoRascunho, errosDaApi, etiquetasDoModelo, filtroDeEmpresa, nomeDaCopia, nomeSugerido, periodoAoEscolher,
  periodoDoRascunho, rascunhoDoSalvo, rascunhoNovo, semOChip, textoDoChip, textoDoPeriodo, TIPOS_DE_RELATORIO,
} from "../app/lib/relatorios-novo.ts";

const hoje = "2026-12-22";
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("os 8 tipos da janela", () => {
  it("cobrem exatamente os modelos do contrato, sem repetir", () => {
    assert.deepEqual([...TIPOS_DE_RELATORIO.map((t) => t.id)].sort(), modelosDoRelatorio.map((m) => m.id).sort());
  });
  it("o subtítulo começa pelo nome do tipo", () => {
    for (const tipo of TIPOS_DE_RELATORIO) assert.ok(tipo.subtitulo.startsWith(tipo.nome), tipo.id);
  });
});

describe("período", () => {
  it("o atalho resolve contra hoje e Escolher parte dos dias à vista", () => {
    assert.deepEqual(periodoAoEscolher("mes", hoje, { de: "2026-01-01", ate: "2026-01-31" }), { atalho: "mes", de: "2026-12-01", ate: "2026-12-31" });
    assert.deepEqual(periodoAoEscolher("anterior", hoje, { de: "", ate: "" }), { atalho: "anterior", de: "2026-11-01", ate: "2026-11-30" });
    assert.deepEqual(periodoAoEscolher("trimestre", hoje, { de: "", ate: "" }), { atalho: "trimestre", de: "2026-10-01", ate: "2026-12-31" });
    assert.deepEqual(periodoAoEscolher("personalizado", hoje, { de: "2026-12-01", ate: "2026-12-31" }), { atalho: "personalizado", de: "2026-12-01", ate: "2026-12-31" });
  });
  it("o texto por extenso", () => {
    assert.equal(textoDoPeriodo("2026-12-01", "2026-12-31"), "1 a 31 de dezembro de 2026");
    assert.equal(textoDoPeriodo("2026-11-01", "2026-12-31"), "1 de novembro a 31 de dezembro de 2026");
    assert.equal(textoDoPeriodo("2025-12-01", "2026-01-31"), "1 de dezembro de 2025 a 31 de janeiro de 2026");
    assert.equal(textoDoPeriodo("2026-12-05", "2026-12-05"), "5 de dezembro de 2026");
    assert.equal(textoDoPeriodo("", "2026-12-05"), "Escolha os dois dias");
    assert.equal(textoDoPeriodo("2026-12-06", "2026-12-05"), "O fim vem depois do início");
  });
  it("o atalho vai como atalho e Escolher, como as datas", () => {
    assert.deepEqual(periodoDoRascunho({ atalho: "ano", de: "2026-01-01", ate: "2026-12-31" }), { atalho: "ano" });
    assert.deepEqual(periodoDoRascunho({ atalho: "personalizado", de: "2026-03-01", ate: "2026-03-31" }), { de: "2026-03-01", ate: "2026-03-31" });
  });
});

describe("rascunho", () => {
  it("o comparativo parte do mês passado e Contas em aberto, do trimestre", () => {
    assert.deepEqual({ ...rascunhoNovo("comparativo", hoje) }.atalho, "personalizado");
    assert.equal(rascunhoNovo("abertas", hoje).atalho, "trimestre");
    assert.deepEqual(rascunhoNovo("fluxo", hoje).filtros, { janela: "mes" });
  });
  it("o salvo volta com o atalho ou com as datas fixas", () => {
    const porAtalho = rascunhoDoSalvo({ nome: "X", modelo: "categorias", filtros: {}, periodo: { atalho: "anterior" } }, hoje);
    assert.deepEqual([porAtalho.atalho, porAtalho.de, porAtalho.ate], ["anterior", "2026-11-01", "2026-11-30"]);
    const fixo = rascunhoDoSalvo({ nome: "X", modelo: "categorias", filtros: {}, periodo: { de: "2026-02-01", ate: "2026-02-28" } }, hoje);
    assert.deepEqual([fixo.atalho, fixo.de, fixo.ate], ["personalizado", "2026-02-01", "2026-02-28"]);
  });
  it("a cópia respeita o limite de 100 letras", () => {
    assert.equal(nomeDaCopia("Fechamento"), "Fechamento (cópia)");
    assert.equal(nomeDaCopia("a".repeat(100)).length, 100);
  });
});

describe("empresa", () => {
  it("nenhuma ou as duas valem como Plugga e Waze", () => {
    assert.equal(empresaDoRascunho({}), "todas");
    assert.equal(empresaDoRascunho({ empresa: ["plugga", "waze"] }), "todas");
    assert.equal(empresaDoRascunho({ empresa: ["waze"] }), "waze");
    assert.deepEqual(filtroDeEmpresa("todas"), {});
    assert.deepEqual(filtroDeEmpresa("plugga"), { empresa: ["plugga"] });
  });
});

describe("chips de filtro", () => {
  it("só entram os filtros que o tipo aceita, na ordem do Figma", () => {
    const categorias = chipsDoTipo("categorias", { base: "vencimento" });
    assert.deepEqual(categorias.disponiveis, ["projeto", "categoria", "cliente", "fornecedor", "conta", "situacao"]);
    assert.deepEqual(categorias.ativos, []);
    const impostos = chipsDoTipo("impostos", {});
    assert.deepEqual(impostos.disponiveis, ["projeto", "categoria", "fornecedor", "conta"]);
    assert.deepEqual(impostos.bloqueados, []);
  });
  it("o filtro com valor vira chip ativo e sai dos disponíveis", () => {
    const chips = chipsDoTipo("categorias", { projeto: [A, B], base: "vencimento" });
    assert.deepEqual(chips.ativos, ["projeto"]);
    assert.ok(!chips.disponiveis.includes("projeto"));
  });
  it("o lado do relatório tira cliente ou fornecedor", () => {
    assert.ok(!chipsDoTipo("categorias", { tipo: "entrada" }).disponiveis.includes("fornecedor"));
    assert.ok(!chipsDoTipo("categorias", { tipo: "saida" }).disponiveis.includes("cliente"));
  });
  it("a situação fica bloqueada na base Pago ou recebido, com o porquê, e só nos tipos que a aceitam", () => {
    const realizado = chipsDoTipo("categorias", {});
    assert.deepEqual(realizado.bloqueados, ["situacao"]);
    assert.ok(!realizado.disponiveis.includes("situacao"));
    assert.deepEqual(chipsDoTipo("fluxo", {}).bloqueados, []);
    assert.deepEqual(chipsDoTipo("categorias", { base: "competencia" }).bloqueados, []);
  });
  it("o grupo só aparece quando o relatório salvo já o traz", () => {
    assert.ok(!chipsDoTipo("categorias", {}).disponiveis.includes("grupo" as never));
    assert.deepEqual(chipsDoTipo("categorias", { grupo: ["2.01"] }).ativos, ["grupo"]);
  });
  it("o texto do chip traz a contagem, ou o nome quando é um só", () => {
    const nomes = new Map([[A, "Obra Norte"]]);
    assert.equal(textoDoChip("projeto", { projeto: [A, B] }, nomes, rotulosDasSituacoesDoRelatorio), "Centro de custo: 2");
    assert.equal(textoDoChip("projeto", { projeto: [A] }, nomes, rotulosDasSituacoesDoRelatorio), "Centro de custo: Obra Norte");
    assert.equal(textoDoChip("conta", { conta: [B] }, nomes, rotulosDasSituacoesDoRelatorio), "Banco: 1");
    assert.equal(textoDoChip("situacao", { situacao: "vencida" }, nomes, rotulosDasSituacoesDoRelatorio), "Situação: Vencida");
  });
  it("remover o chip tira só o filtro dele", () => {
    assert.deepEqual(semOChip({ projeto: [A], base: "vencimento" }, "projeto"), { base: "vencimento" });
  });
});

describe("nome sugerido", () => {
  it("junta o tipo e o período, e cabe em 100 letras", () => {
    assert.equal(nomeSugerido("Entradas e saídas", "2026-12-01", "2026-12-31"), "Entradas e saídas · dezembro de 2026");
    assert.equal(nomeSugerido("Entradas e saídas", "", ""), "Entradas e saídas");
    assert.ok(nomeSugerido("a".repeat(120), "2026-12-01", "2026-12-31").length <= 100);
  });
});

describe("corpo da gravação", () => {
  const base = { especie: "relatorio" as const, nome: "Fechamento", modelo: "categorias" as const, filtros: {}, periodo: { atalho: "mes" as const } };

  it("o relatório válido segue, com o nome aparado", () => {
    const { corpo, erros } = corpoDaGravacao({ ...base, nome: "  Fechamento  " });
    assert.deepEqual(erros, {});
    assert.equal(corpo?.nome, "Fechamento");
    assert.equal(corpo?.especie, "relatorio");
  });
  it("sem nome, o aviso vai no campo do nome", () => {
    const { corpo, erros } = corpoDaGravacao({ ...base, nome: "   " });
    assert.equal(corpo, null);
    assert.equal(erros.nome, "Informe o nome.");
  });
  it("datas de Escolher fora de ordem marcam o período", () => {
    const { corpo, erros } = corpoDaGravacao({ ...base, periodo: { de: "2026-12-31", ate: "2026-12-01" } });
    assert.equal(corpo, null);
    assert.equal(erros.periodo, "O fim do período vem depois do início.");
  });
  it("o filtro que o tipo não aceita marca o chip dele", () => {
    const { corpo, erros } = corpoDaGravacao({ ...base, modelo: "impostos", filtros: { cliente: [A] } });
    assert.equal(corpo, null);
    assert.match(erros.cliente ?? "", /não vale no modelo/);
  });
  it("situação com a base Pago ou recebido marca a situação", () => {
    const { erros } = corpoDaGravacao({ ...base, filtros: { situacao: "aberta" } });
    assert.match(erros.situacao ?? "", /Vencimento ou Competência/);
  });
  it("o modelo da equipe leva a espécie modelo, e a edição manda só a definição", () => {
    const { corpo } = corpoDaGravacao({ ...base, especie: "modelo", filtros: { projeto: [A, B] } });
    assert.equal(corpo?.especie, "modelo");
    assert.deepEqual(Object.keys(corpoDaEdicao(corpo!)).sort(), ["filtros", "modelo", "nome", "periodo"]);
  });
});

describe("erros da API", () => {
  it("o caminho vira o campo da janela", () => {
    assert.equal(campoDaJanela("filtros.projeto"), "projeto");
    assert.equal(campoDaJanela("filtros.agrupamento"), "agrupamento");
    assert.equal(campoDaJanela("periodo.de"), "periodo");
    assert.equal(campoDaJanela("periodo"), "periodo");
    assert.equal(campoDaJanela("nome"), "nome");
    assert.equal(campoDaJanela("especie"), null);
  });
  it("o que é de campo vai no campo; o resto, no alto", () => {
    const certo = errosDaApi({ mensagem: "Confira os campos destacados.", porCampo: { "filtros.conta": "Lista longa.", filtros: "Lista longa." } });
    assert.deepEqual(certo, { porCampo: { conta: "Lista longa." }, geral: null });
    assert.deepEqual(errosDaApi({ mensagem: "Sem permissão.", porCampo: {} }), { porCampo: {}, geral: "Sem permissão." });
    assert.deepEqual(errosDaApi({ mensagem: "Confira os campos destacados.", porCampo: { especie: "inválida" } }), { porCampo: {}, geral: "Confira os campos destacados." });
  });
});

describe("etiquetas do cartão do modelo da equipe", () => {
  it("o atalho vira o rótulo do chip, e as datas fixas, o período legível", () => {
    assert.equal(etiquetasDoModelo({ filtros: {}, periodo: { atalho: "mes" } })[0]?.texto, "Este mês");
    assert.equal(etiquetasDoModelo({ filtros: {}, periodo: { atalho: "trimestre" } })[0]?.texto, "Trimestre");
    assert.equal(etiquetasDoModelo({ filtros: {}, periodo: { de: "2026-11-01", ate: "2026-11-30" } })[0]?.texto, "Novembro de 2026");
  });
  it("com centros de custo, a contagem; sem eles, a empresa", () => {
    assert.deepEqual(etiquetasDoModelo({ filtros: { projeto: [A, B] }, periodo: { atalho: "mes" } })[1], { tipo: "filtro", texto: "2 centros de custo" });
    assert.deepEqual(etiquetasDoModelo({ filtros: { projeto: [A] }, periodo: { atalho: "mes" } })[1], { tipo: "filtro", texto: "1 centro de custo" });
    assert.deepEqual(etiquetasDoModelo({ filtros: {}, periodo: { atalho: "mes" } })[1], { tipo: "empresa", texto: "Plugga e Waze" });
    assert.deepEqual(etiquetasDoModelo({ filtros: { empresa: ["waze"] }, periodo: { atalho: "mes" } })[1], { tipo: "empresa", texto: "Waze" });
  });
});
