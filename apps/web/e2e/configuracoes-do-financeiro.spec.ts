import { expect, test, type Locator, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Configurações do Financeiro (Figma 08A a 08J): conta, grupo, categoria, importação por planilha e a edição, pelo caminho
 * principal. O que o spec cria leva a marca da execução. `CAPTURAS_DIR` guarda as telas para conferir contra o Figma.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.241" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ timeout: 90_000 });
test.use({ actionTimeout: 15_000 });

const CAPTURAS = process.env.CAPTURAS_DIR;
const capturar = async (page: Page, nome: string) => {
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/${nome}-${page.viewportSize()!.width}.png` });
};

async function abrirConfiguracoes(page: Page) {
  await page.goto("/financeiro/visao-geral");
  await page.getByRole("button", { name: "Configurar o Financeiro" }).click();
  const janela = page.getByRole("dialog", { name: "Configurações do Financeiro" });
  await expect(janela).toBeVisible();
  return janela;
}

async function escolher(page: Page, janela: Locator, campo: string, opcao: string | RegExp) {
  await janela.getByRole("combobox", { name: campo }).click();
  await page.getByRole("option", { name: opcao }).click();
}

for (const tela of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`caminho principal em ${tela.width}×${tela.height}`, async ({ page }) => {
    await page.setViewportSize(tela);
    await bloquearTerceiros(page);
    const marca = `${marcaDaExecucao()} ${tela.width}`;
    const principal = await abrirConfiguracoes(page);

    // Conta: nova, com banco da lista, e edição.
    await principal.getByRole("button", { name: /Nova conta/ }).click();
    const nova = page.getByRole("dialog", { name: "Nova conta" });
    await nova.getByRole("radio", { name: /Plugga/ }).click();
    await nova.getByLabel("Nome da conta").fill(`Conta ${marca}`);
    await nova.getByRole("button", { name: "Banco" }).click();
    await capturar(page, "08D");
    await nova.getByRole("button", { name: "Itaú" }).click();
    await nova.getByLabel("Saldo inicial").fill("1234,50");
    await nova.getByLabel("Saldo inicial").blur();
    await capturar(page, "08C");
    await nova.getByRole("button", { name: "Cadastrar conta" }).click();
    await expect(nova).toBeHidden();
    await expect(principal.getByText(`Conta ${marca}`, { exact: true })).toBeVisible();
    await capturar(page, "08A");
    await principal.getByRole("button", { name: `Editar Conta ${marca}` }).click();
    const edicao = page.getByRole("dialog", { name: "Editar conta" });
    await expect(edicao.getByRole("switch", { name: "Conta ativa" })).toHaveAttribute("aria-checked", "true");
    await capturar(page, "08E");
    await edicao.getByRole("switch", { name: "Conta ativa" }).click();
    await edicao.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(edicao).toBeHidden();

    // Grupo novo, reordenado pelo teclado.
    await principal.getByRole("tab", { name: "Categorias" }).click();
    await principal.getByRole("button", { name: "Grupos" }).click();
    const grupos = page.getByRole("dialog", { name: "Grupos de categorias" });
    await grupos.getByRole("button", { name: "Novo grupo" }).click();
    const campo = grupos.locator("input:focus");
    await campo.fill(`Grupo ${marca}`);
    await grupos.getByRole("button", { name: `Mover Grupo ${marca}: use as setas` }).press("ArrowUp");
    await capturar(page, "08J");
    await grupos.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(grupos).toBeHidden();

    // Categoria no grupo: o código vem travado.
    await principal.getByRole("button", { name: "Nova categoria" }).click();
    const categoria = page.getByRole("dialog", { name: "Nova categoria" });
    await escolher(page, categoria, "Empresa", "Plugga");
    await escolher(page, categoria, "Grupo", new RegExp(`Grupo ${marca}`));
    await categoria.getByLabel("Nome da categoria").fill(`Categoria ${marca}`);
    const codigo = await categoria.getByLabel("Código").inputValue();
    expect(codigo).toMatch(/^\d\.\d{2}\.01$/);
    await capturar(page, "08F");
    await categoria.getByRole("button", { name: "Cadastrar categoria" }).click();
    await expect(categoria).toBeHidden();
    await principal.getByLabel("Buscar categoria por nome, código ou grupo").fill(marca);
    await expect(principal.getByText(`Categoria ${marca}`, { exact: true })).toBeVisible();
    await principal.getByLabel("Buscar categoria por nome, código ou grupo").fill("");
    await capturar(page, "08B");
    await principal.getByRole("button", { name: `Editar ${codigo} Categoria ${marca}` }).click();
    const editar = page.getByRole("dialog", { name: "Editar categoria" });
    await capturar(page, "08G");
    await editar.getByRole("button", { name: "Cancelar" }).click();

    // Importação: confere e só então grava.
    await principal.getByRole("button", { name: "Importar" }).click();
    const importar = page.getByRole("dialog", { name: "Importar categorias" });
    await importar.getByRole("radio", { name: /Plugga/ }).click();
    await capturar(page, "08H");
    const prefixo = codigo.slice(0, 4);
    const planilha = ["Código;Nome;Grupo;Tipo;Natureza", `${codigo};Repetida;Grupo ${marca};Despesa;`, `${prefixo}.02;Importada ${marca};Grupo ${marca};Despesa;Material`, `${prefixo};Incompleta ${marca};x;Despesa;`].join("\r\n");
    await importar.getByLabel("Planilha").setInputFiles({ name: "plano-de-contas.csv", mimeType: "text/csv", buffer: Buffer.from(planilha, "utf8") });
    await importar.getByRole("button", { name: "Continuar" }).click();
    await expect(importar.getByRole("button", { name: "Importar 1 categoria" })).toBeVisible();
    await capturar(page, "08I");
    await importar.getByRole("button", { name: "Importar 1 categoria" }).click();
    await expect(importar).toBeHidden();
    await expect(principal.getByText(`Importada ${marca}`, { exact: true })).toBeVisible();
  });
}

const diaEmManaus = (dias: number) => new Date(Date.now() - 4 * 3600e3 + dias * 86400e3).toISOString().slice(0, 10);

test("o pagamento de hoje sai do saldo da conta criada hoje, e editar o saldo mantém o dia gravado", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const headers = { origin: new URL(baseURL!).origin };
  const nome = `Conta do saldo ${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const contaNaApi = async () => {
    const r = await page.request.get("/api/financeiro/opcoes");
    const { contasCorrentes } = (await r.json()) as { contasCorrentes: { id: string; nome: string; saldoInicialEm: string | null; saldoCalculado: string | null }[] };
    return contasCorrentes.find((c) => c.nome === nome)!;
  };
  const principal = await abrirConfiguracoes(page);
  await principal.getByRole("button", { name: /Nova conta/ }).click();
  const nova = page.getByRole("dialog", { name: "Nova conta" });
  await nova.getByRole("radio", { name: /Plugga/ }).click();
  await nova.getByLabel("Nome da conta").fill(nome);
  await nova.getByLabel("Saldo inicial").fill("100.000,00");
  await nova.getByRole("button", { name: "Cadastrar conta" }).click();
  await expect(nova).toBeHidden();

  const conta = await contaNaApi();
  expect(conta.saldoInicialEm).toBe(diaEmManaus(-1));

  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${nome}`, categoria: "servico" }, headers });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const criada = await page.request.post("/api/financeiro/lancamentos", {
    data: { empresa: "plugga", fornecedorId: ((await fornecedor.json()) as { id: string }).id, contaCorrenteId: conta.id, descricao: `Saldo ${nome}`, valor: "1234.56", vencimento: diaEmManaus(0), forma: "pix" }, headers,
  });
  expect(criada.status(), await criada.text()).toBe(201);
  const acoes = `/api/financeiro/lancamentos/${((await criada.json()) as { id: string }).id}`;
  expect((await page.request.post(`${acoes}/acoes`, { data: { acao: "aprovar" }, headers })).status()).toBe(200);
  const pdf = Buffer.from("%PDF-1.4\n% comprovante sintetico\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
  expect((await page.request.post(`${acoes}/anexos`, { multipart: { tipo: "comprovante", arquivo: { name: "comprovante.pdf", mimeType: "application/pdf", buffer: pdf } }, headers })).status()).toBe(201);
  const paga = await page.request.post(`${acoes}/acoes`, { data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta.id, pagoEm: diaEmManaus(0) }, headers });
  expect(paga.status(), await paga.text()).toBe(200);
  expect((await contaNaApi()).saldoCalculado).toBe("98765.44");

  await page.reload();
  const outra = await abrirConfiguracoes(page);
  await outra.getByRole("button", { name: `Editar ${nome}` }).click();
  const edicao = page.getByRole("dialog", { name: "Editar conta" });
  await edicao.getByLabel("Saldo inicial").fill("200.000,00");
  await edicao.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(edicao).toBeHidden();
  const editada = await contaNaApi();
  expect([editada.saldoInicialEm, editada.saldoCalculado]).toEqual([diaEmManaus(-1), "198765.44"]);
});

test("os campos de dinheiro entram pelos centavos e aceitam o valor colado", async ({ page }) => {
  await bloquearTerceiros(page);
  const colar = (campo: Locator, texto: string) => campo.evaluate((el, t) => {
    const dados = new DataTransfer();
    dados.setData("text", t);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }));
  }, texto);
  const conferir = async (campo: Locator, mostra: (v: string) => string) => {
    await campo.pressSequentially("1234");
    await expect(campo).toHaveValue(mostra("12,34"));
    await colar(campo, "1.234,56");
    await expect(campo).toHaveValue(mostra("1.234,56"));
  };

  const principal = await abrirConfiguracoes(page);
  await principal.getByRole("button", { name: /Nova conta/ }).click();
  const saldo = page.getByRole("dialog", { name: "Nova conta" }).getByLabel("Saldo inicial");
  await conferir(saldo, (v) => v);
  await saldo.fill("");
  await saldo.pressSequentially("-20000");
  await expect(saldo).toHaveValue("-200,00");

  await page.goto("/financeiro/lancamentos");
  await page.getByRole("button", { name: "Novo lançamento" }).first().click();
  await conferir(page.getByRole("dialog", { name: "Novo lançamento" }).getByLabel("Valor", { exact: true }), (v) => v);
});
