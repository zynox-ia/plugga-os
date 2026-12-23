import { expect, test } from "@playwright/test";

import { bloquearTerceiros } from "./support/sem-terceiros";

// Só leitura: o cabeçalho do topo, que é o mesmo em todas as telas.
test.beforeEach(async ({ page }) => bloquearTerceiros(page));

test("em 1024 e 1280 a busca do topo encolhe: os botões ficam na tela e a trilha inteira", async ({ page }) => {
  for (const rota of ["/", "/financeiro/tarefas", "/financeiro/lancamentos", "/comercial/pipelines"]) {
    await page.goto(rota);
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.locator(".topbar-context").evaluate((trilha) => ({
        fora: [...trilha.parentElement!.querySelectorAll("a, button")].some((b) => b.getBoundingClientRect().right > window.innerWidth),
        cortada: [...trilha.querySelectorAll("span")].some((s) => s.scrollWidth > s.clientWidth + 1),
      })), { message: `${rota} em ${width}` }).toEqual({ fora: false, cortada: false });
    }
  }
});

test("a trilha do Dashboard começa em Visão geral, como no Figma", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".topbar-context")).toHaveText("Visão geral/Dashboard");
});
