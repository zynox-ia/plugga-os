import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { CreateClientResponse } from "@plugga/shared";

import { bloquearTerceiros } from "./support/sem-terceiros";

/** CRM / 09A–09I · Lista de contratos: busca, segmentos, filtros e encerramento (só do próximo passo da sequência). */
test.use({ extraHTTPHeaders: { "x-forwarded-for": process.env.E2E_IP || "203.0.113.211" } });

const sufixo = Date.now().toString(36).toUpperCase();
let contador = 0;
const novoNome = () => `Contrato E2E ${sufixo}-${++contador} (sintético)`;
const AGORA = "2026-12-30T12:00:00.000Z";

async function criarContrato(request: APIRequestContext, origin: string, ate: "rascunho" | "vencendo", nomeDoCliente: string, companyId?: "plugga" | "waze") {
  const H = { origin };
  const eu = (await (await request.get("/api/auth/me")).json()) as { id: string };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente, email: `contrato-${sufixo.toLowerCase()}-${contador}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBeTruthy();
  const { client } = (await cliente.json()) as CreateClientResponse;
  const criado = await request.post("/api/commercial/contracts", { headers: H, data: { clientId: client.id, ownerId: eu.id, companyId, startsAt: "2026-01-10T12:00:00.000Z", endsAt: "2027-01-10T12:00:00.000Z", nextActionAt: AGORA, nextActionNote: "E2E renovação" } });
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

/** O "…" pode ser clicado antes da hidratação (ou de um recarregamento do dev server): repete até o menu aparecer. */
async function abrirMenuDaLinha(page: Page, linha: Locator) {
  await expect(async () => {
    if (!(await page.getByRole("menu").isVisible())) await linha.getByRole("button", { name: /^Mais ações do contrato de/ }).click();
    await expect(page.getByRole("menu")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test.beforeEach(async ({ page }) => { await bloquearTerceiros(page); });

test("a lista mostra o contrato, busca por cliente e separa Vigentes de Pendentes", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await expect(page.getByRole("heading", { name: "Contratos", level: 1 })).toBeVisible();

  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByText("Vigente")).toBeVisible();

  await page.getByRole("button", { name: "Pendentes" }).click();
  await expect(linha).toHaveCount(0);
  await expect(page.getByText("Nenhum contrato encontrado")).toBeVisible();
  await page.getByRole("button", { name: "Vigentes" }).click();
  await expect(linha).toHaveCount(1);
});

test("o pill Empresa abre o modal de filtros, que aplica o estado e limpa", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "rascunho", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);

  await page.getByRole("button", { name: /^Filtros de contratos/ }).click();
  const dialogo = page.getByRole("dialog", { name: "Filtros de contratos" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: /^Estado/ }).click();
  await dialogo.getByRole("option", { name: "Encerrado" }).click();
  await dialogo.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(0);

  await page.getByRole("button", { name: /^Filtros de contratos/ }).click();
  await page.getByRole("dialog", { name: "Filtros de contratos" }).getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);
});

test("o filtro Empresa do modal separa Plugga e Waze Energia", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "rascunho", nomeDoCliente, "waze");
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);

  async function filtrarPorEmpresa(opcao: string) {
    await page.getByRole("button", { name: /^Filtros de contratos/ }).click();
    const dialogo = page.getByRole("dialog", { name: "Filtros de contratos" });
    await dialogo.getByRole("button", { name: /^Empresa/ }).click();
    await dialogo.getByRole("option", { name: opcao, exact: true }).click();
    await dialogo.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(dialogo).toBeHidden();
  }
  await filtrarPorEmpresa("Plugga");
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(0);
  await filtrarPorEmpresa("Waze Energia");
  await expect(page.getByRole("row").filter({ hasText: nomeDoCliente })).toHaveCount(1);
});

test("o modal Novo contrato envia título e valor; a lista mostra código e valor e busca pelo código", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  const titulo = `Usina E2E ${sufixo}-${contador}`;
  const cliente = await request.post("/api/clientes", { headers: { origin: baseURL! }, data: { personType: "pj", name: nomeDoCliente, email: `modal-${sufixo.toLowerCase()}-${contador}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBeTruthy();
  await page.goto("/comercial/contratos");

  const modal = page.getByRole("dialog", { name: "Novo contrato" });
  await expect(async () => {
    if (!(await modal.isVisible())) await page.getByRole("button", { name: "Novo contrato" }).click();
    await expect(modal).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await modal.getByPlaceholder("Buscar por nome, CNPJ/CPF ou contato").fill(nomeDoCliente);
  await modal.getByRole("option").getByRole("button", { name: new RegExp(sufixo) }).click();
  await modal.getByLabel("Título / Objeto do contrato *").fill(titulo);
  await modal.getByLabel("Valor total do contrato").fill("18640000");
  await modal.getByRole("combobox", { name: /Responsável da equipe/ }).click();
  await page.getByRole("option").first().click();
  await modal.locator('input[type="file"]').setInputFiles({ name: "minuta-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sintetico") });
  await modal.getByRole("button", { name: "Enviar para assinatura" }).click();
  // A API recusa ir de rascunho direto para assinatura: o modal avisa e não fecha como sucesso.
  await expect(modal.getByText("não foi enviado para assinatura")).toBeVisible({ timeout: 20_000 });
  await modal.getByRole("button", { name: "Enviar para assinatura" }).click();
  await expect(modal.getByText("não foi enviado para assinatura")).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();

  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByRole("link", { name: titulo })).toBeVisible();
  await expect(linha.getByText("Em revisão")).toBeVisible();
  await expect(linha.getByText("R$ 186.400", { exact: true }).filter({ visible: true })).toHaveCount(1);

  const codigo = (await linha.textContent())!.match(/CT-\d{4,}/)![0];
  await page.getByLabel("Buscar contrato, cliente ou código").fill(codigo);
  await expect(linha).toHaveCount(1);

  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  const popup = page.getByRole("dialog", { name: `Excluir ${codigo}?` });
  await expect(popup.getByText(`${codigo} · ${titulo}`)).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();

  await linha.getByRole("button", { name: /^Baixar contrato de/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "ainda não está disponível" })).toBeVisible();
});

