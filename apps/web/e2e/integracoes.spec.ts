import { expect, test, type Page } from "@playwright/test";
import type { EstadoDoGoogleCalendar } from "@plugga/shared";

/** Modais de Integrações (Figma 05B). A conexão com o Google é simulada: a suíte não mexe na conta de ninguém. */

async function google(page: Page, inicial: Partial<EstadoDoGoogleCalendar> = {}) {
  const estado = { atual: { disponivel: true, conectado: false, email: null, conectadoEm: null, ...inicial } as EstadoDoGoogleCalendar, autorizacoes: 0, desconexoes: 0 };
  await page.route("**/api/google/calendar/conexao", async (rota) => {
    if (rota.request().method() === "DELETE") {
      estado.desconexoes += 1;
      estado.atual = { ...estado.atual, conectado: false, email: null, conectadoEm: null };
    }
    await rota.fulfill({ json: estado.atual });
  });
  await page.route("**/api/google/calendar/conexao/autorizacao", async (rota) => {
    estado.autorizacoes += 1;
    // Para não sair do sistema no teste: um endereço fora do Google é recusado pela tela.
    await rota.fulfill({ json: { url: "https://exemplo.invalid/consentimento" } });
  });
  return estado;
}
const cartao = (page: Page) => page.getByRole("article", { name: "Google Agenda" });

test("conectar o Google Agenda mostra o que a Plugga vai poder e só segue para o Google", async ({ page }) => {
  const estado = await google(page);
  await page.goto("/configuracoes?aba=integracoes");
  await cartao(page).getByRole("button", { name: "Conectar" }).click();
  const janela = page.getByRole("dialog", { name: "Conectar Google Agenda" });
  await expect(janela.getByRole("listitem")).toHaveCount(3);
  await expect(janela.getByText(/sincronização das visitas e prazos com a agenda ainda não está disponível/)).toBeVisible();
  await janela.getByRole("button", { name: "Continuar com Google" }).click();
  await expect(janela.getByRole("alert")).toHaveText("endereço de consentimento inesperado");
  expect(estado.autorizacoes).toBe(1);
  await expect(page).toHaveURL(/aba=integracoes/);
});

test("de volta do Google: avisa que conectou, Configurar abre os dados e Desconectar confirma antes", async ({ page }) => {
  const estado = await google(page, { conectado: true, email: "ana@example.com", conectadoEm: "2026-12-21T12:00:00.000Z" });
  await page.goto("/configuracoes?aba=integracoes&google=conectado");
  await expect(page.getByText("Google Agenda conectado", { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/google=/);
  await expect(cartao(page).getByText("ana@example.com")).toBeVisible();
  await cartao(page).getByRole("button", { name: "Configurar" }).click();
  const configurar = page.getByRole("dialog", { name: "Google Agenda" });
  await expect(configurar.getByText(/Conectada em/)).toBeVisible();
  await configurar.getByRole("button", { name: "Fechar", exact: true }).last().click();
  await expect(configurar).toHaveCount(0);

  await cartao(page).getByRole("button", { name: "Desconectar" }).click();
  const confirmar = page.getByRole("dialog", { name: "Desconectar Google Agenda?" });
  await confirmar.getByRole("button", { name: "Cancelar" }).click();
  expect(estado.desconexoes).toBe(0);
  await cartao(page).getByRole("button", { name: "Desconectar" }).click();
  await confirmar.getByRole("button", { name: "Desconectar" }).click();
  await expect(page.getByText("Google Agenda desconectado", { exact: true })).toBeVisible();
  expect(estado.desconexoes).toBe(1);
  await expect(cartao(page).getByRole("button", { name: "Conectar" })).toBeVisible();
});

test("o Google recusou: o modal reabre com o motivo", async ({ page }) => {
  await google(page);
  await page.goto("/configuracoes?aba=integracoes&google=negado");
  await expect(page.getByRole("dialog", { name: "Conectar Google Agenda" }).getByRole("alert")).toHaveText(/não foi autorizado/);
});

for (const [botao, dialogo, acao] of [
  ["Telegram", "Conectar Telegram", "Abrir Telegram"],
  ["Conectar Google Drive", "Conectar Google Drive", "Continuar com Google"],
  ["Conectar Meta Lead Ads", "Conectar Meta Lead Ads", "Continuar com Meta"],
] as const) {
  test(`${dialogo}: o modal do Figma avisa que ainda não está disponível`, async ({ page }) => {
    await google(page);
    await page.goto("/configuracoes?aba=integracoes");
    if (botao === "Telegram") await page.getByRole("article", { name: "Telegram" }).getByRole("button", { name: "Conectar" }).click();
    else await page.getByRole("button", { name: botao }).click();
    const janela = page.getByRole("dialog", { name: dialogo });
    await janela.getByRole("button", { name: acao }).click();
    await expect(janela.getByRole("alert")).toContainText("ainda não está disponível");
  });
}

test("WhatsApp: sem QR code de mentira, a caixa do código diz que ainda não está disponível e nada cabe fora da tela no celular", async ({ page }) => {
  await google(page);
  for (const largura of [1440, 390]) {
    await page.setViewportSize({ width: largura, height: 844 });
    await page.goto("/configuracoes?aba=integracoes");
    await page.getByRole("button", { name: "Conectar WhatsApp Business" }).click();
    const janela = page.getByRole("dialog", { name: "Conectar WhatsApp" });
    await expect(janela.getByRole("status")).toHaveText("Ainda não disponível");
    await expect(janela.getByRole("button", { name: "Cancelar" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const caixa = (await janela.boundingBox())!;
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
  }
});
