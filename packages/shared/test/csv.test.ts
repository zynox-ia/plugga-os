import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BOM_DO_CSV, celulaDoCsv, decimalNoCsv, linhaDoCsv, numeroDoCsv, pareceFormula, textoDoCsv, textoSemFormula } from "../dist/csv.js";

describe("CSV para planilha em pt-BR (PLU-360)", () => {
  it("decimal com vírgula, sem passar por número", () => {
    assert.equal(decimalNoCsv("1234.56"), "1234,56");
    assert.equal(decimalNoCsv("-200.5"), "-200,50");
    assert.equal(decimalNoCsv("7"), "7,00");
    assert.equal(decimalNoCsv("0.00"), "0,00");
  });

  it("texto que a planilha leria como fórmula ganha apóstrofo e aspas", () => {
    for (const perigoso of ["=HYPERLINK(\"http://x\")", "+1+1", "-2+3", "@SUM(A1)", "\tTab", "\rRetorno", "＝1+1", "＋1", "－2", "＠cmd", " =1+1", "　=1+1", "\u0001=1", "\n=1"]) {
      assert.equal(pareceFormula(perigoso), true, JSON.stringify(perigoso));
      assert.equal(textoSemFormula(perigoso), `'${perigoso}`);
      assert.ok(celulaDoCsv(perigoso).startsWith("\"'"), JSON.stringify(perigoso));
    }
    assert.equal(celulaDoCsv("=1+1"), "\"'=1+1\"");
  });

  it("texto comum, com número ou acento, segue como está", () => {
    for (const comum of ["Água e esgoto", "13º salário", "ISS", "", "1+1", "a=b", "Nota 12-3"]) {
      assert.equal(pareceFormula(comum), false, comum);
      assert.equal(celulaDoCsv(comum), comum);
    }
  });

  it("separador, aspas e quebra de linha pedem aspas, com as aspas duplicadas", () => {
    assert.equal(celulaDoCsv("Impostos; taxas"), "\"Impostos; taxas\"");
    assert.equal(celulaDoCsv("ISS \"municipal\""), "\"ISS \"\"municipal\"\"\"");
    assert.equal(celulaDoCsv("a\nb"), "\"a\nb\"");
  });

  it("o número vai cru, mesmo negativo, para a planilha somar; a data e o texto de data não são fórmula", () => {
    assert.equal(celulaDoCsv(numeroDoCsv("-200,50")), "-200,50");
    assert.equal(celulaDoCsv(numeroDoCsv("1234,00")), "1234,00");
    assert.equal(celulaDoCsv("29/11/2026"), "29/11/2026");
    assert.equal(linhaDoCsv(["SAI-0001", "29/11/2026", "-x", numeroDoCsv("-1,00")]), "SAI-0001;29/11/2026;\"'-x\";-1,00");
  });

  it("o arquivo leva o BOM, CRLF entre as linhas e uma quebra no fim", () => {
    const csv = textoDoCsv([["a", "b"], [numeroDoCsv("1,50"), "=x"]]);
    assert.ok(csv.startsWith(BOM_DO_CSV));
    assert.equal(csv.slice(1), "a;b\r\n1,50;\"'=x\"\r\n");
  });
});
