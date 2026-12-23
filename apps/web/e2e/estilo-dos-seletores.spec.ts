import { expect, test } from "@playwright/test";

import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Entrando direto pela URL (favorito, F5), o seletor tem de abrir com o estilo dele: o CSS não pode depender de uma tela
 * visitada antes. Só as rotas com seletor no alto abrem a lista; em todas, um elemento de prova confere a folha carregada.
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.213" }, contextOptions: { reducedMotion: "reduce" } });

const ROTAS: [rota: string, seletor: string | null][] = [
  ["/financeiro/visao-geral", null],
  ["/financeiro/lancamentos", "Empresa"],
  ["/financeiro/conciliacao", "Conta"],
  ["/financeiro/notas-fiscais", "Empresa"],
  ["/financeiro/centro-de-custo", "Empresa"],
  ["/financeiro/relatorios", "Empresa"],
  ["/financeiro/relatorios/modelos", null],
  ["/financeiro/tarefas", null],
];

for (const [rota, seletor] of ROTAS) {
  test(`o seletor abre com estilo entrando direto em ${rota}`, async ({ page }) => {
    await bloquearTerceiros(page);
    await page.goto(rota);
    await expect(page.getByRole("main").first()).toBeVisible();
    if (seletor) {
      await page.getByRole("combobox", { name: seletor, exact: true }).first().click();
      const lista = page.getByRole("listbox");
      await expect(lista).toBeVisible();
      await expect(lista).toHaveCSS("z-index", "100");
      await expect(lista).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    } else {
      await expect.poll(() => page.evaluate(() => {
        const prova = document.body.appendChild(Object.assign(document.createElement("div"), { className: "ui-select-content" }));
        const z = getComputedStyle(prova).zIndex;
        prova.remove();
        return z;
      })).toBe("100");
    }
  });
}
