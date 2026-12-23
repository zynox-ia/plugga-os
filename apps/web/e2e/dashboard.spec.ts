import { expect, test } from "@playwright/test";

import type { OpcoesDoFinanceiro } from "@plugga/shared";

import { reais } from "../app/lib/dashboard";
import { marcaDaExecucao } from "./support/execucao";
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

test("o valor grande e o rótulo da projeção seguem o Figma", async ({ page, baseURL }) => {
  // Sem receita nenhuma (banco novo, como o da CI) a tela troca o gráfico por um aviso: a cobrança que vence hoje garante a projeção.
  const headers = { origin: new URL(baseURL!).origin };
  const nome = `${marcaDaExecucao()} Dashboard ${Date.now().toString(36)} (sintético)`;
  const hoje = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);
  const cliente = await page.request.post("/api/clientes", { headers, data: { personType: "pj", name: nome, email: `dashboard-${Date.now().toString(36)}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBeTruthy();
  const clientId = (await cliente.json()).client.id as string;
  const opcoes = (await (await page.request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.natureza === "receita" && c.ativa);
  expect(categoria, "categoria de receita da Plugga no seed").toBeTruthy();
  const cobranca = await page.request.post("/api/financeiro/cobrancas", { headers, data: {
    empresa: "plugga", clientId, competencia: hoje.slice(0, 7), categoriaId: categoria!.id, descricao: nome, valor: "12000.00", vencimento: hoje, ucIds: [],
  } });
  expect(cobranca.ok(), await cobranca.text()).toBeTruthy();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const bloco = page.getByRole("region", { name: "Resumo do mês" });
  await expect(bloco.getByText("Faturamento líquido").locator("+ p")).toHaveCSS("word-spacing", "0px");

  const grafico = bloco.getByRole("img", { name: /Faturamento por mês/ });
  const rotulo = bloco.getByText("Projeção", { exact: true }).locator("..");
  const mesAtual = bloco.getByText(/^(Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez)$/).locator("..");
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    // Depois da animação de entrada, o rótulo fica dentro do gráfico e à esquerda do ponto projetado (x=522 de 640).
    await expect.poll(async () => {
      const [g, r] = [(await grafico.boundingBox())!, (await rotulo.boundingBox())!];
      return { dentro: r.x >= g.x && r.x + r.width <= g.x + g.width, antesDoPonto: r.x + r.width <= g.x + (522 / 640) * g.width };
    }, { message: `rótulo da projeção em ${width}` }).toEqual({ dentro: true, antesDoPonto: true });
    // Os dois rótulos (projeção e mês) não se cobrem, mesmo com o gráfico estreito.
    await expect.poll(async () => {
      const [p, m] = [(await rotulo.boundingBox())!, (await mesAtual.boundingBox())!];
      return p.x < m.x + m.width && m.x < p.x + p.width && p.y < m.y + m.height && m.y < p.y + p.height;
    }, { message: `rótulos sem sobreposição em ${width}` }).toBe(false);
  }
});

test("no celular, a Operação traz o total da semana, os balões do dia e o eixo sem distorção", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const { hoje, operacao } = await (await page.request.get(`${API}/dashboard`)).json();
  const semana: { dia: string; concluidas: number; planejadas: number }[] = operacao.dados.semana;
  const soma = (campo: "concluidas" | "planejadas") => semana.reduce((t, d) => t + d[campo], 0);

  await page.getByRole("tab", { name: "Operação" }).click();
  const bloco = page.getByRole("region", { name: "Resumo do mês" });
  await expect(bloco.getByText(`Na semana: ${soma("concluidas")} de ${soma("planejadas")}`)).toBeVisible();

  const grafico = bloco.getByRole("img", { name: /Ordens concluídas e planejadas na semana/ });
  await expect.poll(() => grafico.evaluate((svg) => Math.abs((svg as SVGSVGElement).viewBox.baseVal.width - svg.clientWidth))).toBeLessThanOrEqual(1);
  // No domingo não há dia marcado na semana de segunda a sábado.
  if (semana.some((d) => d.dia === hoje)) {
    await expect(bloco.getByText(/^\d+ planejadas?$/)).toBeVisible();
    await expect(bloco.getByText(/^\d+ concluídas?$/)).toBeVisible();
  }
});

test("no celular, o cabeçalho do gráfico da semana não cai sobre o eixo e os balões ficam por cima do desenho", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Operação" }).click();
  const bloco = page.getByRole("region", { name: "Resumo do mês" });
  const grafico = bloco.getByRole("img", { name: /Ordens concluídas e planejadas na semana/ });
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => grafico.evaluate((svg) => {
      const painel = svg.parentElement!.parentElement!;
      const cabecalho = [...painel.querySelectorAll("span")].filter((s) => /^(Na semana:|Concluídas$|Planejadas$)/.test(s.textContent!.trim()) && s.getBoundingClientRect().width > 0);
      const cruzam = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const eixo = [svg, ...svg.querySelectorAll("text")];
      return {
        cabecalho: cabecalho.length >= 3,
        sobreOEixo: cabecalho.some((c) => eixo.some((e) => cruzam(c.getBoundingClientRect(), e.getBoundingClientRect()))),
      };
    }), { message: `cabeçalho do gráfico em ${width}` }).toEqual({ cabecalho: true, sobreOEixo: false });
    for (const balao of await bloco.getByText(/^\d+ (planejadas?|concluídas?)$/).all()) {
      await balao.scrollIntoViewIfNeeded();
      await expect.poll(() => balao.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e;
      }), { message: `balão por cima do desenho em ${width}` }).toBe(true);
    }
  }
});
