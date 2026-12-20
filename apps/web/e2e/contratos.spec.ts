import { expect, test, type APIRequestContext } from "@playwright/test";
import type { CreateClientResponse } from "@plugga/shared";

import { bloquearTerceiros } from "./support/sem-terceiros";

/** CRM / 09A–09I · Lista de contratos: busca, segmentos, filtros e encerramento (só do próximo passo da sequência). */
test.use({ extraHTTPHeaders: { "x-forwarded-for": process.env.E2E_IP || "203.0.113.211" } });

const sufixo = Date.now().toString(36).toUpperCase();
let contador = 0;
const novoNome = () => `Contrato E2E ${sufixo}-${++contador} (sintético)`;
const AGORA = "2026-12-30T12:00:00.000Z";

async function criarContrato(request: APIRequestContext, origin: string, ate: "rascunho" | "vencendo", nomeDoCliente: string) {
  const H = { origin };
  const eu = (await (await request.get("/api/auth/me")).json()) as { id: string };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente, email: `contrato-${sufixo.toLowerCase()}-${contador}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBeTruthy();
  const { client } = (await cliente.json()) as CreateClientResponse;
  const criado = await request.post("/api/commercial/contracts", { headers: H, data: { clientId: client.id, ownerId: eu.id, startsAt: "2026-01-10T12:00:00.000Z", endsAt: "2027-01-10T12:00:00.000Z", nextActionAt: AGORA, nextActionNote: "E2E renovação" } });
  expect(criado.ok(), await criado.text()).toBeTruthy();
  const { id } = (await criado.json()) as { id: string };
  if (ate === "vencendo") {
    for (const status of ["revisao_interna", "aguardando_assinatura", "ativo", "vencendo"]) {
      const passo = await request.post(`/api/commercial/contracts/${id}/status`, { headers: H, data: { status, ownerId: eu.id, nextActionAt: AGORA, signedAt: "2026-01-12T12:00:00.000Z" } });
      expect(passo.ok(), await passo.text()).toBeTruthy();
    }
  }
  return { id, clientId: client.id };
}

test.beforeEach(async ({ page }) => { await bloquearTerceiros(page); });

test("a lista mostra o contrato, busca por cliente e separa Vigentes de Pendentes", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await expect(page.getByRole("heading", { name: "Contratos", level: 1 })).toBeVisible();

  await page.getByLabel("Buscar contrato ou cliente").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByText("Vencendo")).toBeVisible();

  await page.getByRole("button", { name: "Pendentes" }).click();
  await expect(linha).toHaveCount(0);
  await expect(page.getByText("Nenhum contrato encontrado")).toBeVisible();
  await page.getByRole("button", { name: "Vigentes" }).click();
  await expect(linha).toHaveCount(1);
});

test("o modal de filtros aplica o estado e limpa", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "rascunho", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato ou cliente").fill(nomeDoCliente);
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);

  await page.getByRole("button", { name: /^Filtros/ }).click();
  const dialogo = page.getByRole("dialog", { name: "Filtros de contratos" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: /^Estado/ }).click();
  await dialogo.getByRole("option", { name: "Encerrado" }).click();
  await dialogo.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByRole("button", { name: "Filtros, 1 ativos" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(0);

  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByRole("dialog", { name: "Filtros de contratos" }).getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);
});

test("encerrar só vale no passo seguinte da sequência e o pop-up confirma", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato ou cliente").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);

  await linha.getByRole("button", { name: /^Encerrar contrato de/ }).click();
  const popup = page.getByRole("dialog", { name: "Encerrar contrato?" });
  await expect(popup.getByText(nomeDoCliente)).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(popup).toBeHidden();
  await expect(linha.getByText("Vencendo")).toBeVisible();

  await linha.getByRole("button", { name: /^Encerrar contrato de/ }).click();
  await page.getByRole("dialog", { name: "Encerrar contrato?" }).getByRole("button", { name: "Encerrar" }).click();
  await expect(linha.getByText("Encerrado")).toBeVisible({ timeout: 15_000 });
  await expect(linha.getByRole("button", { name: /^Encerrar contrato de/ })).toBeDisabled();
});

test("excluir só vale para rascunho: confirma e o contrato sai da lista", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "rascunho", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato ou cliente").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByRole("button", { name: /^Baixar contrato de/ })).toBeDisabled();

  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  const popup = page.getByRole("dialog", { name: "Excluir contrato?" });
  await expect(popup.getByText(nomeDoCliente)).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(popup).toBeHidden();
  await expect(linha).toHaveCount(1);

  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  await page.getByRole("dialog", { name: "Excluir contrato?" }).getByRole("button", { name: "Excluir" }).click();
  await expect(linha).toHaveCount(0, { timeout: 15_000 });
});

test("contrato vigente não pode ser excluído (só rascunho)", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato ou cliente").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha.getByRole("button", { name: /^Excluir contrato de/ })).toBeDisabled();
});
