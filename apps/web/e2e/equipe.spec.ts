import { expect, test } from "@playwright/test";
import type { SessionUser } from "@plugga/shared";

import { abrirEquipeSimulada, pessoa } from "./support/equipe-simulada";

/**
 * Configurações → Equipe (Figma 04A e 04B). A escada de quem dá cada papel e o que cada permissão
 * libera são provados na API (equipe.e2e, acesso.guard.spec e rota-fechada.e2e).
 */

// Cada spec tem o seu IP sintético: os logins da suíte saem todos desta mesma
// máquina e sem isso dividiriam o balde de 10 req/60s do /auth/login.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.205" } });

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@plugga.local";

test("a lista real cabe na tela, começa no topo e o admin não age sobre si mesmo", async ({ page }) => {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/configuracoes?aba=equipe");
    await expect(page.getByRole("heading", { name: "Configurações", level: 1, exact: true })).toBeInViewport();
    await expect(page.getByRole("table", { name: "Pessoas da equipe" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const linha = page.getByRole("row").filter({ hasText: adminEmail });
  await expect(linha).toContainText("Administrador");
  await expect(linha).toContainText("Todas as áreas");
  await linha.getByRole("button", { name: /^Ver detalhes de/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Inativar membro" })).toHaveCount(0);
});

test("convidar pede nome, e-mail e ao menos uma área; administrador recebe todas", async ({ page }) => {
  await page.goto("/configuracoes?aba=equipe");
  await page.getByRole("button", { name: "Convidar pessoa", exact: true }).click();
  const convite = page.getByRole("dialog", { name: "Convidar pessoa", exact: true });
  await convite.getByRole("button", { name: "Enviar convite" }).click();
  for (const texto of ["Diga o nome da pessoa.", "Confira o e-mail.", "Escolha ao menos uma área."]) await expect(convite.getByText(texto)).toBeVisible();
  await convite.getByRole("checkbox", { name: "CRM", exact: true }).check();
  await expect(convite.getByText("1 de 6 selecionada")).toBeVisible();
  await convite.getByLabel("Papel", { exact: true }).click();
  // O admin não concede o papel de desenvolvedor.
  await expect(page.getByRole("option")).toHaveText(["Administrador", "Gestor", "Colaborador", "Leitura"]);
  await page.getByRole("option", { name: "Administrador" }).click();
  await expect(convite.getByRole("checkbox", { name: "Energia", exact: true })).toBeChecked();
  await expect(convite.getByRole("checkbox", { name: "Energia", exact: true })).toBeDisabled();
});

test("ajustar áreas e recursos passa pela revisão e envia só o acesso novo", async ({ page }) => {
  let enviado: { name: string; acesso: { departamentos: { departamento: string; nivel: string; permissoes?: Record<string, string[]> }[] } } | null = null;
  await page.route(`**/api/equipe/${pessoa().id}`, async (route) => { enviado = route.request().postDataJSON(); await route.fulfill({ json: {} }); });
  await abrirEquipeSimulada(page, () => [pessoa()]);
  await page.getByRole("button", { name: "Ver detalhes de Bruno Costa" }).click();
  await page.getByRole("button", { name: "Ajustar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Revisar alterações" })).toHaveCount(0);
  await page.getByRole("radiogroup", { name: "Nível em Energia" }).getByRole("radio", { name: "Ver", exact: true }).check();
  await expect(page.getByText("Energia passa de Sem acesso para Ver.")).toBeVisible();
  await page.getByRole("button", { name: "Personalizar CRM" }).click();
  await page.getByRole("checkbox", { name: "Excluir em Contratos" }).uncheck();
  await page.getByRole("button", { name: "Revisar alterações" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "CRM · Contratos" })).toContainText("Permissão de excluir");
  expect(enviado).toBeNull();
  await page.getByRole("button", { name: "Confirmar alterações" }).click();
  await expect(page.getByText("Acesso atualizado", { exact: true })).toBeVisible();
  expect(enviado!.acesso.departamentos.map((d) => [d.departamento, d.nivel])).toEqual([["crm", "gerente"], ["energia-opm", "leitura"]]);
  expect(enviado!.acesso.departamentos[0]!.permissoes!["crm.contratos"]).not.toContain("excluir");
});

test("inativar confirma antes; reativar mantém o acesso anterior", async ({ page }) => {
  let membro = pessoa();
  await page.route("**/api/equipe/*/desativar", async (route) => {
    membro = pessoa({ status: "disabled", podeDesativar: false, podeReativar: true, inativo: { desde: "2026-01-03T12:00:00.000Z", por: "Ana Lima" } });
    await route.fulfill({ json: {} });
  });
  await page.route("**/api/equipe/*/reativar", async (route) => { expect(route.request().postDataJSON()).toEqual({}); membro = pessoa(); await route.fulfill({ json: {} }); });
  await abrirEquipeSimulada(page, () => [membro]);
  const abrir = page.getByRole("button", { name: "Ver detalhes de Bruno Costa" });
  await abrir.click();
  await page.getByRole("button", { name: "Inativar membro", exact: true }).click();
  await expect(page.getByText("Inativar Bruno Costa?")).toBeVisible();
  await page.getByRole("button", { name: "Inativar membro", exact: true }).click();
  await expect(page.getByText("Pessoa inativada", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Inativos" }).check();
  await abrir.click();
  await expect(page.getByRole("checkbox", { name: "Manter o acesso anterior: Gestor em CRM" })).toBeChecked();
  await page.getByRole("button", { name: "Reativar membro", exact: true }).click();
  await expect(page.getByText("Pessoa reativada", { exact: true })).toBeVisible();
});

test("remover usa o pop-up do sistema, mostra a recusa e só some da lista quando a API confirma", async ({ page }) => {
  let removida = false;
  let tentativas = 0;
  await page.route("**/api/equipe/*/remover", async (route) => {
    tentativas += 1;
    removida = tentativas > 1;
    await route.fulfill({ status: removida ? 200 : 403, json: {} });
  });
  await abrirEquipeSimulada(page, () => (removida ? [] : [pessoa()]));
  const pedir = async () => {
    await page.getByRole("button", { name: "Mais ações de Bruno Costa" }).click();
    await page.getByRole("menuitem", { name: "Remover da equipe" }).click();
  };
  await pedir();
  const popup = page.getByRole("dialog", { name: "Remover Bruno Costa?", exact: true });
  await expect(popup.getByText("bruno@plugga.test")).toBeVisible();
  const [caixa, voltar, remover] = await Promise.all([popup, popup.getByRole("button", { name: "Voltar" }), popup.getByRole("button", { name: "Remover" })].map(async (alvo) => (await alvo.boundingBox())!));
  // Margens iguais dos dois lados: os botões não passam da borda.
  expect(Math.round(voltar!.x - caixa!.x)).toBe(Math.round(caixa!.x + caixa!.width - remover!.x - remover!.width));
  await popup.getByRole("button", { name: "Voltar" }).click();
  await expect(popup).toHaveCount(0);
  expect(tentativas).toBe(0);
  await pedir();
  await popup.getByRole("button", { name: "Remover" }).click();
  await expect(popup.getByRole("alert")).toBeVisible();
  await popup.getByRole("button", { name: "Remover" }).click();
  await expect(page.getByText("Pessoa removida", { exact: true })).toBeVisible();
  await expect(page.getByText("bruno@plugga.test")).toHaveCount(0);
});

test("quem não gere ninguém vê o porquê, não a lista", async ({ page }) => {
  const me = await (await page.request.get("/api/auth/me")).json() as SessionUser;
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { ...me, acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] } } }));
  await page.goto("/configuracoes?aba=equipe");
  await expect(page.getByRole("table", { name: "Pessoas da equipe" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Equipe" })).toHaveCount(0);
  await expect(page.getByRole("tabpanel", { name: "Equipe" })).toBeVisible();
});
