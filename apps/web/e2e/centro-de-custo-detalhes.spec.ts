import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { registrarNotaDoRun } from "./support/notas-do-run";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * A janela de detalhes do Centro de custo e as listas, de ponta a ponta contra a API local (ajustes da Entrega 6):
 * - devolver ao estoque abate o projeto (a linha de material, o valor, o gasto e o resultado), pelo custo médio do item, e não passa do que o projeto usa;
 * - "Ver nota fiscal" da conta a pagar abre a nota pelo id que a ficha traz, sem procurar entre as notas;
 * - o modal de 680 px rola por dentro em todas as abas (desktop e celular) e nada fica cortado;
 * - o projeto sem movimento fica limpo na Lista e nos Cards;
 * - não existe botão de ajustes ao lado do filtro de empresa.
 *
 * Dados sintéticos criados por API com a marca da execução (a limpeza apaga o que a leva); o cliente é desativado no afterAll.
 * Projeto principal: orçamento 50.000,00; conta paga de material 8.000,00 (com nota fiscal viva); conta aberta 1.500,00; cobrança de 12.000,00;
 * Cabo: 40 m a R$ 12,50 saíram do estoque para o projeto (500,00); mais itens, contas, cobranças e pedidos para a janela ter o que rolar.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.243" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 240_000 });

const expectar = expect.configure({ timeout: 20_000 });
const sufixo = Date.now().toString(36).toUpperCase();
const marca = () => marcaDaExecucao();
const nomeDoCliente = () => `Cliente ${marca()} CD ${sufixo} (sintético)`;
const nomeDoProjeto = () => `Projeto ${marca()} CD ${sufixo} (sintético)`;
const nomeDoProjetoVazio = () => `Projeto ${marca()} CD ${sufixo} vazio (sintético)`;
const nomeDoCabo = () => `Cabo ${marca()} CD ${sufixo} (sintético)`;
const dia = (dias: number) => new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
const hoje = dia(0);

