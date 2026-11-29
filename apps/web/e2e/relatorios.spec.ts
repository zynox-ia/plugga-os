import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Relatórios do Financeiro (PLU-360, R6), de ponta a ponta: a tela lê a API real, sem dado de exemplo. O spec cria, por API, uma conta a pagar
 * de material, paga hoje (R$ 123,45, com a marca da execução na descrição), e depois, pela tela: cria um relatório a partir de um modelo, abre
 * a ficha (o resultado vem da API), troca de aba, expande a categoria (os lançamentos vêm da API), edita, salva como modelo da equipe e
 * exporta em CSV. O Excel não é oferecido.
 *
 * Dados sintéticos: a conta e os relatórios levam a marca da execução no nome ou na descrição, e a limpeza (e2e/support/limpeza-e2e.sql)
 * apaga o que tem a marca.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.242" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expectar = expect.configure({ timeout: 20_000 });
const sufixo = Date.now().toString(36).toUpperCase();
const marca = () => marcaDaExecucao();
const nomeDoRelatorio = () => `Fechamento ${marca()} R6 ${sufixo} (sintético)`;
const nomeEditado = () => `Fechamento editado ${marca()} R6 ${sufixo} (sintético)`;
const nomeDoModelo = () => `Modelo ${marca()} R6 ${sufixo} (sintético)`;
const descricao = () => `Material do relatório ${marca()} R6 ${sufixo} (sintético)`;
const literal = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hoje = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);

const PDF = { name: "comprovante-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };
const dados = { categoria: "", codigo: "" };

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const material = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "despesa" && c.natureza === "material" && c.ativa);
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa);
  const fornecedor = opcoes.fornecedores[0];
  expect(material && conta && fornecedor, "categoria de material, conta corrente e fornecedor da Plugga no seed").toBeTruthy();
  dados.categoria = material!.nome;

  const criada = await request.post("/api/financeiro/lancamentos", { headers: H, data: {
    empresa: "plugga", fornecedorId: fornecedor!.id, categoriaId: material!.id, contaCorrenteId: conta!.id, descricao: descricao(), valor: "123.45", vencimento: hoje, forma: "pix",
  } });
  expect([200, 201], await criada.text()).toContain(criada.status());
  const conta_ = (await criada.json()) as Lancamento;
  dados.codigo = conta_.codigo;
  const acao = async (corpo: object) => expect((await request.post(`/api/financeiro/lancamentos/${conta_.id}/acoes`, { headers: H, data: corpo })).ok()).toBe(true);
  await acao({ acao: "aprovar" });
  expect((await request.post(`/api/financeiro/lancamentos/${conta_.id}/anexos`, { headers: H, multipart: { tipo: "comprovante", arquivo: PDF } })).ok()).toBe(true);
  await acao({ acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta!.id, pagoEm: hoje });
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

async function abrir(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto("/financeiro/relatorios");
  await expectar(page.getByRole("heading", { name: "Relatórios", level: 1 })).toBeVisible();
}

