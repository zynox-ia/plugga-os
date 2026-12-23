import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { enderecoDoLogin, vigiarSessao } from "../app/lib/sessao-expirada.ts";

const ORIGEM = "http://localhost:3000";

/** Um `fetch` falso: cada endereço responde com o status dado; `/api/auth/me` diz se a sessão ainda vale. */
function montar(status: number, sessao: number, pagina = "/pipelines") {
  const pedidos: string[] = [];
  let avisos = 0;
  const original = (async (entrada: RequestInfo | URL) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    pedidos.push(url);
    return new Response("{}", { status: url.endsWith("/api/auth/me") ? sessao : status });
  }) as typeof fetch;
  const vigia = vigiarSessao(original, { origem: ORIGEM, pagina: () => pagina, aoExpirar: () => { avisos += 1; } });
  return { vigia, pedidos, avisos: () => avisos };
}

/** A conferência da sessão corre por fora da resposta devolvida à tela. */
const assentar = () => new Promise((resolver) => setTimeout(resolver, 0));

describe("sessão vencida", () => {
  it("avisa quando a API recusa com 401 e a sessão acabou", async () => {
    const { vigia, avisos } = montar(401, 401);
    const resposta = await vigia.fetch("/api/leads/1", { method: "PATCH" });
    await assentar();
    assert.equal(resposta.status, 401, "a tela continua recebendo a resposta");
    assert.equal(avisos(), 1);
  });

  it("não avisa quando o 401 é de outra coisa e a sessão vale", async () => {
    const { vigia, avisos } = montar(401, 200);
    await vigia.fetch("/api/auth/mfa/disable", { method: "POST" });
    await assentar();
    assert.equal(avisos(), 0);
  });

  it("não se mete em resposta boa, outro site ou página pública", async () => {
    for (const [status, endereco, pagina] of [[200, "/api/leads", "/pipelines"], [401, "https://outro.exemplo/api/x", "/pipelines"], [401, "/api/auth/login", "/login"]] as const) {
      const { vigia, avisos, pedidos } = montar(status, 401, pagina);
      await vigia.fetch(endereco);
      await assentar();
      assert.equal(avisos(), 0, endereco);
      assert.equal(pedidos.length, 1, endereco);
    }
  });

  it("volta ao mesmo endereço depois do login", () => {
    assert.equal(enderecoDoLogin("/pipelines", "?lead=abc&aba=tarefas"), "/login?redirectTo=%2Fpipelines%3Flead%3Dabc%26aba%3Dtarefas");
  });
});

describe("sessão vencida, com o aviso já dispensado", () => {
  it("várias recusas ao mesmo tempo fazem uma só consulta da sessão", async () => {
    const { vigia, pedidos, avisos } = montar(401, 401);
    await Promise.all([vigia.fetch("/api/leads"), vigia.fetch("/api/notificacoes"), vigia.fetch("/api/leads/1", { method: "PATCH" })]);
    await assentar();
    assert.equal(pedidos.filter((url) => url === "/api/auth/me").length, 1);
    assert.equal(avisos(), 1);
  });

  it("depois de Voltar, consulta automática não reabre; tentar gravar reabre", async () => {
    const { vigia, pedidos, avisos } = montar(401, 401);
    await vigia.fetch("/api/notificacoes");
    await assentar();
    vigia.dispensar();
    await vigia.fetch("/api/notificacoes");
    await vigia.fetch(new Request(`${ORIGEM}/api/leads`));
    await assentar();
    assert.equal(avisos(), 1);
    assert.equal(pedidos.filter((url) => url === "/api/auth/me").length, 1);
    await vigia.fetch("/api/leads/1", { method: "PATCH" });
    await assentar();
    assert.equal(avisos(), 2);
    vigia.dispensar();
    await vigia.fetch(new Request(`${ORIGEM}/api/leads`, { method: "POST" }));
    await assentar();
    assert.equal(avisos(), 3);
    // O envio por XHR (evento) também é gravação.
    vigia.dispensar();
    await vigia.conferir();
    assert.equal(avisos(), 4);
  });
});

describe("sessão vencida, dispensada com a consulta a caminho", () => {
  function atrasado() {
    let responder: () => void = () => {};
    let avisos = 0;
    const original = (async (entrada: RequestInfo | URL) => {
      if (String(entrada).endsWith("/api/auth/me")) await new Promise<void>((r) => { responder = r; });
      return new Response("{}", { status: 401 });
    }) as typeof fetch;
    const vigia = vigiarSessao(original, { origem: ORIGEM, pagina: () => "/pipelines", aoExpirar: () => { avisos += 1; } });
    return { vigia, responder: async () => { responder(); await assentar(); }, avisos: () => avisos };
  }

  it("a resposta que chega depois de Voltar não reabre o aviso", async () => {
    const { vigia, responder, avisos } = atrasado();
    await vigia.fetch("/api/leads/1", { method: "PATCH" });
    vigia.dispensar();
    await responder();
    assert.equal(avisos(), 0);
  });

  it("gravar depois de Voltar, ainda na mesma consulta, reabre", async () => {
    const { vigia, responder, avisos } = atrasado();
    await vigia.fetch("/api/notificacoes");
    vigia.dispensar();
    await vigia.fetch("/api/leads/1", { method: "PATCH" });
    await responder();
    assert.equal(avisos(), 1);
  });
});
