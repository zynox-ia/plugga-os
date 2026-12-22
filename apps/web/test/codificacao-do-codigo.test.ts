import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

/**
 * O código-fonte é UTF-8 sem marca de ordem de bytes (BOM) e sem acento duplicado (a letra "í" que vira dois símbolos esquisitos, ou o travessão que vira três), que é o que sobra
 * quando um arquivo é regravado lendo UTF-8 como latin1. O teste varre a web, a API e o shared. O que escreve esse padrão DE PROPÓSITO
 * (o teste do nome de arquivo do upload, que prova a recuperação do nome mal codificado) fica de fora.
 */
const RAIZ = path.resolve(import.meta.dirname, "..", "..", "..");
const PASTAS = ["apps", "packages"];
const IGNORADAS = new Set(["node_modules", "dist", "coverage", "test-results", "playwright-report", "undefined", "x"]);
const EXTENSOES = /\.(ts|tsx|js|mjs|cjs|css|md|sql|json|prisma)$/;
const DE_PROPOSITO = new Set(["apps/api/src/common/upload.ts", "apps/api/src/common/upload.spec.ts"]);
/** O acento duplicado: letra de lead byte UTF-8 lida como latin1, seguida do byte de continuação; ou o travessão e as aspas, que viram três símbolos. */
const ACENTO_DUPLICADO = /[\u00C2\u00C3][\u0080-\u00BF]|\u00E2\u20AC/;

function arquivos(pasta: string, saida: string[] = []): string[] {
  for (const nome of readdirSync(pasta)) {
    // As pastas de saída do Next (".next", ".next-dev"…) e as demais com ponto ficam de fora.
    if (IGNORADAS.has(nome) || nome.startsWith(".")) continue;
    const caminho = path.join(pasta, nome);
    if (statSync(caminho).isDirectory()) arquivos(caminho, saida);
    else if (EXTENSOES.test(nome)) saida.push(caminho);
  }
  return saida;
}

describe("a codificação do código-fonte", () => {
  const todos = PASTAS.flatMap((p) => arquivos(path.join(RAIZ, p))).map((caminho) => ({ caminho, relativo: path.relative(RAIZ, caminho).replaceAll("\\", "/") }));

  it("nenhum arquivo tem acento duplicado (texto gravado com a codificação errada)", () => {
    const ruins = todos.filter(({ caminho, relativo }) => !DE_PROPOSITO.has(relativo) && ACENTO_DUPLICADO.test(readFileSync(caminho, "utf8"))).map((a) => a.relativo);
    assert.deepEqual(ruins, []);
  });

  it("nenhum arquivo começa com a marca de ordem de bytes (BOM)", () => {
    const ruins = todos.filter(({ caminho }) => readFileSync(caminho, "utf8").charCodeAt(0) === 0xfeff).map((a) => a.relativo);
    assert.deepEqual(ruins, []);
  });

  it("o padrão é mesmo reconhecido (a prova do próprio teste)", () => {
    assert.ok(ACENTO_DUPLICADO.test("Sa\u00C3\u00ADdas"));
    assert.ok(ACENTO_DUPLICADO.test("a \u00E2\u20AC\u201D b"));
    assert.equal(ACENTO_DUPLICADO.test("Saídas · período — ok"), false);
  });
});