test("cria um relatório a partir de um modelo, abre a ficha, troca de aba e expande a categoria", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: "Novo relatório" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo relatório" });
  await expectar(dialogo).toBeVisible();

  await dialogo.getByRole("combobox", { name: /Começar de um modelo/ }).click();
  await page.getByRole("option", { name: "Entradas e saídas por categoria" }).click();
  await expectar(dialogo.getByRole("textbox", { name: /Nome do relatório/ })).toHaveValue("Entradas e saídas por categoria");
  await dialogo.getByRole("textbox", { name: /Nome do relatório/ }).fill(nomeDoRelatorio());

  // Várias opções: Empresa e Categoria; o resumo do gatilho acompanha as marcas.
  await dialogo.getByRole("combobox", { name: /^Empresa/ }).click();
  await page.getByRole("option", { name: "Plugga", exact: true }).click();
  await page.keyboard.press("Escape");
  await expectar(dialogo.getByRole("combobox", { name: /^Empresa/ })).toContainText("Plugga");
  await dialogo.getByRole("combobox", { name: /^Categoria/ }).click();
  await page.getByRole("option", { name: dados.categoria, exact: true }).first().click();
  await page.keyboard.press("Escape");
  await expectar(dialogo.getByRole("combobox", { name: /^Categoria/ })).toContainText(dados.categoria);

  await dialogo.getByRole("button", { name: "Gerar relatório" }).click();

  // A ficha abre com o resultado da API.
  const ficha = page.getByRole("dialog", { name: nomeDoRelatorio() });
  await expectar(ficha).toBeVisible();
  await expectar(ficha.getByRole("tab", { name: /^Visão geral/ })).toHaveAttribute("aria-selected", "true");
  await expectar(ficha.getByRole("group", { name: "Resumo do período" })).toContainText("Saídas");
  await expectar(ficha).toContainText("Por Administração Local");

  // Saídas: a categoria expande e os lançamentos vêm da API, com o sinal e a situação.
  await ficha.getByRole("tab", { name: /^Saídas/ }).click();
  await ficha.getByRole("button", { name: new RegExp(`^${literal(dados.categoria)}`) }).click();
  const lista = ficha.getByRole("list", { name: `Lançamentos de ${dados.categoria}` });
  await expectar(lista).toContainText(descricao());
  await expectar(lista).toContainText(dados.codigo);
  await expectar(lista).toContainText(/− R\$\s123,45/);
  await expectar(lista).toContainText("Pago em");

  // Por categoria: a árvore do plano com a categoria que tem movimento.
  await ficha.getByRole("tab", { name: /^Por categoria/ }).click();
  await expectar(ficha.getByRole("region", { name: "Plano de contas: saídas" })).toContainText(dados.categoria);

  await ficha.getByRole("button", { name: "Fechar" }).click();
  await expectar(page.getByRole("article", { name: nomeDoRelatorio() })).toBeVisible();
});

test("edita o relatório e salva também como modelo da equipe", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: `Editar ${nomeDoRelatorio()}` }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar relatório" });
  await expectar(dialogo).toBeVisible();
  await expectar(dialogo.getByRole("textbox", { name: /Nome do relatório/ })).toHaveValue(nomeDoRelatorio());
  // Os filtros guardados voltam ao modal.
  await expectar(dialogo.getByRole("combobox", { name: /^Empresa/ })).toContainText("Plugga");
  await dialogo.getByRole("textbox", { name: /Nome do relatório/ }).fill(nomeEditado());
  await dialogo.getByRole("checkbox", { name: "Salvar também como modelo" }).check();
  await dialogo.getByRole("textbox", { name: /Nome do modelo/ }).fill(nomeDoModelo());
  await dialogo.getByRole("button", { name: "Gerar relatório" }).click();

  await expectar(page.getByRole("dialog", { name: nomeEditado() })).toBeVisible();
  await page.getByRole("dialog", { name: nomeEditado() }).getByRole("button", { name: "Fechar" }).click();
  await expectar(page.getByRole("article", { name: nomeEditado() })).toBeVisible();
  await expectar(page.getByRole("article", { name: nomeDoRelatorio() })).toHaveCount(0);

  // O modelo da equipe aparece no seletor, no grupo "Modelos da equipe" (e o modelo não vira card).
  await expectar(page.getByRole("article", { name: nomeDoModelo() })).toHaveCount(0);
  await page.getByRole("button", { name: "Novo relatório" }).click();
  const novo = page.getByRole("dialog", { name: "Novo relatório" });
  await novo.getByRole("combobox", { name: /Começar de um modelo/ }).click();
  await expectar(page.getByRole("group", { name: "Modelos da equipe" })).toContainText(nomeDoModelo());
  await expectar(page.getByText("Meus modelos")).toHaveCount(0);
  await page.getByRole("option", { name: nomeDoModelo() }).click();
  await expectar(novo.getByRole("textbox", { name: /Nome do relatório/ })).toHaveValue(nomeDoModelo());
});