const PDF = { name: "comprovante-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };

const dados = { clienteId: "", projetoId: "", projetoVazioId: "", itemId: "", fornecedorId: "", contaComNota: "", contaSemNota: "", numeroDaNota: "" };

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const ok = async (resposta: Awaited<ReturnType<APIRequestContext["post"]>>, esperado: number | number[] = [200, 201]) => {
    const texto = await resposta.text();
    expect([esperado].flat(), texto).toContain(resposta.status());
    expect(texto.length, `corpo vazio (${resposta.status()} ${resposta.url()} ${JSON.stringify(resposta.headers())})`).toBeGreaterThan(0);
    return JSON.parse(texto) as Record<string, unknown> & { id: string };
  };

  const cliente = await ok(await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente(), email: `cd-${sufixo.toLowerCase()}@teste.local` } }));
  dados.clienteId = ((cliente as unknown as { client: { id: string } }).client).id;

  const opcoesDasObras = (await (await request.get("/api/engenharia/obras/opcoes")).json()) as { responsaveis: { id: string; nome: string }[] };
  const novaObra = async (nome: string) => ok(await request.post("/api/engenharia/obras", { headers: H, data: {
    empresa: "plugga", clienteId: dados.clienteId, nome, tipo: "obra_solar", potenciaKwp: "30", responsavelId: opcoesDasObras.responsaveis[0]?.id ?? null, inicioEm: dia(-30), entregaPrevistaEm: dia(120),
  } }));
  const obra = await novaObra(nomeDoProjeto());
  dados.projetoId = obra.id;
  await ok(await request.patch(`/api/engenharia/obras/${obra.id}`, { headers: H, data: { orcamento: "50000.00" } }), 200);
  dados.projetoVazioId = (await novaObra(nomeDoProjetoVazio())).id;

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = (natureza: string, tipo: "receita" | "despesa") => opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === tipo && c.natureza === natureza && c.ativa);
  const receita = categoria("receita", "receita");
  const material = categoria("material", "despesa");
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa);
  const fornecedor = opcoes.fornecedores[0];
  expect(receita && material && conta && fornecedor, "categorias, conta corrente e fornecedor da Plugga no seed").toBeTruthy();
  dados.fornecedorId = fornecedor!.id;

  // Dez cobranças (uma por competência) e dez contas abertas, para as abas Entradas e Saídas terem o que rolar.
  for (let n = 1; n <= 10; n++) {
    await ok(await request.post("/api/financeiro/cobrancas", { headers: H, data: {
      empresa: "plugga", clientId: dados.clienteId, competencia: `2031-${String(n).padStart(2, "0")}`, categoriaId: receita!.id, descricao: `Parcela ${n} ${marca()} CD ${sufixo} (sintético)`, valor: "1200.00", vencimento: dia(10 + n), ucIds: [], projetoId: obra.id,
    } }));
  }
  const novaConta = async (descricao: string, valor: string, categoriaId?: string) => (await ok(await request.post("/api/financeiro/lancamentos", { headers: H, data: {
    empresa: "plugga", fornecedorId: fornecedor!.id, ...(categoriaId ? { categoriaId } : {}), contaCorrenteId: conta!.id, descricao: `${descricao} ${marca()} CD ${sufixo} (sintético)`, valor, vencimento: dia(10), forma: "pix", projetoId: obra.id,
  } }))) as unknown as Lancamento;
  const pagar = async (l: Lancamento) => {
    await ok(await request.post(`/api/financeiro/lancamentos/${l.id}/acoes`, { headers: H, data: { acao: "aprovar" } }));
    await ok(await request.post(`/api/financeiro/lancamentos/${l.id}/anexos`, { headers: H, multipart: { tipo: "comprovante", arquivo: PDF } }));
    await ok(await request.post(`/api/financeiro/lancamentos/${l.id}/acoes`, { headers: H, data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta!.id, pagoEm: hoje } }));
  };
  const comNota = await novaConta("Material com nota", "8000.00", material!.id);
  await pagar(comNota);
  dados.contaComNota = comNota.id;
  const semNota = await novaConta("Material sem nota", "700.00", material!.id);
  await pagar(semNota);
  dados.contaSemNota = semNota.id;
  for (let n = 1; n <= 9; n++) await novaConta(`Conta aberta ${n}`, "150.00");

  // A nota fiscal viva da conta paga (a conta sem nota não tem).
  dados.numeroDaNota = String((Date.now() % 800_000_000) + 100_000_000);
  const nota = await ok(await request.post("/api/financeiro/notas-fiscais", { headers: H, multipart: {
    dados: JSON.stringify({ tipo: "saida", empresa: "plugga", modelo: "nfe", numero: dados.numeroDaNota, emitidaEm: hoje, valor: "8000.00", contraparteId: fornecedor!.id, lancamentoId: comNota.id }),
  } }));
  registrarNotaDoRun(nota.id);

  // O estoque: o cabo (40 m para o projeto, a R$ 12,50) e mais seis itens com uma saída pequena cada.
  const novoItem = async (nome: string, saldo: string, custo: string) => ok(await request.post("/api/suprimentos/estoque/itens", { headers: H, data: {
    empresa: "plugga", nome, categoria: "material_eletrico", unidade: "m", estoqueMinimo: "0", saldoInicial: saldo, custoUnitario: custo,
  } }));
  dados.itemId = (await novoItem(nomeDoCabo(), "100", "12.50")).id;
  await ok(await request.post("/api/suprimentos/estoque/movimentacoes", { headers: H, data: { tipo: "saida", itemId: dados.itemId, quantidade: "40", destino: { tipo: "obra", obraId: obra.id } } }));
  for (let n = 1; n <= 6; n++) {
    const outro = await novoItem(`Peça ${n} ${marca()} CD ${sufixo} (sintético)`, "20", "10.00");
    await ok(await request.post("/api/suprimentos/estoque/movimentacoes", { headers: H, data: { tipo: "saida", itemId: outro.id, quantidade: "2", destino: { tipo: "obra", obraId: obra.id } } }));
  }
  for (let n = 1; n <= 6; n++) {
    await ok(await request.post("/api/suprimentos/compras/pedidos", { headers: H, data: {
      empresa: "plugga", titulo: `Pedido ${n} ${marca()} CD ${sufixo} (sintético)`, destino: "obra", obraId: obra.id, itens: [{ descricao: "Perfil de alumínio", quantidade: "10", unidade: "un" }], prazoEntregaDesejado: dia(30),
    } }));
  }
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

