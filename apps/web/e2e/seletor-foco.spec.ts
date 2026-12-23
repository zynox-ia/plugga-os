import { expect as expectPadrao, test, type Locator, type Page } from "@playwright/test";

import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * O foco do seletor padrão (CampoDeSelecao, usado no CRM e no Financeiro) dentro de um <dialog>: depois de escolher por mouse
 * ou teclado, e de fechar com Esc, o foco volta ao campo. A exceção — a pessoa que já passou para outro campo não o perde — está
 * nos testes do Novo lançamento (financeiro.spec).
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.252" }, contextOptions: { reducedMotion: "reduce" } });

const expect = expectPadrao.configure({ timeout: 15_000 });

async function abrirNovoCliente(page: Page): Promise<Locator> {
  await page.goto("/clientes");
  await page.getByRole("button", { name: "Novo cliente" }).first().click();
  const janela = page.getByRole("dialog").first();
  await expect(janela).toBeVisible();
  return janela;
}

async function abrirNovoLancamento(page: Page): Promise<Locator> {
  await page.goto("/financeiro/lancamentos");
  await page.getByRole("button", { name: "Novo lançamento" }).first().click();
  const janela = page.getByRole("dialog", { name: "Novo lançamento" });
  await expect(janela).toBeVisible();
  return janela;
}

for (const [nome, abrir] of [["no Novo cliente (CRM)", abrirNovoCliente], ["no Novo lançamento", abrirNovoLancamento]] as const) {
  test(`o foco volta ao campo depois de escolher e de fechar com Esc, ${nome}`, async ({ page }) => {
    await bloquearTerceiros(page);
    const janela = await abrir(page);
    const campo = janela.getByRole("combobox").first();
    await expect(campo).toBeVisible();

    // Mouse.
    await campo.click();
    await page.getByRole("listbox").last().getByRole("option").last().click();
    await expect(campo).toBeFocused();

    // Teclado: Enter abre, a seta anda e Enter escolhe.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(campo).toBeFocused();

    // Esc fecha a lista, não a janela, e o foco fica no campo.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(janela).toBeVisible();
    await expect(campo).toBeFocused();
  });
}
