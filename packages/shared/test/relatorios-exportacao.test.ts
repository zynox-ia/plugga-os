import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { exportarRelatorioQuerySchema, exportarRelatorioSalvoQuerySchema, formatoDaPaginaSchema, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO } from "../dist/relatorios-exportacao.js";

describe("consultas da exportação dos relatórios (PLU-360)", () => {
  it("o relatório salvo só aceita o formato", () => {
    assert.deepEqual(exportarRelatorioSalvoQuerySchema.parse({ formato: "xlsx" }), { formato: "xlsx" });
    assert.equal(exportarRelatorioSalvoQuerySchema.safeParse({ formato: "docx" }).success, false);
    assert.equal(exportarRelatorioSalvoQuerySchema.safeParse({}).success, false);
    assert.equal(exportarRelatorioSalvoQuerySchema.safeParse({ formato: "pdf", modelo: "categorias" }).success, false);
  });

  it("a definição na query é a do resultado, com o formato à parte", () => {
    const lida = exportarRelatorioQuerySchema.parse({ formato: "csv", modelo: "categorias", atalho: "mes", base: "vencimento", empresa: "plugga,waze" });
    assert.equal(lida.formato, "csv");
    assert.equal(lida.definicao.modelo, "categorias");
    assert.deepEqual(lida.definicao.periodo, { atalho: "mes" });
    assert.deepEqual(lida.definicao.filtros.empresa, ["plugga", "waze"]);
  });

  it("o nome do relatório vai junto, opcional e com o limite do cadastro", () => {
    const lida = exportarRelatorioQuerySchema.parse({ formato: "pdf", nome: "  Fechamento de novembro ", modelo: "categorias", de: "2026-11-01", ate: "2026-11-30" });
    assert.equal(lida.nome, "Fechamento de novembro");
    assert.deepEqual(lida.definicao.periodo, { de: "2026-11-01", ate: "2026-11-30" });
    assert.equal(exportarRelatorioQuerySchema.parse({ formato: "pdf", modelo: "categorias", atalho: "mes" }).nome, undefined);
    assert.equal(exportarRelatorioQuerySchema.safeParse({ formato: "pdf", nome: "x".repeat(101), modelo: "categorias", atalho: "mes" }).success, false);
    assert.equal(exportarRelatorioQuerySchema.safeParse({ formato: "pdf", nome: " ", modelo: "categorias", atalho: "mes" }).success, false);
  });

  it("formato ausente, formato inválido e filtro fora do modelo são recusados", () => {
    assert.equal(exportarRelatorioQuerySchema.safeParse({ modelo: "categorias", atalho: "mes" }).success, false);
    assert.equal(exportarRelatorioQuerySchema.safeParse({ formato: "txt", modelo: "categorias", atalho: "mes" }).success, false);
    assert.equal(exportarRelatorioQuerySchema.safeParse({ formato: "pdf", modelo: "categorias", atalho: "mes", inexistente: "x" }).success, false);
  });

  it("o teto é de 20.000 lançamentos", () => {
    assert.equal(LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO, 20_000);
  });
});

describe("formato da página do PDF (Entrega 7)", () => {
  it("o PDF tem dois formatos de página: Apresentação (padrão da API) e A4 em pé; só valem no pedido de exportação (Entrega 7)", () => {
    assert.deepEqual(exportarRelatorioSalvoQuerySchema.parse({ formato: "pdf", pagina: "a4" }), { formato: "pdf", pagina: "a4" });
    assert.deepEqual(exportarRelatorioSalvoQuerySchema.parse({ formato: "pdf" }), { formato: "pdf" });
    assert.equal(exportarRelatorioSalvoQuerySchema.safeParse({ formato: "pdf", pagina: "carta" }).success, false);
    const lida = exportarRelatorioQuerySchema.parse({ formato: "pdf", pagina: "apresentacao", modelo: "categorias", atalho: "mes" });
    assert.equal(lida.pagina, "apresentacao");
    assert.equal(lida.definicao.modelo, "categorias");
    assert.equal(exportarRelatorioQuerySchema.parse({ formato: "pdf", modelo: "categorias", atalho: "mes" }).pagina, undefined);
    assert.equal(exportarRelatorioQuerySchema.safeParse({ formato: "pdf", pagina: "paisagem", modelo: "categorias", atalho: "mes" }).success, false);
    assert.equal(formatoDaPaginaSchema.safeParse("a4").success, true);
  });
});
