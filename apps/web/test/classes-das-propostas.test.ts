import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const pasta = path.join(path.dirname(fileURLToPath(import.meta.url)), "../app/components/comercial/propostas");

/**
 * Um `styles.algo` que não existe no CSS Module vira "undefined" na className (o <dialog> chegou a ter a classe literal
 * "undefined"). Este teste confere, em todos os componentes das Propostas, que cada classe usada existe no módulo importado.
 */
describe("as classes de CSS Module usadas nas Propostas existem", () => {
  it("nenhum componente usa uma classe que o módulo CSS não define", () => {
    const faltando: string[] = [];
    for (const arquivo of readdirSync(pasta).filter((nome) => nome.endsWith(".tsx"))) {
      const fonte = readFileSync(path.join(pasta, arquivo), "utf8");
      for (const [, nome, caminho] of fonte.matchAll(/import (\w+) from "(\.{1,2}\/[^"]+\.module\.css)"/g)) {
        const css = readFileSync(path.resolve(pasta, caminho!), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        const definidas = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]));
        for (const [, usada] of fonte.matchAll(new RegExp(String.raw`\b${nome}\.(\w+)`, "g"))) if (!definidas.has(usada)) faltando.push(`${arquivo}: ${nome}.${usada}`);
      }
    }
    assert.deepEqual([...new Set(faltando)], []);
  });
});
