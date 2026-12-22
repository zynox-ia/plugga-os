import { expect, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Visão geral do Financeiro (Figma 01A) e a janela Novo lançamento (01B a 01D): os cartões, o gráfico, o Pendente e o Pago
 * (despesa com comprovante, receita com banco). O que o spec cria leva a marca da execução.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.239" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ timeout: 120_000 });

const PDF_SINTETICO = Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n"));

function diaFuturo(dias: number): string {
  const d = new Date(Date.now() + dias * 86_400_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

async function escolher(page: Page, dialogo: ReturnType<Page["getByRole"]>, campo: RegExp, opcao?: string) {
  await dialogo.getByRole("combobox", { name: campo }).click();
  const opcoes = page.getByRole("listbox").last().getByRole("option");
  await (opcao ? opcoes.filter({ hasText: opcao }).first() : opcoes.first()).click();
}

async function abrirNovoLancamento(page: Page) {
  await page.goto("/financeiro/visao-geral");
  await page.getByRole("button", { name: "Novo lançamento" }).first().click();
  return page.getByRole("dialog", { name: "Novo lançamento" });
}

async function fornecedorSintetico(page: Page, baseURL: string, descricao: string): Promise<string> {
  const r = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${descricao}`, categoria: "servico" }, headers: { origin: new URL(baseURL).origin } });
  expect(r.status(), await r.text()).toBe(201);
  return ((await r.json()) as { nome: string }).nome;
}

async function preencherDespesa(page: Page, janela: ReturnType<Page["getByRole"]>, fornecedor: string, descricao: string) {
  await janela.getByLabel("Valor").fill("123456");
  await expect(janela.getByLabel("Valor")).toHaveValue("1.234,56");
  await janela.getByRole("textbox", { name: /Vencimento/ }).fill(diaFuturo(10));
  await escolher(page, janela, /^Empresa/, "Waze Energia");
  await escolher(page, janela, /^Fornecedor/, fornecedor);
  await janela.getByLabel("Descrição").fill(descricao);
  await escolher(page, janela, /^Categoria/);
  await escolher(page, janela, /^Banco/);
}

test("a Visão geral mostra o caixa, os cartões e as tarefas, e Tarefas abre pelo botão", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/visao-geral");
  await expect(page.getByRole("heading", { name: "Visão geral", level: 1 })).toBeVisible();
  for (const nome of ["Vencidos", "Para aprovar", "Saldo nas contas", "Vencimentos", "Tarefas de hoje"]) {
    await expect(page.getByRole("region", { name: nome })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Caixa dia a dia" })).toBeVisible();
  // O menu do Financeiro não tem mais "Tarefas": o caminho é o botão do cabeçalho.
  await expect(page.getByRole("navigation").getByRole("button", { name: "Tarefas" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Tarefas" }).first().click();
  await expect(page).toHaveURL(/\/financeiro\/tarefas/);
});

test("o Status da janela só tem Pendente e Pago: o atraso é automático", async ({ page }) => {
  await bloquearTerceiros(page);
  const janela = await abrirNovoLancamento(page);
  await janela.getByRole("combobox", { name: "Status" }).click();
  const opcoes = page.getByRole("listbox").last().getByRole("option");
  await expect(opcoes).toHaveText(["Pendente", "Pago"]);
});

test("despesa Pendente nasce aberta; Pago pede o comprovante e já nasce paga", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const fornecedor = await fornecedorSintetico(page, baseURL!, marca);

  // Pendente (o padrão).
  let janela = await abrirNovoLancamento(page);
  await preencherDespesa(page, janela, fornecedor, `Cabos ${marca} (sintético)`);
  await janela.getByRole("button", { name: "Criar despesa" }).click();
  await expect(page.getByRole("status").filter({ hasText: /CP-\d+ criado\./ })).toBeVisible({ timeout: 30_000 });

  // Pago sem o comprovante: a janela recusa e nada é criado.
  janela = await abrirNovoLancamento(page);
  await preencherDespesa(page, janela, fornecedor, `Frete ${marca} (sintético)`);
  await janela.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("listbox").last().getByRole("option", { name: "Pago" }).click();
  await janela.getByRole("button", { name: "Criar despesa" }).click();
  await expect(janela.getByText("anexe o comprovante: sem ele a despesa não nasce paga.")).toBeVisible();

  // Com o comprovante, nasce paga (o administrador é gerente).
  await janela.locator("input[type=file]").setInputFiles({ name: "comprovante.pdf", mimeType: "application/pdf", buffer: PDF_SINTETICO });
  await janela.getByRole("button", { name: "Criar despesa" }).click();
  await expect(page.getByRole("status").filter({ hasText: /CP-\d+ criado e pago\./ })).toBeVisible({ timeout: 30_000 });
});

test("receita Paga pede o banco e nasce recebida por inteiro", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  // Um cliente só desta execução: as competências dele estão sempre livres (as do cliente do seed se esgotam com as execuções).
  const nomeDoCliente = `Cliente E2E recebida ${marca} (sintético)`;
  const cliente = await page.request.post("/api/clientes", { headers: { origin: new URL(baseURL!).origin }, data: { personType: "pj", name: nomeDoCliente, email: `recebida-${Date.now().toString(36)}@teste.local` } });
  expect(cliente.status(), await cliente.text()).toBe(201);
  const janela = await abrirNovoLancamento(page);
  await janela.getByRole("radio", { name: /Receita/ }).click();
  await janela.getByLabel("Valor").fill("264000");
  await janela.getByRole("textbox", { name: /Vencimento/ }).fill(diaFuturo(15));
  await escolher(page, janela, /^Empresa/, "Waze Energia");
  // O seletor devolve o foco à Empresa depois de fechar; digitar antes disso perde o foco do Cliente e a lista não abre.
  await expect(janela.getByRole("combobox", { name: /^Empresa/ })).toBeFocused();
  const campoDoCliente = janela.getByLabel(/^Cliente/);
  await campoDoCliente.fill(nomeDoCliente.slice(0, 40));
  await campoDoCliente.click();
  await page.getByLabel("Clientes encontrados").getByRole("button").first().click();
  await escolher(page, janela, /^Categoria/);
  await janela.getByLabel("Descrição").fill(`Gestão ${marca} (sintético)`);
  await janela.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("listbox").last().getByRole("option", { name: "Pago" }).click();
  await janela.getByRole("button", { name: "Criar receita" }).click();
  await expect(janela.getByText("escolha o banco onde o dinheiro entrou.")).toBeVisible();
  await escolher(page, janela, /^Banco/);

  // A competência repetida do mesmo cliente é recusada: tenta as quatro que a janela oferece.
  for (let tentativa = 0; tentativa < 4; tentativa += 1) {
    await janela.getByRole("combobox", { name: /^Competência/ }).click();
    await page.getByRole("listbox").last().getByRole("option").nth(tentativa).click();
    await janela.getByRole("button", { name: "Criar receita" }).click();
    const criado = page.getByRole("status").filter({ hasText: /CR-\d+ criado e recebido\./ });
    const repetida = janela.getByText(/Já existe a cobrança CR-/);
    await expect(criado.or(repetida)).toBeVisible({ timeout: 30_000 });
    if (await criado.isVisible()) return;
  }
  throw new Error("as quatro competências do cliente do seed já têm cobrança");
});
