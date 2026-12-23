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
