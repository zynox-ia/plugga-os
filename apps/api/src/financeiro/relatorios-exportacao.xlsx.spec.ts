import { writeFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { serialDoExcel, xlsxDosLancamentos } from "./relatorios-exportacao.xlsx";
import type { LancamentoExportado } from "./relatorios-exportacao.rules";

const lancamento = (extra: Partial<LancamentoExportado> = {}): LancamentoExportado => ({
  codigo: "SAI-0001", tipo: "Saída", dia: "2026-12-21", descricao: "Material elétrico", empresa: "Plugga", grupo: "3.01 Material", categoria: "3.01.01 Cabos",
  favorecido: "Fornecedor de exemplo", projeto: "", conta: "Banco de exemplo", situacao: "Em aberto", valor: "1234.50", ...extra,
});

/** As partes vão sem compressão: o XML aparece inteiro dentro do arquivo. */
const conteudo = async (linhas: LancamentoExportado[], base: "vencimento" | "competencia" = "vencimento") =>
  (await xlsxDosLancamentos(linhas, base, new Date("2026-12-22T12:00:00Z"))).toString("utf8");

describe("Excel dos Relatórios", () => {
  it("a data vira data do Excel e o valor vira número, inclusive o negativo", async () => {
    const xml = await conteudo([lancamento(), lancamento({ valor: "-10.00" })]);
    expect(serialDoExcel("2026-12-21")).toBe(46377);
    expect(serialDoExcel("1900-03-01")).toBe(61);
    expect(xml).toContain('<c r="C2" s="2"><v>46377</v></c>');
    expect(xml).toContain('<c r="L2" s="4"><v>1234.50</v></c>');
    expect(xml).toContain('<c r="L3" s="4"><v>-10.00</v></c>');
  });

  it("na Competência a data aparece como mês e ano", async () => {
    expect(await conteudo([lancamento({ dia: "2026-12-01" })], "competencia")).toContain('<c r="C2" s="3">');
  });

  it("texto que começa com = + - @ continua texto: sem fórmula e marcado com quotePrefix", async () => {
    const xml = await conteudo([lancamento({ descricao: "=2+2", favorecido: "@soma", projeto: "+55 92", conta: "-x" })]);
    expect(xml).not.toContain("<f>");
    for (const ref of ["D2", "H2", "I2", "J2"]) expect(xml).toMatch(new RegExp(`<c r="${ref}" t="inlineStr" s="5">`));
    expect(xml).toContain("=2+2");
  });

  it("escapa o XML e tira caracteres de controle", async () => {
    const xml = await conteudo([lancamento({ descricao: 'A & B <"c">\u0001' })]);
    expect(xml).toContain("A &amp; B &lt;&quot;c&quot;&gt;<");
    expect(xml.slice(xml.indexOf("<worksheet"), xml.indexOf("</worksheet>"))).not.toContain("\u0001");
  });

  it("traz as partes que o Excel exige, o cabeçalho congelado e o filtro", async () => {
    const xml = await conteudo([lancamento()]);
    for (const parte of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]) expect(xml).toContain(parte);
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<autoFilter ref="A1:L2"/>');
  });

  it.runIf(process.env.XLSX_DE_AMOSTRA)("grava uma amostra para abrir no Excel", async () => {
    await writeFile(process.env.XLSX_DE_AMOSTRA!, await xlsxDosLancamentos([lancamento({ descricao: "=2+2" }), lancamento({ valor: "-10.00", dia: "2026-01-05" })], "vencimento", new Date()));
  });
});
