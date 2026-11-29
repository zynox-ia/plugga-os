import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { definicaoDoRelatorioSchema, type OpcaoDeCategoria, type OpcoesDosRelatorios } from "@plugga/shared";

import {
  ajustarFiltros, camposDeListaVisiveis, filtrosIniciais, idsDasListas, opcoesConhecidas, opcoesDeCategoria, opcoesDeGrupo, opcoesDePessoaOuCoisa, periodoInicial, situacoesPermitidas,
} from "../app/lib/relatorios-filtros.ts";

const hoje = "2026-11-29";
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

const categoria = (empresa: "plugga" | "waze", codigo: string, nome: string, grupo: string, nomeDoGrupo: string, natureza: OpcaoDeCategoria["natureza"], ativa = true): OpcaoDeCategoria => ({
  empresa, codigo, nome, natureza, ativa, tipo: codigo.startsWith("1.") ? "receita" : "despesa", grupo: { codigo: grupo, nome: nomeDoGrupo },
});
const plano: OpcaoDeCategoria[] = (["plugga", "waze"] as const).flatMap((empresa) => [
  categoria(empresa, "1.01.01", "Instalação", "1.01", "Receitas", "receita"),
  categoria(empresa, "2.01.01", "Materiais", "2.01", "Operação", "material"),
  categoria(empresa, "2.05.01", "ICMS", "2.05", "Impostos", "imposto"),
  categoria(empresa, "2.05.02", "ISS", "2.05", "Impostos", "imposto"),
]).concat([categoria("waze", "2.01.09", "Só da Waze", "2.01", "Operação", "outros")]);
const opcoes: Pick<OpcoesDosRelatorios, "plano" | "projetos" | "contas"> = {
  plano,
  projetos: { total: 2, itens: [{ id: A, nome: "Obra Plugga", empresa: "plugga" }, { id: B, nome: "Obra Waze", empresa: "waze" }] },
  contas: { total: 1, itens: [{ id: C, nome: "Conta Waze", empresa: "waze" }] },
};

describe("o ponto de partida de cada modelo", () => {
  it("o mês, o trimestre nas contas em aberto e o mês passado até o fim do atual no comparativo", () => {
    assert.deepEqual(periodoInicial("categorias", hoje), { atalho: "mes", de: "2026-11-01", ate: "2026-11-30" });
    assert.deepEqual(periodoInicial("abertas", hoje), { atalho: "trimestre", de: "2026-10-01", ate: "2026-12-31" });
    assert.deepEqual(periodoInicial("comparativo", hoje), { atalho: "personalizado", de: "2026-10-01", ate: "2026-11-30" });
    assert.deepEqual(filtrosIniciais("fluxo"), { janela: "mes" });
    assert.deepEqual(filtrosIniciais("categorias"), {});
  });
});

describe("as opções de cada filtro", () => {
  it("o grupo junta as duas empresas por código; com uma empresa, só os dela", () => {
    assert.deepEqual(opcoesDeGrupo(plano, "categorias", {}).map(({ value }) => value), ["1.01", "2.01", "2.05"]);
    assert.deepEqual(opcoesDeGrupo(plano, "categorias", { tipo: "saida" }).map(({ value }) => value), ["2.01", "2.05"]);
    assert.deepEqual(opcoesDeGrupo(plano, "impostos", {}).map(({ value }) => value), ["2.05"]);
  });

  it("a categoria vai por código, uma só para as duas empresas, restrita aos grupos escolhidos", () => {
    assert.deepEqual(opcoesDeCategoria(plano, "categorias", { grupo: ["2.05"] }).map(({ label }) => label), ["ICMS", "ISS"]);
    assert.equal(opcoesDeCategoria(plano, "categorias", { empresa: ["plugga"] }).some(({ value }) => value === "2.01.09"), false);
    assert.equal(opcoesDeCategoria(plano, "categorias", { empresa: ["waze"] }).some(({ value }) => value === "2.01.09"), true);
    assert.equal(opcoesDeCategoria(plano, "categorias", {}).filter(({ value }) => value === "2.01.01").length, 1);
    assert.deepEqual(opcoesDeCategoria(plano, "impostos", {}).map(({ value }) => value), ["2.05.01", "2.05.02"]);
  });

  it("o nome repetido leva o código para distinguir", () => {
    const repetido = [...plano, categoria("plugga", "2.07.01", "Materiais", "2.07", "Outros", "material")];
    const rotulos = opcoesDeCategoria(repetido, "categorias", {}).map(({ label }) => label);
    assert.ok(rotulos.includes("Materiais (2.01.01)") && rotulos.includes("Materiais (2.07.01)"));
  });

  it("projeto e conta se estreitam pela empresa", () => {
    assert.deepEqual(opcoesDePessoaOuCoisa(opcoes.projetos.itens, { empresa: ["waze"] }).map(({ label }) => label), ["Obra Waze"]);
    assert.equal(opcoesDePessoaOuCoisa(opcoes.projetos.itens, {}).length, 2);
    assert.deepEqual(opcoesDePessoaOuCoisa([{ id: A, nome: "Ana" }], { empresa: ["waze"] }).map(({ label }) => label), ["Ana"]);
  });
});

