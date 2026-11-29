import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";

import ts from "typescript";

import nextConfig from "../next.config.ts";

/**
 * Os dados de exemplo dos protótipos (prototipo-centro-de-custo-exemplos.ts,
 * propostas-exemplo.ts...) chegam por `import()` dentro de um ramo que só existe em desenvolvimento. O
 * rastreador do Next lista o arquivo mesmo assim, e `output: "standalone"` o copiaria para a imagem Docker.
 * `outputFileTracingExcludes` tira esses arquivos de todos os traços; este teste garante que um arquivo de
 * exemplo novo não fique de fora e que o código real dos protótipos nunca seja excluído.
 */
const picomatch = createRequire(import.meta.url)("next/dist/compiled/picomatch") as (glob: string | string[], opcoes: { dot: boolean; contains: boolean }) => (caminho: string) => boolean;

const APP = path.posix.join(import.meta.dirname.replace(/[\\]/g, "/"), "..");
const excludes = nextConfig.outputFileTracingExcludes ?? {};

function arquivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? arquivos(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
const posix = (caminho: string) => caminho.replace(/[\\]/g, "/");
/** Do jeito que o Next confere (collect-build-traces): o caminho absoluto contra `join(pasta do app, glob)`, com `dot` e `contains`. */
const excluido = (arquivo: string, rota = "/financeiro/notas-fiscais") => {
  const globs = Object.entries(excludes).filter(([chave]) => picomatch(chave, { dot: true, contains: true })(rota)).flatMap(([, valores]) => valores.map((g) => path.posix.join(APP, g)));
  return globs.length > 0 && picomatch(globs, { dot: true, contains: true })(posix(arquivo));
};

describe("exemplos dos protótipos fora da imagem (outputFileTracingExcludes)", () => {
  const todos = arquivos(path.join(APP, "app")).filter((f) => /\.tsx?$/.test(f));
  const exemplos = todos.filter((f) => /exempl/i.test(path.basename(f)));

  it("o glob vale para todas as rotas do app", () => {
    for (const rota of ["/", "/financeiro/notas-fiscais", "/financeiro/relatorios", "/financeiro/centro-de-custo", "/financeiro/centro-de-custo/[projeto]", "/comercial/propostas"]) {
      assert.ok(excluido(path.join(APP, "app/lib/propostas-exemplo.ts"), rota), rota);
    }
  });
  it("cada arquivo de exemplo de protótipo existente está coberto, para não esquecer um novo", () => {
    assert.ok(exemplos.length >= 2, "os exemplos atuais deviam ser encontrados");
    for (const f of exemplos) assert.ok(excluido(f), `${path.relative(APP, f)} vai para a imagem: cubra-o em outputFileTracingExcludes`);
  });
  it("os exemplos conhecidos estão cobertos", () => {
    for (const nome of ["prototipo-centro-de-custo-exemplos.ts", "prototipo-relatorios-exemplos.ts", "propostas-exemplo.ts"]) assert.ok(excluido(path.join(APP, "app/lib", nome)), nome);
  });
  it("o rastreador também exclui os exemplos de Relatórios com os separadores do Windows", () => {
    const projeto = "C:\\repo\\apps\\web";
    const arquivo = path.win32.join(projeto, "app/lib/prototipo-relatorios-exemplos.ts");
    const opcoes = { dot: true, contains: true };
    const globs = Object.entries(excludes)
      .filter(([rota]) => picomatch(rota, opcoes)("/financeiro/relatorios"))
      .flatMap(([, valores]) => valores.map((glob) => path.win32.join(projeto, glob)));
    assert.ok(picomatch(globs, opcoes)(arquivo));
  });
  it("o código real dos protótipos (portões, tipos, cálculos) não é excluído", () => {
    for (const nome of ["notas-fiscais.ts", "prototipo-centro-de-custo.ts", "prototipo-das-propostas.ts", "propostas.ts"]) {
      assert.equal(excluido(path.join(APP, "app/lib", nome)), false, nome);
    }
  });
});

it("os exemplos só são alcançados pelo import dinâmico da rota autenticada em dev/teste", () => {
  const raiz = path.resolve(import.meta.dirname, "../app");
  const exemplos = path.join(raiz, "lib", "prototipo-relatorios-exemplos.ts");
  const rota = path.join(raiz, "financeiro", "relatorios", "page.tsx");
  const arquivos = readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((nome) => /\.tsx?$/.test(nome)).map((nome) => path.join(raiz, nome));
  const fontes = new Map(arquivos.map((arquivo) => [arquivo, readFileSync(arquivo, "utf8")]));
  const dependencias = (arquivo: string) => {
    const { importedFiles } = ts.preProcessFile(fontes.get(arquivo)!, true, true);
    return importedFiles.filter(({ fileName }) => fileName.startsWith(".")).flatMap(({ fileName }) => {
      const base = path.resolve(path.dirname(arquivo), fileName);
      return [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]
        .filter((candidato) => fontes.has(candidato));
    });
  };
  const visitados = new Set<string>();
  function visitar(arquivo: string) {
    assert.notEqual(arquivo, exemplos, "Os exemplos foram alcançados por um módulo cliente");
    if (visitados.has(arquivo)) return;
    visitados.add(arquivo);
    dependencias(arquivo).forEach(visitar);
  }
  assert.ok(dependencias(rota).includes(exemplos), "O detector precisa reconhecer o import dinâmico");
  for (const [arquivo, fonte] of fontes) {
    if (/^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(fonte)) visitar(arquivo);
    if (arquivo !== rota) assert.ok(!dependencias(arquivo).includes(exemplos), arquivo);
  }
  assert.match(fontes.get(rota)!, /await exigirPagina\("\/financeiro\/relatorios"\);\s*if \(process\.env\.NODE_ENV === "development" \|\| process\.env\.NODE_ENV === "test"\) \{[^}]*import\("\.\.\/\.\.\/lib\/prototipo-relatorios-exemplos"\)/);
});
