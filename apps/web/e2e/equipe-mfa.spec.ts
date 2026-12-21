import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { MembroDaEquipe, SessionUser } from "@plugga/shared";

import { abrirEquipeSimulada, pessoa } from "./support/equipe-simulada";

/** Abre a ficha de Bruno como o papel pedido; o segundo fator é todo simulado. */
async function abrirFicha(page: Page, plataforma: "admin" | "desenvolvedor", membro: MembroDaEquipe = pessoa(), eu: string = randomUUID()) {
  const me = await (await page.request.get("/api/auth/me")).json() as SessionUser;
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { ...me, id: eu, acesso: { plataforma, departamentos: [] } } }));
  await abrirEquipeSimulada(page, () => [membro], plataforma);
  await page.getByRole("button", { name: `Ver detalhes de ${membro.name}`, exact: true }).click();
  const ficha = page.getByRole("dialog", { name: membro.name, exact: true });
  await expect(ficha).toBeVisible();
  return ficha;
}

test("remover as duas etapas de alguém exige motivo e o código do próprio desenvolvedor", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: true, recentlyVerified: false, recoveryCodesRemaining: 2 } }));
  const motivo = "Bruno pediu depois de perder o celular e os códigos.";
  let confirmacoes = 0;
  let remocoes = 0;
  await page.route("**/api/auth/mfa/confirm", async (route) => {
    confirmacoes += 1;
    expect(route.request().postDataJSON()).toEqual({ code: "123456" });
    await route.fulfill({ status: confirmacoes === 1 ? 401 : 200, json: { ok: confirmacoes > 1 } });
  });
  await page.route("**/api/auth/mfa/users/*/remove", async (route) => {
    remocoes += 1;
    expect(route.request().url()).toContain(`/users/${pessoa().id}/remove`);
    expect(route.request().postDataJSON()).toEqual({ reason: motivo });
    await route.fulfill({ json: { ok: true } });
  });
  const ficha = await abrirFicha(page, "desenvolvedor");
  const remover = ficha.getByRole("button", { name: "Remover duas etapas", exact: true });
  await remover.click();
  await expect(remover).toBeDisabled();
  await ficha.getByLabel("Quem pediu e por quê").fill(motivo);
  await expect(remover).toBeDisabled();
  await ficha.getByLabel("Seu código do aplicativo").fill("123456");
  await remover.click();
  await expect(ficha.getByRole("alert")).toContainText(/código/i);
  expect(remocoes).toBe(0);
  await ficha.getByLabel("Seu código do aplicativo").fill("123456");
  await remover.click();
  await expect(page.getByText("Duas etapas removidas", { exact: true })).toBeVisible();
  expect(remocoes).toBe(1);
});

test("desenvolvedor sem as próprias duas etapas é orientado a ativar, sem poder remover", async ({ page }) => {
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({ json: { enabled: false, recentlyVerified: false, recoveryCodesRemaining: 0 } }));
  const ficha = await abrirFicha(page, "desenvolvedor");
  await ficha.getByRole("button", { name: "Remover duas etapas", exact: true }).click();
  await expect(ficha.getByText(/a sua própria conta precisa ter as duas etapas ativas/)).toBeVisible();
  await expect(ficha.getByRole("button", { name: "Remover duas etapas", exact: true })).toHaveCount(0);
});

for (const caso of [
  { quem: "o administrador", plataforma: "admin", membro: pessoa() },
  { quem: "a própria conta", plataforma: "desenvolvedor", membro: pessoa(), eu: pessoa().id },
  { quem: "agente de IA", plataforma: "desenvolvedor", membro: pessoa({ name: "Agente", tipo: "agente_ia" }) },
  { quem: "quem não ativou", plataforma: "desenvolvedor", membro: pessoa({ duasEtapas: false }) },
] as const) {
  test(`remover duas etapas não aparece para ${caso.quem}`, async ({ page }) => {
    const ficha = await abrirFicha(page, caso.plataforma, caso.membro, "eu" in caso ? caso.eu : undefined);
    await expect(ficha.getByRole("button", { name: "Remover duas etapas" })).toHaveCount(0);
  });
}