test("exporta em CSV com o lançamento; só PDF e CSV são oferecidos", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: nomeEditado(), exact: true }).first().click();
  const ficha = page.getByRole("dialog", { name: nomeEditado() });
  await expectar(ficha.getByRole("tab", { name: /^Visão geral/ })).toBeVisible();
  await ficha.getByRole("button", { name: "Exportar" }).click();
  const exportar = page.getByRole("dialog", { name: "Exportar relatório" });
  await expectar(exportar.getByRole("button", { name: "PDF" })).toBeVisible();
  await expectar(exportar.getByRole("button", { name: "Excel" })).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent("download"), exportar.getByRole("button", { name: "CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const caminho = await download.path();
  const texto = (await import("node:fs")).readFileSync(caminho, "utf8");
  expect(texto).toContain(descricao());
  expect(texto).toContain("123,45");
  expect(texto.charCodeAt(0)).toBe(0xfeff);
});

test("ao editar um relatório com um projeto fora do lote, o Gerar espera a leitura dos ids, mostra o erro com Tentar de novo e só então libera", async ({ page, request, baseURL }) => {
  // O projeto salvo não está no lote das opções (id sintético): o modal precisa ler o nome e a empresa dele em /opcoes?ids=.
  const idFora = "0b8d6f3e-5a1c-4e27-9d44-7c2f1a9b6e30";
  const nome = `Ids fora do lote ${marca()} R6 ${sufixo} (sintético)`;
  const criado = await request.post("/api/financeiro/relatorios/salvos", { headers: { origin: new URL(baseURL!).origin }, data: {
    especie: "relatorio", nome, modelo: "categorias", filtros: { empresa: ["plugga"], projeto: [idFora] }, periodo: { atalho: "mes" },
  } });
  expect([200, 201], await criado.text()).toContain(criado.status());

  // A primeira resposta de /opcoes?ids= fica retida, depois vira 503; a segunda (Tentar de novo) segue ao servidor.
  let chamadas = 0;
  const liberar: { depois?: () => Promise<void> } = {};
  await page.route((url) => url.pathname === "/api/financeiro/relatorios/opcoes" && url.searchParams.has("ids"), async (rota) => {
    chamadas += 1;
    if (chamadas > 1) { await rota.continue(); return; }
    await new Promise<void>((retomar) => { liberar.depois = async () => retomar(); });
    await rota.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "indisponível" }) });
  });
  await abrir(page);
  await page.getByRole("button", { name: `Editar ${nome}` }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar relatório" });
  const gerar = dialogo.getByRole("button", { name: "Gerar relatório" });
  // Resposta atrasada: o botão fica bloqueado, e o Enter no formulário não envia.
  await expectar(dialogo.getByRole("textbox", { name: /Nome do relatório/ })).toHaveValue(nome);
  await expectar(gerar).toBeDisabled();
  await dialogo.getByRole("textbox", { name: /Nome do relatório/ }).press("Enter");
  await expectar(dialogo).toBeVisible();
  // 503: o aviso aparece, com Tentar de novo, e o botão segue bloqueado.
  await expect.poll(() => liberar.depois !== undefined).toBe(true);
  await liberar.depois!();
  await expectar(dialogo.getByText("Não deu para carregar")).toBeVisible();
  await expectar(gerar).toBeDisabled();
  // Tentar de novo: a leitura volta, o aviso some e o botão libera.
  await dialogo.getByRole("button", { name: "Tentar de novo" }).click();
  await expectar(dialogo.getByText("Não deu para carregar")).toHaveCount(0);
  await expectar(gerar).toBeEnabled();
  expect(chamadas).toBe(2);
});

test("sem rolagem horizontal no celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bloquearTerceiros(page);
  await page.goto("/financeiro/relatorios");
  await expectar(page.getByRole("article", { name: nomeEditado() })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
