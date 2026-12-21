import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { ListaDaEquipe } from "@plugga/shared";

import { confirmarEmailDesligado } from "./support/email-desligado";

test("convite, edição, permissões e cancelamento gravam na API de verdade", async ({ page, request, baseURL }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  // Este teste cria apenas uma identidade sintética, com envio de e-mail desligado.
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const apiLocal = new URL(baseURL!);
  apiLocal.port = String(Number(apiLocal.port) + 1);
  const apiURL = process.env.E2E_API_URL ?? apiLocal.origin;
  expect(["localhost", "127.0.0.1"]).toContain(new URL(apiURL).hostname);
  await confirmarEmailDesligado(baseURL!, apiURL, "203.0.113.246");
  const email = `equipe-e2e-${randomUUID()}@teste.local`;
  const membro = async () => {
    const resposta = await request.get("/api/equipe");
    expect(resposta.ok()).toBe(true);
    return (await resposta.json() as ListaDaEquipe).membros.find((item) => item.email === email);
  };
  const menu = async (acao: string) => {
    await page.getByRole("button", { name: `Mais ações de ${email}` }).click();
    await page.getByRole("menuitem", { name: acao, exact: true }).click();
  };
  const area = async (id: string) => (await membro())?.acesso.departamentos.find((item) => item.departamento === id);
  try {
    await page.goto("/configuracoes?aba=equipe");
    await page.getByRole("button", { name: "Convidar pessoa", exact: true }).click();
    const convite = page.getByRole("dialog", { name: "Convidar pessoa", exact: true });
    await convite.getByLabel("Nome", { exact: true }).fill("Pessoa sintética E2E");
    await convite.getByLabel("E-mail", { exact: true }).fill(email);
    await convite.getByRole("checkbox", { name: "CRM", exact: true }).check();
    await convite.getByRole("button", { name: "Enviar convite" }).click();
    await expect(convite).toHaveCount(0);
    // Depois de convidar, a tela já está nos convites, com a validade do link.
    await expect(page.getByRole("radio", { name: "Convites" })).toBeChecked();
    await expect(page.getByRole("button", { name: `Editar convite de ${email}` })).toBeVisible();
    expect(await area("crm")).toMatchObject({ nivel: "membro" });

    await menu("Reenviar convite");
    await expect(page.getByText("Convite enviado", { exact: true })).toBeVisible();

    await menu("Editar papel e áreas");
    await page.getByLabel("Nome", { exact: true }).fill("Pessoa renomeada E2E");
    await page.getByRole("button", { name: "Ajustar", exact: true }).click();
    await page.getByRole("radiogroup", { name: "Nível em Energia" }).getByRole("radio", { name: "Ver", exact: true }).check();
    await page.getByRole("button", { name: "Personalizar CRM" }).click();
    await page.getByRole("checkbox", { name: "Ver em Clientes" }).uncheck();
    await page.getByRole("checkbox", { name: "Criar em Contratos" }).uncheck();
    await page.getByRole("button", { name: "Revisar alterações" }).click();
    await page.getByRole("button", { name: "Confirmar alterações" }).click();
    await expect(page.getByText("Acesso atualizado", { exact: true })).toBeVisible();
    expect((await membro())?.name).toBe("Pessoa renomeada E2E");
    expect(await area("energia-opm")).toMatchObject({ nivel: "leitura" });
    const crm = await area("crm");
    expect(crm?.telas).not.toContain("crm.clientes");
    expect(crm?.permissoes?.["crm.contratos"]).toEqual(["editar"]);

    await menu("Cancelar convite");
    const faixa = page.getByRole("alert").filter({ hasText: `Cancelar o convite de ${email}?` });
    await faixa.getByRole("button", { name: "Manter convite" }).click();
    expect(await membro()).toBeDefined();
    await menu("Cancelar convite");
    await faixa.getByRole("button", { name: "Cancelar convite" }).click();
    await expect(page.getByText("Convite cancelado", { exact: true })).toBeVisible();
    await expect.poll(membro).toBeUndefined();
  } finally {
    const criado = await membro();
    if (criado) await request.post(`/api/equipe/${criado.id}/remover`, { headers: { origin: baseURL! }, data: {} });
  }
});
