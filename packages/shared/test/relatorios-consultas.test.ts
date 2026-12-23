import assert from "node:assert/strict";
import { test } from "node:test";

import { hojeDaLeituraSchema, lancamentosDaLinhaQuerySchema, opcoesDosRelatoriosQuerySchema, resultadoDoRelatorioQuerySchema } from "../dist/relatorios-do-financeiro.js";
import { completoDoRelatorioQuerySchema, completoDoRelatorioSalvoQuerySchema, LINHAS_DOS_LANCAMENTOS_POR_PAGINA } from "../dist/relatorios-completo.js";
import { exportarRelatorioQuerySchema } from "../dist/relatorios-exportacao.js";

const ID = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const OUTRO = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const mensagens = (r: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) => (r.error?.issues ?? []).map((i) => `${i.path.join(".")}: ${i.message}`);

test("o resultado lê a definição da query: modelo, atalho e filtros em lista separados por vírgula (PLU-360 R3a)", () => {
  const r = resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "anterior", empresa: "plugga,waze", base: "vencimento", situacao: "vencida", fornecedor: `${ID},${OUTRO}`, grupo: "2.01" });
  assert.equal(r.success, true);
  assert.deepEqual(r.data, {
    modelo: "categorias",
    periodo: { atalho: "anterior" },
    filtros: { empresa: ["plugga", "waze"], base: "vencimento", situacao: "vencida", fornecedor: [ID, OUTRO], grupo: ["2.01"] },
  });
});

test("o período vai como atalho OU como datas; a chave repetida e o espaço depois da vírgula valem", () => {
  const datas = resultadoDoRelatorioQuerySchema.safeParse({ modelo: "impostos", de: "2026-11-01", ate: "2026-11-30", categoria: ["2.04.01", "2.04.02 , 2.04.03"] });
  assert.equal(datas.success, true);
  assert.deepEqual(datas.data?.periodo, { de: "2026-11-01", ate: "2026-11-30" });
  assert.deepEqual(datas.data?.filtros.categoria, ["2.04.01", "2.04.02", "2.04.03"]);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", de: "2026-11-01", ate: "2026-11-30" })).join("|"), /atalho/);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias" })).join("|"), /atalho/);
});