test.describe("encerrar (menu \"…\" do mobile; o desktop do Figma só tem olho, download e lixeira)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("o pop-up do Figma confirma e o contrato passa a Encerrado", async ({ page, request, baseURL }) => {
    const nomeDoCliente = novoNome();
    await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
    await page.goto("/comercial/contratos");
    await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
    const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
    await expect(linha).toHaveCount(1);

    await abrirMenuDaLinha(page, linha);
    await page.getByRole("menuitem", { name: "Encerrar contrato" }).click();
    const popup = page.getByRole("dialog", { name: /^Encerrar / });
    await expect(popup.getByText(nomeDoCliente)).toBeVisible();
    await expect(popup.getByLabel("Motivo do encerramento")).toHaveCount(0);
    await popup.getByRole("button", { name: "Cancelar" }).click();
    await expect(popup).toBeHidden();
    await expect(linha.getByText("Vigente")).toBeVisible();

    await abrirMenuDaLinha(page, linha);
    await page.getByRole("menuitem", { name: "Encerrar contrato" }).click();
    await page.getByRole("dialog", { name: /^Encerrar / }).getByRole("button", { name: "Encerrar" }).click();
    await expect(linha.getByText("Encerrado")).toBeVisible({ timeout: 15_000 });
  });
});

test("excluir só vale para rascunho: confirma e o contrato sai da lista", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "rascunho", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await expect(linha).toHaveCount(1);

  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  const popup = page.getByRole("dialog", { name: /^Excluir / });
  await expect(popup.getByText(nomeDoCliente)).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(popup).toBeHidden();
  await expect(linha).toHaveCount(1);

  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  await page.getByRole("dialog", { name: /^Excluir / }).getByRole("button", { name: "Excluir" }).click();
  await expect(linha).toHaveCount(0, { timeout: 15_000 });
});

test("contrato vigente: o pop-up abre e mostra o erro da API (só rascunho se exclui)", async ({ page, request, baseURL }) => {
  const nomeDoCliente = novoNome();
  await criarContrato(request, baseURL!, "vencendo", nomeDoCliente);
  await page.goto("/comercial/contratos");
  await page.getByLabel("Buscar contrato, cliente ou código").fill(nomeDoCliente);
  const linha = page.getByRole("row").filter({ hasText: nomeDoCliente });
  await linha.getByRole("button", { name: /^Excluir contrato de/ }).click();
  const popup = page.getByRole("dialog", { name: /^Excluir / });
  await popup.getByRole("button", { name: "Excluir" }).click();
  await expect(popup.getByRole("alert")).toContainText("só contrato em rascunho");
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(linha).toHaveCount(1);
});
