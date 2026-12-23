import { expect as expectPadrao, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Financeiro (PLU-336/337): o .zip dos comprovantes (por período e pelos itens escolhidos na lista) e a cobrança repetida, que a janela Novo
 * lançamento recusa com o código da existente. As janelas de cada lançamento (aprovar, pagar, recusar, anexos, corrigir valor, nota, boleto, envio
 * e recebimento) têm os specs `lancamentos-despesa` e `lancamentos-receita`; a lista e o lote, o `lancamentos-tela`.
 * O que o spec cria leva a marca da execução e sai no teardown (e2e/support/execucao-teardown.ts).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.236" } });

const expect = expectPadrao.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const origem = (baseURL: string) => ({ origin: new URL(baseURL).origin });
// O dia de Manaus, como a API confere: à noite, o dia UTC já é o seguinte.
const diaEm = (dias: number) => new Date(Date.now() + dias * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Manaus" });

/** PDF mínimo, com cabeçalho e fim: a API confere o tipo pelo conteúdo. */
const PDF_SINTETICO = Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n"));

type Opcoes = { contasCorrentes: { id: string; empresa: string; ativa: boolean }[] };

async function escolher(page: Page, dialogo: ReturnType<Page["getByRole"]>, campo: RegExp, opcao?: string) {
  await dialogo.getByRole("combobox", { name: campo }).click();
  const opcoes = page.getByRole("listbox").last().getByRole("option");
  await (opcao ? opcoes.filter({ hasText: opcao }).first() : opcoes.first()).click();
}

/** Uma despesa paga com comprovante, pela API. */
async function despesaPaga(page: Page, baseURL: string, descricao: string): Promise<string> {
  const headers = origem(baseURL);
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${descricao}`, categoria: "servico" }, headers });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { id: fornecedorId } = (await fornecedor.json()) as { id: string };
  const opcoes = (await (await page.request.get("/api/financeiro/opcoes")).json()) as Opcoes;
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "waze" && c.ativa)!;
  const criada = await page.request.post("/api/financeiro/lancamentos", { data: { empresa: "waze", fornecedorId, contaCorrenteId: conta.id, descricao, valor: "1234.56", vencimento: diaEm(10), forma: "pix" }, headers });
  expect(criada.status(), await criada.text()).toBe(201);
  const { id } = (await criada.json()) as { id: string };
  expect((await page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { data: { acao: "aprovar" }, headers })).ok()).toBe(true);
  expect((await page.request.post(`/api/financeiro/lancamentos/${id}/anexos`, { multipart: { tipo: "comprovante", arquivo: { name: "comprovante-sintetico.pdf", mimeType: "application/pdf", buffer: PDF_SINTETICO } }, headers })).ok()).toBe(true);
  const paga = await page.request.post(`/api/financeiro/lancamentos/${id}/acoes`, { data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta.id, pagoEm: diaEm(0) }, headers });
  expect(paga.status(), await paga.text()).toBe(200);
  return id;
}

test("o comprovante entra no .zip do mês e nos itens escolhidos na lista", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const descricao = `Guia ${marcaDaExecucao()} ${Date.now().toString(36)} (sintético)`;
  const id = await despesaPaga(page, baseURL!, descricao);

  // Pelos itens escolhidos: a API devolve o .zip com o comprovante.
  const porIds = await page.request.get(`/api/financeiro/comprovantes.zip?ids=${id}`);
  expect(porIds.status(), await porIds.text()).toBe(200);
  expect(porIds.headers()["content-type"]).toContain("zip");

  // Por período, pela janela do cabeçalho da lista.
  await page.goto("/financeiro/lancamentos");
  await page.getByRole("button", { name: "Baixar comprovantes do período (.zip)" }).first().click();
  const zip = page.getByRole("dialog", { name: "Baixar comprovantes" });
  await escolher(page, zip, /Empresa/, "Waze Energia");
  const [download] = await Promise.all([page.waitForEvent("download"), zip.getByRole("button", { name: "Baixar .zip" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
});

test("cobrança repetida: uma por cliente e competência, e a repetida oferece abrir a existente", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const sufixo = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const descricao = `Cobrança ${sufixo} (sintético)`;
  // Um cliente só desta execução: as competências dele estão sempre livres, e cliente não se apaga.
  const nomeDoCliente = `Cliente E2E cobrança ${sufixo} (sintético)`;
  const cliente = await page.request.post("/api/clientes", { headers: origem(baseURL!), data: { personType: "pj", name: nomeDoCliente, email: `cobranca-${Date.now().toString(36)}@teste.local` } });
  expect(cliente.status(), await cliente.text()).toBe(201);
  await page.goto("/financeiro/lancamentos");

  async function preencher(competencia: number) {
    await page.getByRole("button", { name: "Novo lançamento" }).first().click();
    const nova = page.getByRole("dialog", { name: "Novo lançamento" });
    await nova.getByRole("radio", { name: /Receita/ }).click();
    await nova.getByLabel("Valor").fill("264000");
    await nova.getByRole("textbox", { name: /Vencimento/ }).fill(new Date(Date.now() + 15 * 86_400_000).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" }));
    await escolher(page, nova, /^Empresa/, "Waze Energia");
    await nova.getByLabel(/^Cliente/).fill(nomeDoCliente.slice(0, 40));
    await page.getByLabel("Clientes encontrados").getByRole("option").first().click();
    await escolher(page, nova, /^Categoria/);
    await nova.getByLabel("Descrição").fill(descricao);
    await nova.getByRole("combobox", { name: /^Competência/ }).click();
    await page.getByRole("listbox").last().getByRole("option").nth(competencia).click();
    await nova.getByRole("button", { name: "Criar receita" }).click();
    return nova;
  }

  // Cria na primeira das competências que o cliente ainda não tem.
  let usada = -1;
  for (let competencia = 0; competencia < 4 && usada < 0; competencia += 1) {
    const nova = await preencher(competencia);
    const criado = page.getByRole("status").filter({ hasText: /CR-\d+ criado\./ });
    await expect(criado.or(nova.getByText(/Já existe a cobrança CR-/))).toBeVisible({ timeout: 30_000 });
    if (await criado.isVisible()) usada = competencia;
    else await nova.getByRole("button", { name: "Fechar" }).click();
  }
  expect(usada, "uma das quatro competências do cliente novo está livre").toBeGreaterThanOrEqual(0);
  // Criada: a janela do lançamento abre nela, na etapa da nota.
  const janela = page.getByRole("dialog", { name: new RegExp(`^${nomeDoCliente.slice(0, 20)}`) });
  await expect(janela.getByRole("button", { name: "Registrar nota" })).toBeVisible({ timeout: 30_000 });
  await janela.getByRole("button", { name: "Fechar" }).click();

  // A repetida é recusada, com o código da existente para abrir.
  const repetida = await preencher(usada);
  await expect(repetida.getByText(/Já existe a cobrança CR-/)).toBeVisible();
  await repetida.getByRole("button", { name: /Abrir CR-/ }).click();
  await expect(page.getByRole("dialog", { name: new RegExp(`^${nomeDoCliente.slice(0, 20)}`) }).getByRole("button", { name: "Registrar nota" })).toBeVisible({ timeout: 30_000 });
});

test("a 390 px, Baixar comprovantes sai do cabeçalho da lista; no computador continua", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/financeiro/lancamentos");
  const baixar = page.getByRole("button", { name: "Baixar comprovantes do período (.zip)" });
  // Com a lista já na tela: no celular o Figma (02A) não traz o botão.
  await expect(page.getByRole("region", { name: "Lista de lançamentos" })).toBeVisible();
  await expect(baixar).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await baixar.click();
  await expect(page.getByRole("dialog", { name: "Baixar comprovantes" })).toBeVisible();
});

test("Novo lançamento: escolher a Empresa e digitar o Cliente logo em seguida funciona, e a lista se escolhe só pelo teclado; a busca que falha oferece tentar de novo", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const sufixo = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const nomeDoCliente = `Cliente E2E teclado ${sufixo} (sintético)`;
  const cliente = await page.request.post("/api/clientes", { headers: origem(baseURL!), data: { personType: "pj", name: nomeDoCliente, email: `teclado-${Date.now().toString(36)}@teste.local` } });
  expect(cliente.status(), await cliente.text()).toBe(201);
  await page.goto("/financeiro/lancamentos");
  await page.getByRole("button", { name: "Novo lançamento" }).first().click();
  const nova = page.getByRole("dialog", { name: "Novo lançamento" });
  await nova.getByRole("radio", { name: /Receita/ }).click();

  // A primeira busca falha de propósito: a lista diz, e Enter tenta de novo.
  let falhar = true;
  await page.route("**/api/financeiro/clientes?*", async (rota) => {
    if (!falhar) return rota.continue();
    await rota.fulfill({ status: 500, json: { message: "falha sintética" } });
  });

  await escolher(page, nova, /^Empresa/, "Waze Energia");
  // Sem esperar o foco voltar à Empresa: digitando na hora, o foco fica no Cliente.
  const campo = nova.getByRole("combobox", { name: /^Cliente/ });
  await campo.focus();
  await campo.pressSequentially(nomeDoCliente.slice(0, 40), { delay: 5 });
  await expect(campo).toBeFocused();
  const painel = page.getByLabel("Clientes encontrados");
  await expect(painel.getByRole("alert")).toContainText("Não foi possível buscar os clientes.");
  falhar = false;
  await page.keyboard.press("Enter");
  await expect(painel.getByRole("option").first()).toBeVisible();

  // Esc fecha a lista sem fechar a janela; digitar de novo a reabre; setas e Enter escolhem.
  await page.keyboard.press("Escape");
  await expect(painel).toHaveCount(0);
  await expect(nova).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(painel.getByRole("option").first()).toBeVisible();
  await expect(campo).toHaveAttribute("aria-activedescendant", /.+/);
  await page.keyboard.press("Enter");
  await expect(campo).toHaveValue(nomeDoCliente);
  await expect(painel).toHaveCount(0);
});
