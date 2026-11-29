import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";


/**
 * O Next 15 clona o corpo da requisição para o middleware, com teto de 10 MiB: acima disso o clone trunca e a rota recebe só o
 * começo. As rotas de upload das notas fiscais (até 25 MB) ficam FORA do matcher: o corpo chega inteiro, em stream, ao proxy, que
 * já faz tudo o que o middleware fazia para /api (origem, cookie, 404 com envelope) e conta os bytes reais.
 */
const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as { pathToRegexp: (caminho: string) => RegExp };
// O middleware importa next/server (não carrega no node --test): o matcher é lido do texto, e tem de ser um literal (o Next o analisa estaticamente).
const fonte = readFileSync(new URL("../middleware.ts", import.meta.url), "utf8");
const matcher = /matcher:\s*\[\s*"([^"]+)"\s*\]/.exec(fonte)?.[1];
assert.ok(matcher, "o matcher do middleware é um literal de texto");
const passaPeloMiddleware = (caminho: string) => pathToRegexp(matcher).test(caminho);
const ID = "00000000-0000-4000-8000-000000001001";

describe("o middleware não vê o corpo dos uploads das notas fiscais (PLU-361)", () => {
  it("as rotas de upload das notas e da ação registrar_nf da ficha ficam fora do matcher", () => {
    for (const caminho of [
      "/api/financeiro/notas-fiscais",
      `/api/financeiro/notas-fiscais/${ID}`,
      `/api/financeiro/notas-fiscais/${ID}/arquivo`,
      `/api/financeiro/lancamentos/${ID}/acoes`,
    ]) {
      assert.equal(passaPeloMiddleware(caminho), false, caminho);
    }
  });

  it("as rotas de upload da Engenharia que passam de 10 MiB também ficam fora do matcher (PLU-365)", () => {
    for (const caminho of [
      `/api/engenharia/obras/${ID}/documentos`,
      `/api/engenharia/ordens-de-servico/${ID}/fotos`,
      `/api/engenharia/ordens-de-servico/${ID}/termo/pdf-assinado`,
      "/api/engenharia/monitoramento/solarman/conferir",
    ]) {
      assert.equal(passaPeloMiddleware(caminho), false, caminho);
    }
  });

  it("o resto da Engenharia segue pelo middleware: leituras, ações, termo na tela, importação da planilha e nomes parecidos (PLU-365)", () => {
    for (const caminho of [
      "/engenharia/obras", `/api/engenharia/obras/${ID}`, `/api/engenharia/obras/${ID}/documentos/${ID}`, `/api/engenharia/obras/${ID}/documentos/x`,
      `/api/engenharia/ordens-de-servico/${ID}/acoes`, `/api/engenharia/ordens-de-servico/${ID}/termo`, `/api/engenharia/ordens-de-servico/${ID}/fotos/x`,
      `/api/engenharia/ordens-de-servico/${ID}/arquivos/${ID}`, "/api/engenharia/usinas/importacao", "/api/engenharia/monitoramento",
      "/api/engenharia/monitoramento/solarman/conferir/x", "/api/engenharia/monitoramento/conferencias/x/print",
    ]) {
      assert.equal(passaPeloMiddleware(caminho), true, caminho);
    }
  });

  it("o resto segue pelo middleware: páginas, outras rotas de /api, e nomes parecidos", () => {
    for (const caminho of [
      "/", "/financeiro/notas-fiscais", "/financeiro/lancamentos", "/api/financeiro/lancamentos", `/api/financeiro/lancamentos/${ID}`,
      `/api/financeiro/lancamentos/${ID}/anexos`, `/api/financeiro/lancamentos/${ID}/acoes/x`, "/api/financeiro/notas-fiscais-de-verdade/x",
      "/api/auth/login", "/api/financeiro/contas-correntes", `/api/financeiro/contas-correntes/${ID}/extratos`,
    ]) {
      assert.equal(passaPeloMiddleware(caminho), true, caminho);
    }
  });

  it("os estáticos de sempre continuam de fora", () => {
    for (const caminho of ["/_next/static/x.js", "/brand/logo.svg", "/fonts/a.woff2", "/favicon.ico"]) assert.equal(passaPeloMiddleware(caminho), false, caminho);
  });
});
