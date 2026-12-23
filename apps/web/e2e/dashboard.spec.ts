import { expect, test } from "@playwright/test";

import { reais } from "../app/lib/dashboard";
import { bloquearTerceiros } from "./support/sem-terceiros";

// Só leitura: os números da tela são conferidos contra a API das telas de origem (o cookie vale em qualquer porta do mesmo host).
const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
test.beforeEach(async ({ page }) => bloquearTerceiros(page));

test("as três abas mostram os números das telas de origem", async ({ page }) => {
  await page.goto("/");
  const resumo = (await (await page.request.get(`${API}/financeiro/lancamentos/resumo`)).json()).resumo;
  const contas = page.getByRole("article", { name: "Contas do mês" });
  await expect(contas).toContainText(reais(resumo.saldoProjetado.valor));
  await expect(contas).toContainText(reais(resumo.aReceber.valor));
  await expect(contas).toContainText(`${resumo.aPagar.paraAprovar} para aprovar`);

  const engenharia = (await (await page.request.get(`${API}/engenharia/visao-geral`)).json()).metricas;
  const ordens = page.getByRole("article", { name: "Ordens de serviço" });
  await expect(ordens).toContainText(`${engenharia.emAberto}em aberto`);
  await expect(ordens).toContainText(`${engenharia.emCampoHoje} em campo`);

  const bloco = page.getByRole("region", { name: "Resumo do mês" });
  await expect(bloco).toContainText("Faturamento líquido");
  await expect(bloco).toContainText("Sem meta definida");
  await expect(bloco).toContainText("Faltam categorias classificadas");

  await page.getByRole("tab", { name: "Comercial" }).click();
  await expect(bloco).toContainText("Vendas fechadas no mês");
  await expect(bloco.getByRole("group", { name: "Funil comercial do mês" })).toContainText("Leads");

  await page.getByRole("tab", { name: "Operação" }).click();
  await expect(bloco).toContainText("Ordens concluídas no mês");
  await expect(bloco.getByRole("img", { name: /Ordens concluídas e planejadas na semana/ })).toBeVisible();

  const [arquivo] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar" }).click()]);
  expect(arquivo.suggestedFilename()).toMatch(/^dashboard-operacao-\d{4}-\d{2}-\d{2}\.csv$/);

  await expect(page.getByRole("link", { name: "Nova proposta" })).toHaveAttribute("href", "/comercial/pipelines");
  await expect(page.getByRole("link", { name: "Ver financeiro" })).toHaveAttribute("href", "/financeiro/visao-geral");
});

test("quem é só de Compras vê Compras e o aviso de sem acesso no resto", async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "203.0.113.241" } });
  const page = await contexto.newPage();
  await bloquearTerceiros(page);
  const senha = process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me";
  const login = await page.request.post("/api/auth/login", { headers: { origin: baseURL! }, data: { email: "compras.plugga@plugga.local", password: senha } });
  expect(login.ok(), "login de compras.plugga@plugga.local (precisa de SEED_SAMPLE_TEAM=true no seed)").toBeTruthy();
  await page.goto("/");

  await expect(page.getByRole("article", { name: "Contas do mês" })).toContainText("Sem acesso ao Financeiro");
  await expect(page.getByRole("article", { name: "Ordens de serviço" })).toContainText("Sem acesso à Engenharia");
  await expect(page.getByRole("article", { name: "Compras" })).toContainText(/pedidos?/);
  await expect(page.getByRole("region", { name: "Resumo do mês" })).toContainText("Sem acesso ao Financeiro");
  await expect(page.getByRole("link", { name: "Nova proposta" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ver financeiro" })).toHaveCount(0);
  await contexto.close();
});