describe("só os filtros de cada modelo", () => {
  it("mostra os filtros de lista que o modelo aceita, e cliente só com entradas e fornecedor só com saídas", () => {
    assert.deepEqual(camposDeListaVisiveis("impostos", {}), ["categoria", "fornecedor", "projeto", "conta"]);
    assert.deepEqual(camposDeListaVisiveis("categorias", {}), ["grupo", "categoria", "cliente", "fornecedor", "projeto", "conta"]);
    assert.deepEqual(camposDeListaVisiveis("categorias", { tipo: "saida" }), ["grupo", "categoria", "fornecedor", "projeto", "conta"]);
    assert.deepEqual(camposDeListaVisiveis("categorias", { tipo: "entrada" }), ["grupo", "categoria", "cliente", "projeto", "conta"]);
    assert.deepEqual(camposDeListaVisiveis("fornecedor", {}), ["grupo", "categoria", "fornecedor", "projeto", "conta"]);
    assert.deepEqual(camposDeListaVisiveis("abertas", {}), ["cliente", "fornecedor", "projeto"]);
    assert.deepEqual(camposDeListaVisiveis("fluxo", {}), ["grupo", "categoria", "conta"]);
  });

  it("a situação só vale fora da base Realizado, e em Contas em aberto não inclui a paga", () => {
    assert.deepEqual(situacoesPermitidas("categorias", {}), []);
    assert.deepEqual(situacoesPermitidas("categorias", { base: "vencimento" }), ["realizada", "aberta", "vencida"]);
    assert.deepEqual(situacoesPermitidas("abertas", {}), ["aberta", "vencida"]);
    assert.deepEqual(situacoesPermitidas("impostos", { base: "vencimento" }), []);
    assert.deepEqual(situacoesPermitidas("fluxo", {}), []);
  });
});

describe("os filtros depois de uma mudança", () => {
  it("tira o que o modelo não aceita e o que ficou vazio, e o resultado vale para o modelo", () => {
    const filtros = ajustarFiltros("impostos", { cliente: [A], base: "vencimento", tipo: "entrada", situacao: "aberta", categoria: [], fornecedor: [B] }, opcoes);
    assert.deepEqual(filtros, { fornecedor: [B] });
    assert.ok(definicaoDoRelatorioSchema.safeParse({ modelo: "impostos", periodo: { atalho: "mes" }, filtros }).success);
  });

  it("o lado exclui o favorecido do outro lado", () => {
    assert.deepEqual(ajustarFiltros("categorias", { tipo: "saida", cliente: [A], fornecedor: [B] }, opcoes), { tipo: "saida", fornecedor: [B] });
    assert.deepEqual(ajustarFiltros("categorias", { tipo: "entrada", cliente: [A], fornecedor: [B] }, opcoes), { tipo: "entrada", cliente: [A] });
  });

  it("voltar para a base Realizado tira a situação", () => {
    assert.deepEqual(ajustarFiltros("categorias", { base: "vencimento", situacao: "vencida" }, opcoes), { base: "vencimento", situacao: "vencida" });
    assert.deepEqual(ajustarFiltros("categorias", { base: "realizado", situacao: "vencida" }, opcoes), { base: "realizado" });
  });

  it("a categoria sai quando o grupo ou a empresa deixam de permiti-la, e a que o cadastro não conhece fica", () => {
    assert.deepEqual(ajustarFiltros("categorias", { grupo: ["2.05"], categoria: ["2.01.01", "2.05.01"] }, opcoes), { grupo: ["2.05"], categoria: ["2.05.01"] });
    assert.deepEqual(ajustarFiltros("categorias", { empresa: ["plugga"], categoria: ["2.01.09"] }, opcoes), { empresa: ["plugga"] });
    assert.deepEqual(ajustarFiltros("categorias", { categoria: ["9.99.99"] }, opcoes), { categoria: ["9.99.99"] });
  });

  it("projeto e conta de outra empresa saem; o que a busca achou e o cadastro não tem fica", () => {
    assert.deepEqual(ajustarFiltros("categorias", { empresa: ["waze"], projeto: [A, B], conta: [C] }, opcoes), { empresa: ["waze"], projeto: [B], conta: [C] });
    assert.deepEqual(ajustarFiltros("categorias", { empresa: ["plugga"], projeto: [A], conta: [C] }, opcoes), { empresa: ["plugga"], projeto: [A] });
    const achado = "00000000-0000-4000-8000-0000000000ff";
    assert.deepEqual(ajustarFiltros("categorias", { empresa: ["plugga"], projeto: [achado] }, opcoes), { empresa: ["plugga"], projeto: [achado] });
  });

  it("o agrupamento padrão não é guardado, a faixa de atraso só vale nas contas em aberto e a janela só no período", () => {
    assert.deepEqual(ajustarFiltros("categorias", { agrupamento: "categorias" }, opcoes), {});
    assert.deepEqual(ajustarFiltros("categorias", { agrupamento: "atraso" }, opcoes), {});
    assert.deepEqual(ajustarFiltros("abertas", { agrupamento: "atraso" }, opcoes), {});
    assert.deepEqual(ajustarFiltros("categorias", { agrupamento: "fornecedor", janela: "dia" }, opcoes), { agrupamento: "fornecedor" });
    assert.deepEqual(ajustarFiltros("categorias", { agrupamento: "periodo", janela: "dia" }, opcoes), { agrupamento: "periodo", janela: "dia" });
    assert.deepEqual(ajustarFiltros("fluxo", { janela: "semana" }, opcoes), { janela: "semana" });
  });
});

