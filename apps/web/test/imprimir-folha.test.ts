import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const ler = (caminho: string) => readFileSync(new URL(`../app/components/comercial/propostas/${caminho}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("a impressão da prévia da proposta imprime todas as folhas (Chromium)", () => {
  it("o html ganha o atributo só durante a impressão e o perde no afterprint", () => {
    const fonte = ler("imprimir-folha.ts");
    assert.match(fonte, /ATRIBUTO_DA_IMPRESSAO = "data-imprimindo-proposta"/);
    assert.match(fonte, /documentElement\.setAttribute\(ATRIBUTO_DA_IMPRESSAO/);
    assert.match(fonte, /const limpar = \(\) => \{[^}]*documentElement\.removeAttribute\(ATRIBUTO_DA_IMPRESSAO\)/);
    assert.match(fonte, /addEventListener\("afterprint", limpar\)/);
  });
  it("o CSS da prévia libera altura e overflow de html e body só com esse atributo, em @media print, e não no globals.css", () => {
    const css = ler("previa.module.css");
    const impressao = css.slice(css.indexOf("@media print"));
    assert.match(impressao, /html\[data-imprimindo-proposta\]\):has\(\.moldura\)[\s\S]*overflow: visible !important/);
    assert.match(impressao, /height: auto !important/);
    assert.doesNotMatch(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8"), /data-imprimindo-proposta/);
  });
});