test.afterAll(async ({ request, baseURL }) => {
  if (!dados.clienteId) return;
  const resposta = await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  expect(resposta.ok(), await resposta.text()).toBe(true);
});

const lerProjeto = async (page: Page, id = dados.projetoId) => {
  const r = await page.request.get(`/api/financeiro/centro-de-custo/${id}`);
  expect(r.status(), await r.text()).toBe(200);
  return ((await r.json()) as { projeto: { resumo: Record<string, string>; material: { nome: string; quantidade: string; valor: string; itemId: string }[]; contagens: Record<string, number> } }).projeto;
};
const abrirAba = async (page: Page, aba: string): Promise<Locator> => {
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/centro-de-custo?busca=${encodeURIComponent(`${marca()} CD ${sufixo}`)}&projeto=${dados.projetoId}&aba=${aba}`);
  const janela = page.getByRole("dialog", { name: /Detalhes do projeto/ });
  await expectar(janela).toBeVisible();
  return janela;
};

test("devolver ao estoque abate o projeto: a linha de material, o valor, o gasto e o resultado, e não passa do que o projeto usa", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const antes = await lerProjeto(page);
  const cabo = antes.material.find((m) => m.nome === nomeDoCabo())!;
  expect(cabo).toMatchObject({ quantidade: "40", valor: "500.00" });
  // Gasto = pago (8.700) + material (500 do cabo + 6 × 20 das peças).
  expect(antes.resumo.material).toBe("620.00");
  expect(antes.contagens.material).toBe(7);

  const janela = await abrirAba(page, "material");
  const linha = janela.locator(`[aria-label="Mais ações: ${nomeDoCabo()}"]`);
  await linha.scrollIntoViewIfNeeded();
  await linha.click();
  await page.getByRole("menuitem", { name: "Devolver ao estoque" }).click();
  const devolucao = page.getByRole("dialog", { name: "Devolver ao estoque" });
  await expectar(devolucao).toBeVisible();
  await expectar(devolucao).toContainText("40 m");
  // Não pede o custo: o item tem custo médio e a devolução volta por ele.
  await expect(devolucao.getByLabel(/^Custo por/)).toHaveCount(0);

  // Acima do que o projeto usa: a janela diz, sem gravar.
  await devolucao.getByLabel("Quantidade devolvida").fill("41");
  await devolucao.getByRole("button", { name: "Devolver ao estoque", exact: true }).click();
  await expectar(devolucao.getByText("Não passa de 40 m, o que o projeto usa.")).toBeVisible();
  expect((await lerProjeto(page)).resumo.material).toBe("620.00");

  // 15 m voltam: "Fica no projeto" mostra 25 m antes de gravar.
  await devolucao.getByLabel("Quantidade devolvida").fill("15");
  await expectar(devolucao.getByText("25 m").first()).toBeVisible();
  await devolucao.getByRole("button", { name: "Devolver ao estoque", exact: true }).click();
  await expectar(janela.getByText(`15 m de ${nomeDoCabo()} voltaram ao estoque.`)).toBeVisible();

  const depois = await lerProjeto(page);
  const caboDepois = depois.material.find((m) => m.nome === nomeDoCabo())!;
  expect(caboDepois).toMatchObject({ quantidade: "25", valor: "312.50" });
  expect(depois.resumo.material).toBe("432.50");
  expect(depois.resumo.gasto).toBe(String((8700 + 432.5).toFixed(2)));
  // A linha da aba mostra o líquido: 25 m e R$ 312,50 (só uma linha do cabo).
  const linhaDoCabo = janela.getByText(nomeDoCabo(), { exact: true });
  await expectar(linhaDoCabo).toHaveCount(2); // o nome na linha e na legenda do meio círculo
  const tabela = janela.getByLabel("Itens retirados do estoque");
  await expectar(tabela.getByText("25 m", { exact: true })).toBeVisible();
  await expectar(tabela.getByText("R$ 312,50", { exact: true })).toBeVisible();

  // O estoque recebeu os 15 m pelo custo médio do item (12,50), sem mudar o custo.
  const item = await page.request.get(`/api/suprimentos/estoque/itens/${dados.itemId}`);
  expect(item.status(), await item.text()).toBe(200);
  expect(((await item.json()) as { saldo: { emEstoque: string; custoMedio: string } }).saldo).toMatchObject({ emEstoque: "75.000", custoMedio: "12.50" });

  // O servidor confere também: 26 m passam dos 25 que o projeto usa (409 com o campo quantidade).
  const demais = await page.request.post("/api/suprimentos/estoque/movimentacoes", { headers: { origin: new URL(baseURL!).origin }, data: { tipo: "entrada", itemId: dados.itemId, quantidade: "26", origem: { tipo: "devolucao", obraId: dados.projetoId } } });
  expect(demais.status()).toBe(409);
  expect(JSON.stringify(await demais.json())).toContain("passa do que o projeto usou");

  // Devolver os 25 que restam tira o item do projeto (e das contagens), e o gasto cai o que ele pesava.
  await janela.locator(`[aria-label="Mais ações: ${nomeDoCabo()}"]`).click();
  await page.getByRole("menuitem", { name: "Devolver ao estoque" }).click();
  await devolucao.getByLabel("Quantidade devolvida").fill("25");
  await devolucao.getByRole("button", { name: "Devolver ao estoque", exact: true }).click();
  await expectar(janela.getByText(`25 m de ${nomeDoCabo()} voltaram ao estoque.`)).toBeVisible();
  const vazio = await lerProjeto(page);
  expect(vazio.material.find((m) => m.nome === nomeDoCabo())).toBeUndefined();
  expect(vazio.resumo.material).toBe("120.00");
  expect(vazio.contagens.material).toBe(6);
  await expectar(janela.locator(`[aria-label="Mais ações: ${nomeDoCabo()}"]`)).toHaveCount(0);
});

test("Ver nota fiscal da conta a pagar abre a nota pelo id da ficha, sem procurar a nota entre as notas; sem nota, avisa", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const listasDeNotas: string[] = [];
  page.on("request", (r) => { if (/\/api\/financeiro\/notas-fiscais(\?|$)/.test(r.url())) listasDeNotas.push(r.url()); });

  // A ficha traz o id da nota viva da conta (e nulo na que não tem).
  const projeto = (await (await page.request.get(`/api/financeiro/centro-de-custo/${dados.projetoId}`)).json()) as { projeto: { saidas: { id: string; notaId: string | null }[] } };
  expect(projeto.projeto.saidas.find((s) => s.id === dados.contaComNota)?.notaId).toMatch(/^[0-9a-f-]{36}$/);
  expect(projeto.projeto.saidas.find((s) => s.id === dados.contaSemNota)?.notaId).toBeNull();

  const janela = await abrirAba(page, "saidas");
  await janela.locator('[aria-label^="Mais ações: Material com nota"]').first().click();
  await page.getByRole("menuitem", { name: "Ver nota fiscal" }).click();
  const nota = page.getByRole("dialog").filter({ hasText: `NF-e nº ${dados.numeroDaNota}` });
  await expectar(nota).toBeVisible();
  await expectar(nota).toContainText("R$ 8.000");
  expect(listasDeNotas, "nenhuma varredura da lista de notas").toEqual([]);
  await nota.getByRole("button", { name: /Fechar/ }).first().click();
  await expectar(nota).toBeHidden();

  await janela.locator('[aria-label^="Mais ações: Material sem nota"]').first().click();
  await page.getByRole("menuitem", { name: "Ver nota fiscal" }).click();
  await expectar(janela.getByText("Esta conta ainda não tem nota fiscal vinculada.")).toBeVisible();
  expect(listasDeNotas).toEqual([]);
});

/** O elemento que rola dentro do modal: o único com rolagem vertical e conteúdo maior que a caixa. */
const rolagemDoModal = (janela: Locator) => janela.evaluate((dialogo) => {
  const candidatos = [...dialogo.querySelectorAll<HTMLElement>("*")].filter((e) => ["auto", "scroll"].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
  const el = candidatos[0];
  if (!el) return null;
  // No topo o começo do conteúdo está dentro da caixa; no fim, o fim do conteúdo (o último elemento pode ser mais alto que a caixa: conta a base).
  el.scrollTop = 0;
  const comecoVisivel = el.firstElementChild ? el.firstElementChild.getBoundingClientRect().top >= el.getBoundingClientRect().top - 1 : true;
  el.scrollTop = el.scrollHeight;
  const caixa = el.getBoundingClientRect();
  const ultimo = el.lastElementChild?.getBoundingClientRect();
  const d = dialogo.getBoundingClientRect();
  return {
    rolaPorDentro: true, quantos: candidatos.length, alturaDoModal: Math.round(d.height), baseDoModal: Math.round(d.bottom), alturaDaJanela: window.innerHeight, comecoVisivel,
    ultimoVisivel: ultimo ? ultimo.bottom <= caixa.bottom + 1 : true,
    modalSemRolagemPropria: (dialogo as HTMLElement).scrollHeight <= (dialogo as HTMLElement).clientHeight + 1,
    semRolagemLateral: el.scrollWidth <= el.clientWidth + 1,
  };
});

for (const tela of [{ nome: "desktop", largura: 1440, altura: 900 }, { nome: "celular", largura: 390, altura: 844 }]) {
  test(`o modal de detalhes rola por dentro em todas as abas e nada é cortado (${tela.nome})`, async ({ page }) => {
    await page.setViewportSize({ width: tela.largura, height: tela.altura });
    for (const aba of ["visao-geral", "entradas", "saidas", "material", "compras"]) {
      const janela = await abrirAba(page, aba);
      await expectar(janela.getByRole("tab", { selected: true })).toBeVisible();
      // O conteúdo carregou (a aba tem linhas) antes de medir.
      await page.waitForTimeout(600);
      const medidas = await rolagemDoModal(janela);
      const caixa = await janela.boundingBox();
      expect(caixa, aba).not.toBeNull();
      if (tela.nome === "desktop") expect(Math.round(caixa!.height), `${aba}: altura fixa`).toBe(680);
      expect(caixa!.y, `${aba}: o topo do modal está na tela`).toBeGreaterThanOrEqual(0);
      expect(caixa!.y + caixa!.height, `${aba}: a base do modal está na tela`).toBeLessThanOrEqual(tela.altura + 1);
      // Entradas, Saídas, Material e Compras têm mais linhas que cabem: rolam por dentro. A Visão geral rola se não couber (no celular sim).
      if (aba !== "visao-geral") expect(medidas, `${aba}: rola por dentro`).not.toBeNull();
      if (medidas) {
        expect(medidas.comecoVisivel, `${aba}: o começo do conteúdo aparece no topo`).toBe(true);
        expect(medidas.ultimoVisivel, `${aba}: o fim do conteúdo aparece ao rolar`).toBe(true);
        expect(medidas.modalSemRolagemPropria, `${aba}: o modal em si não rola`).toBe(true);
        expect(medidas.semRolagemLateral, `${aba}: sem rolagem lateral`).toBe(true);
      }
      const pagina = await page.evaluate(() => ({ largura: document.documentElement.scrollWidth, janela: window.innerWidth }));
      expect(pagina.largura, `${aba}: a página não ganha rolagem lateral`).toBeLessThanOrEqual(pagina.janela);
    }
  });
}

test("o projeto sem movimento fica limpo na Lista e nos Cards: traço discreto e \"Sem movimento\", sem riscos apagados nem resultado em caixa cinza; com movimento nada muda", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  const busca = encodeURIComponent(`${marca()} CD ${sufixo}`);

  await page.goto(`/financeiro/centro-de-custo?busca=${busca}&visao=lista`);
  const vazio = page.getByRole("row").filter({ hasText: nomeDoProjetoVazio() });
  await expectar(vazio).toBeVisible();
  await expect(vazio).toContainText("Sem movimento");
  await expect(vazio.getByRole("img")).toHaveCount(0); // sem o gráfico de riscos apagado
  await expect(vazio).not.toContainText("—"); // nem o resultado "—" na caixa cinza
  await expect(vazio).not.toContainText("R$ 0");
  // O projeto com movimento segue com o gasto, o recebido, os riscos e o selo do resultado.
  const cheio = page.getByRole("row").filter({ hasText: nomeDoProjeto() }).first();
  await expect(cheio.getByRole("img", { name: /^Gasto R\$/ })).toBeVisible();
  await expect(cheio).not.toContainText("Sem movimento");

  await page.goto(`/financeiro/centro-de-custo?busca=${busca}`);
  const cardVazio = page.getByRole("article", { name: new RegExp(nomeDoProjetoVazio().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
  await expectar(cardVazio).toBeVisible();
  await expect(cardVazio).toContainText("Sem movimento");
  await expect(cardVazio).not.toContainText("—");
  await expect(cardVazio).not.toContainText("R$ 0");
  const cardCheio = page.getByRole("article", { name: new RegExp(nomeDoProjeto().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?! vazio)") });
  await expect(cardCheio.first()).not.toContainText("Sem movimento");
});

test("não existe botão de ajustes ao lado do filtro de empresa, em nenhuma visão (desktop e celular)", async ({ page }) => {
  await bloquearTerceiros(page);
  for (const tela of [{ largura: 1440, altura: 900 }, { largura: 390, altura: 844 }]) {
    await page.setViewportSize({ width: tela.largura, height: tela.altura });
    for (const visao of ["cards", "lista", "clientes"]) {
      await page.goto(`/financeiro/centro-de-custo?visao=${visao}`);
      await expectar(page.getByRole("heading", { name: "Centro de custo", level: 1 })).toBeVisible();
      const principal = page.locator("main");
      // Nenhum botão de controles/ajustes/filtros avançados na página (a engrenagem do topo é a Configurações do sistema, fora do `main`).
      await expect(principal.getByRole("button", { name: /ajuste|controles|filtros avançados|configurar filtro/i })).toHaveCount(0);
      // O filtro de empresa vem sozinho: o vizinho dele na faixa não é um botão de ícone sem nome.
      const empresa = principal.getByRole("combobox").filter({ hasText: /empresas|Plugga|Waze/ }).or(principal.getByRole("button", { name: /empresa/i })).first();
      await expect(empresa).toBeVisible();
      const irmaos = await empresa.evaluate((el) => {
        const faixa = el.closest("div")?.parentElement;
        return faixa ? [...faixa.querySelectorAll("button")].filter((b) => !el.contains(b) && !b.closest("[role=tablist]")).map((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim()) : [];
      });
      expect(irmaos.filter((t) => /ajuste|controle|slider|filtro/i.test(t)), `${visao} ${tela.largura}`).toEqual([]);
    }
  }
});

test("quem só tem a tela Centro de custo não vê Ver detalhes, Baixar comprovante nem Ver nota fiscal (a API responderia 403)", async ({ page }) => {
  // A página é do admin; só o que o navegador lê em /me muda, e é dele que o menu tira o acesso.
  await page.route("**/api/auth/me", async (rota) => {
    const resposta = await rota.fetch();
    const eu = (await resposta.json()) as Record<string, unknown>;
    await rota.fulfill({ response: resposta, json: { ...eu, acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente", telas: ["financeiro.centro-de-custo"] }] } } });
  });
  for (const aba of ["entradas", "saidas"]) {
    const janela = await abrirAba(page, aba);
    // As linhas estão lá (o teste não pode passar numa aba vazia).
    await expectar(janela.getByText(/^[1-9]\d* (entradas?|saídas?)$/)).toBeVisible();
    await expectar(janela.getByRole("button", { name: /^Ver detalhes/ })).toHaveCount(0);
    for (const botao of await janela.getByRole("button", { name: /^Ações de/ }).all()) {
      await botao.click();
      await expect(page.getByRole("menuitem", { name: /Ver detalhes|Baixar comprovante|Ver nota fiscal/ })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