describe("opção fora do lote de 500 (achada pela busca ou resolvida pelo id salvo)", () => {
  const D = "00000000-0000-4000-8000-00000000000d";
  const E = "00000000-0000-4000-8000-00000000000e";
  // O lote só conhece A, B e C; a conta D (Plugga) e o projeto E (Waze) vieram da busca do servidor.
  const vistos = { projetos: [{ id: E, nome: "Obra achada Waze", empresa: "waze" as const }], contas: [{ id: D, nome: "Conta achada Plugga", empresa: "plugga" as const }] };

  it("sem os metadados do item achado, a troca de empresa o deixa preso no filtro (o defeito)", () => {
    const antes = ajustarFiltros("categorias", { empresa: ["waze"], conta: [D], projeto: [E] }, opcoes);
    assert.deepEqual(antes.conta, [D]);
  });

  it("com a empresa do item achado, a troca de empresa limpa a conta e o projeto que não valem mais", () => {
    const conhecidas = opcoesConhecidas(opcoes, vistos);
    const aposTrocar = ajustarFiltros("categorias", { empresa: ["waze"], conta: [D, C], projeto: [E, A] }, conhecidas);
    assert.deepEqual(aposTrocar, { empresa: ["waze"], conta: [C], projeto: [E] });
    assert.deepEqual(ajustarFiltros("categorias", { empresa: ["plugga"], conta: [D], projeto: [E] }, conhecidas), { empresa: ["plugga"], conta: [D] });
    // Sem empresa escolhida (as duas), tudo fica.
    assert.deepEqual(ajustarFiltros("categorias", { conta: [D], projeto: [E] }, conhecidas), { conta: [D], projeto: [E] });
  });

  it("junta o lote e o visto sem repetir, e não muda o que já vinha", () => {
    const conhecidas = opcoesConhecidas(opcoes, { projetos: [...vistos.projetos, { id: A, nome: "Obra Plugga", empresa: "plugga" }], contas: vistos.contas });
    assert.deepEqual(conhecidas.projetos.itens.map((p) => p.id), [A, B, E]);
    assert.deepEqual(conhecidas.contas.itens.map((c) => c.id), [C, D]);
    assert.equal(opcoes.projetos.itens.length, 2);
    assert.equal(conhecidas.contas.total, opcoes.contas.total);
  });

  it("os ids que a edição precisa resolver são os das quatro listas, sem repetir", () => {
    assert.deepEqual(idsDasListas({ cliente: [A], fornecedor: [B], projeto: [E, A], conta: [D] }), [A, B, E, D]);
    assert.deepEqual(idsDasListas({ empresa: ["plugga"], categoria: ["2.01.01"] }), []);
    assert.deepEqual(idsDasListas({}), []);
  });
});