test("filtro que o modelo não aceita, valor fora do domínio e lista longa demais são recusados com o caminho do filtro", () => {
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "impostos", atalho: "mes", cliente: ID })).join("|"), /filtros\.cliente/);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", chaveSolta: "x" })).join("|"), /Unrecognized key: "chaveSolta"/);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", fornecedor: "nao-e-uuid" })).join("|"), /filtros\.fornecedor/);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", empresa: "outra" })).join("|"), /filtros\.empresa/);
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "inexistente", atalho: "mes" })).join("|"), /modelo/);
  const muitos = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`).join(",");
  assert.match(mensagens(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", projeto: muitos })).join("|"), /até 50/);
  assert.equal(resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", situacao: "vencida" }).success, false, "situação só fora do Realizado");
});

test("lista vazia é sem o filtro, e query que não é objeto é recusada", () => {
  const r = resultadoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", empresa: "", grupo: "," });
  assert.equal(r.success, true);
  assert.deepEqual(r.data?.filtros, { empresa: [], grupo: [] });
  assert.equal(resultadoDoRelatorioQuerySchema.safeParse("texto").success, false);
  assert.equal(resultadoDoRelatorioQuerySchema.safeParse(undefined).success, false);
});

test("os lançamentos da linha levam a definição, o lado e as duas chaves", () => {
  const r = lancamentosDaLinhaQuerySchema.safeParse({ modelo: "fornecedor", atalho: "mes", lado: "saida", chaveDoGrupo: ID, chaveDaLinha: "2.04.01|ISS", base: "vencimento" });
  assert.equal(r.success, true);
  assert.deepEqual(r.data, {
    definicao: { modelo: "fornecedor", periodo: { atalho: "mes" }, filtros: { base: "vencimento" } },
    lado: "saida", chaveDoGrupo: ID, chaveDaLinha: "2.04.01|ISS",
  });
  assert.match(mensagens(lancamentosDaLinhaQuerySchema.safeParse({ modelo: "fornecedor", atalho: "mes", chaveDoGrupo: ID, chaveDaLinha: "sem" })).join("|"), /lado/);
  assert.match(mensagens(lancamentosDaLinhaQuerySchema.safeParse({ modelo: "fornecedor", atalho: "mes", lado: "saida", chaveDaLinha: "sem" })).join("|"), /chaveDoGrupo/);
  assert.match(mensagens(lancamentosDaLinhaQuerySchema.safeParse({ modelo: "fornecedor", atalho: "mes", lado: "saida", chaveDoGrupo: "sem", chaveDaLinha: "sem", cliente: ID })).join("|"), /filtros\.cliente/);
});

test("as opções aceitam as empresas em lista e a busca; nada além", () => {
  assert.deepEqual(opcoesDosRelatoriosQuerySchema.parse({}), {});
  assert.deepEqual(opcoesDosRelatoriosQuerySchema.parse({ empresa: "waze", busca: "  Ação " }), { empresa: ["waze"], busca: "Ação" });
  assert.equal(opcoesDosRelatoriosQuerySchema.safeParse({ empresa: "outra" }).success, false);
  assert.equal(opcoesDosRelatoriosQuerySchema.safeParse({ x: "1" }).success, false);
  const A = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
  const B = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  assert.deepEqual(opcoesDosRelatoriosQuerySchema.parse({ ids: `${A},${B}` }), { ids: [A, B] });
  assert.deepEqual(opcoesDosRelatoriosQuerySchema.parse({ ids: [A] }), { ids: [A] });
  assert.equal(opcoesDosRelatoriosQuerySchema.safeParse({ ids: "nao-e-uuid" }).success, false);
  assert.equal(opcoesDosRelatoriosQuerySchema.safeParse({ ids: Array.from({ length: 201 }, () => A) }).success, false);
  assert.equal(opcoesDosRelatoriosQuerySchema.safeParse({ busca: "a".repeat(101) }).success, false);
});

test("o hoje da ficha viaja na query sem virar filtro, na definição, na linha e na exportação (PLU-360)", () => {
  const hoje = hojeDaLeituraSchema;
  assert.equal(hoje.safeParse("2026-11-30").success, true);
  assert.equal(hoje.safeParse(undefined).success, true);
  assert.equal(hoje.safeParse("30/11/2026").success, false);
  const definicao = { modelo: "categorias", de: "2026-11-01", ate: "2026-11-30", hoje: "2026-11-30" };
  const lida = resultadoDoRelatorioQuerySchema.safeParse(definicao);
  assert.equal(lida.success, true);
  assert.deepEqual(lida.data?.filtros, {});
  assert.equal(lancamentosDaLinhaQuerySchema.safeParse({ ...definicao, lado: "saida", chaveDoGrupo: "a_vencer", chaveDaLinha: "x" }).success, true);
  assert.equal(exportarRelatorioQuerySchema.safeParse({ ...definicao, formato: "csv" }).success, true);
});

test("os lançamentos do grupo inteiro: a chave da linha é opcional e o limite vai de 1 a 500 (Entrega 7)", () => {
  const base = { modelo: "fornecedor", atalho: "mes", lado: "saida", chaveDoGrupo: ID };
  const grupo = lancamentosDaLinhaQuerySchema.parse(base);
  assert.deepEqual(grupo, { definicao: { modelo: "fornecedor", periodo: { atalho: "mes" }, filtros: {} }, lado: "saida", chaveDoGrupo: ID });
  assert.equal(lancamentosDaLinhaQuerySchema.parse({ ...base, limite: "2" }).limite, 2);
  assert.equal(lancamentosDaLinhaQuerySchema.parse({ ...base, chaveDaLinha: "sem", limite: "500" }).limite, 500);
  for (const limite of ["0", "501", "-1", "1.5", "abc"]) assert.equal(lancamentosDaLinhaQuerySchema.safeParse({ ...base, limite }).success, false, limite);
  // O limite é da rota, nunca um filtro do relatório.
  assert.equal(lancamentosDaLinhaQuerySchema.parse({ ...base, limite: "5" }).definicao.filtros.base, undefined);
});

test("a série e o relatório completo leem a mesma definição do resultado, com o formato da página à parte (Entrega 7)", () => {
  const completo = completoDoRelatorioQuerySchema.parse({ modelo: "categorias", atalho: "mes", pagina: "a4", nome: " Fechamento ", base: "vencimento" });
  assert.deepEqual(completo, { nome: "Fechamento", pagina: "a4", definicao: { modelo: "categorias", periodo: { atalho: "mes" }, filtros: { base: "vencimento" } } });
  assert.equal(completoDoRelatorioQuerySchema.parse({ modelo: "categorias", atalho: "mes" }).pagina, undefined);
  assert.equal(completoDoRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes", pagina: "x" }).success, false);
  assert.deepEqual(completoDoRelatorioSalvoQuerySchema.parse({}), {});
  assert.equal(completoDoRelatorioSalvoQuerySchema.parse({ pagina: "a4" }).pagina, "a4");
  assert.equal(completoDoRelatorioSalvoQuerySchema.safeParse({ modelo: "categorias" }).success, false);
  assert.equal(LINHAS_DOS_LANCAMENTOS_POR_PAGINA.a4 > LINHAS_DOS_LANCAMENTOS_POR_PAGINA.apresentacao, true);
});
