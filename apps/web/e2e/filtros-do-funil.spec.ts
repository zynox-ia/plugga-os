import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Deal, Pipeline, PipelinePeopleResponse } from "@plugga/shared";

// IP sintético próprio: as criações pela API não dividem o balde de throttle com a suíte paralela.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.245" } });
test.describe.configure({ mode: "default" });

let pipeline: Pipeline;
let naEntrada: Deal;
let naProposta: Deal;

async function criar<T>(request: APIRequestContext, origin: string, caminho: string, data: Record<string, unknown>): Promise<T> {
  const resposta = await request.post(caminho, { headers: { origin }, data });
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return resposta.json();
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const marca = Date.now();
  const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
  pipeline = await criar<Pipeline>(request, baseURL!, "/api/pipelines", {
    companyId: "plugga", name: `Filtros do funil E2E ${marca}`, description: null,
    valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: ["Entrada", "Proposta"].map((name) => ({ name, color: "#0077FF", staleAfterDays: null, asksClientConversion: false })),
    tags: [], lossReasons: [], members: [],
  });
  const novo = (stage: number, nome: string, origem: string) => criar<Deal>(request, baseURL!, "/api/leads", {
    pipelineId: pipeline.id, stageId: pipeline.stages[stage]!.id, ownerId: pessoas.people[0]!.id,
    title: `Projeto ${nome}`, value: null, expectedCloseDate: null, tagIds: [],
    lead: { personType: "pj", name: `${nome} ${marca}`, email: `filtro-${stage}-${marca}@teste.local`, origin: origem },
  });
  naEntrada = await novo(0, "Lead da entrada", "indicacao");
  naProposta = await novo(1, "Lead da proposta", "site");
});

test.afterAll(async ({ request, baseURL }) => {
  if (pipeline) await criar<Pipeline>(request, baseURL!, `/api/pipelines/${pipeline.id}/arquivar`, {});
});

test("o modal Filtros do funil filtra o quadro por etapa e origem, e limpar devolve todos", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  const cartao = (negocio: Deal) => page.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true });
  await expect(cartao(naEntrada)).toBeVisible();
  await expect(cartao(naProposta)).toBeVisible();

  const abrir = page.getByRole("button", { name: "Filtros do funil", exact: true });
  await abrir.click();
  const modal = page.getByRole("dialog", { name: "Filtros do funil", exact: true });
  await expect(modal).toBeVisible();
  await expect(modal.getByText(`Pipelines / ${pipeline.name}`, { exact: true })).toBeVisible();
  for (const campo of ["Responsável", "Origem", "Etapa", "Etiqueta"]) await expect(modal.getByRole("combobox", { name: campo, exact: true })).toBeVisible();
  for (const campo of ["Desde", "Até"]) await expect(modal.getByLabel(campo, { exact: true })).toBeVisible();

  // Por etapa.
  await modal.getByRole("combobox", { name: "Etapa", exact: true }).click();
  await page.getByRole("option", { name: "Proposta", exact: true }).click();
  await modal.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(cartao(naProposta)).toBeVisible();
  await expect(cartao(naEntrada)).toHaveCount(0);
  await expect(abrir).toHaveAttribute("data-ativo", "true");

  // Por origem, depois de limpar a etapa pelo próprio modal (que abre com os filtros aplicados).
  await abrir.click();
  await modal.getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await modal.getByRole("combobox", { name: "Origem", exact: true }).click();
  await page.getByRole("option", { name: "Indicação", exact: true }).click();
  await modal.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(cartao(naEntrada)).toBeVisible();
  await expect(cartao(naProposta)).toHaveCount(0);

  // Período pela data de chegada: um intervalo no futuro não deixa ninguém.
  await abrir.click();
  await modal.getByLabel("Desde", { exact: true }).fill("2099-01-01");
  await modal.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(cartao(naEntrada)).toHaveCount(0);

  // Limpar e aplicar volta tudo.
  await abrir.click();
  await modal.getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await modal.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(cartao(naEntrada)).toBeVisible();
  await expect(cartao(naProposta)).toBeVisible();
  await expect(abrir).toHaveAttribute("data-ativo", "false");
});

test("no celular o modal vira a folha de 358 px com os campos em coluna", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  await page.getByRole("button", { name: "Filtros do funil", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Filtros do funil", exact: true });
  await expect(modal).toBeVisible();
  const caixa = (await modal.boundingBox())!;
  expect(caixa.width).toBeCloseTo(358, 0);
  const responsavel = (await modal.getByRole("combobox", { name: "Responsável", exact: true }).boundingBox())!;
  const origem = (await modal.getByRole("combobox", { name: "Origem", exact: true }).boundingBox())!;
  expect(origem.y).toBeGreaterThan(responsavel.y + responsavel.height);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
});
