import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Activity, Deal, Pipeline, PipelinePeopleResponse } from "@plugga/shared";

// IP sintético próprio: as mutações deste spec têm o seu balde no limite da API.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.251" } });

// Os workers rodam em paralelo e cada um prepara os dados: a marca não pode coincidir entre eles.
const marca = crypto.randomUUID().slice(0, 13);
const TITULO_ATRASADA = `Ligar E2E ${marca}`;
const TITULO_FUTURA = `Visita E2E ${marca}`;
const NEGOCIO = `Negócio agenda E2E ${marca}`;
let pipeline: Pipeline;
let negocio: Deal;
let responsavelId: string;

async function criar<T>(request: APIRequestContext, origin: string, caminho: string, data: object): Promise<T> {
  const resposta = await request.post(caminho, { headers: { origin }, data });
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return resposta.json();
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
  responsavelId = pessoas.people[0]!.id;
  pipeline = await criar(request, baseURL!, "/api/pipelines", {
    // O nome nasce aqui: o mesmo worker pode rodar este beforeAll mais de uma vez com o módulo já carregado.
    companyId: "plugga", name: `Agenda de atividades E2E ${crypto.randomUUID().slice(0, 13)}`, description: null,
    valueLabel: "Investimento", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: [{ name: "Entrada", color: "#0077FF", staleAfterDays: null, asksClientConversion: false }], tags: [], lossReasons: [], members: [],
  });
  negocio = await criar(request, baseURL!, "/api/leads", {
    pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, ownerId: responsavelId,
    title: NEGOCIO, lead: { personType: "pj", name: `Lead agenda ${marca}`, email: `agenda-${marca}@teste.local` },
  });
  const dia = 86_400_000;
  const agenda = (inicio: number, duracao = 3_600_000) => ({ startsAt: new Date(inicio).toISOString(), dueAt: new Date(inicio + duracao).toISOString() });
  await criar<Activity>(request, baseURL!, "/api/atividades", {
    requestId: crypto.randomUUID(), target: { kind: "deal", dealId: negocio.id }, type: "call", title: TITULO_ATRASADA, notes: "", priority: "normal", ownerId: responsavelId, ...agenda(Date.now() - 2 * dia),
  });
  await criar<Activity>(request, baseURL!, "/api/atividades", {
    requestId: crypto.randomUUID(), target: { kind: "deal", dealId: negocio.id }, type: "visit", title: TITULO_FUTURA, notes: "Levar medidor.", priority: "normal", ownerId: responsavelId, ...agenda(Date.now() + 3 * dia),
  });
});

test.afterAll(async ({ request, baseURL }) => {
  if (pipeline) await criar(request, baseURL!, `/api/pipelines/${pipeline.id}/arquivar`, {});
});

/** A lista chega por várias páginas da API: espera o "Carregando…" sumir (e a tela hidratar) antes de digitar. */
async function aguardarCarga(page: import("@playwright/test").Page) {
  await expect(page.getByRole("heading", { name: "Carregando atividades…" })).toHaveCount(0, { timeout: 30_000 });
}

async function buscar(page: import("@playwright/test").Page, texto: string) {
  await page.goto("/comercial/atividades");
  await expect(page.getByRole("heading", { level: 1, name: "Atividades" })).toBeVisible();
  // Só depois de carregar (e hidratar) a busca digitada vale.
  await aguardarCarga(page);
  await page.getByRole("searchbox", { name: "Buscar atividade ou negócio" }).fill(texto);
}

test("agenda lista com o nome do negócio, filtra por situação e abre os detalhes", async ({ page }) => {
  await buscar(page, String(marca));
  const atrasada = page.getByRole("row").filter({ hasText: TITULO_ATRASADA });
  const futura = page.getByRole("row").filter({ hasText: TITULO_FUTURA });
  await expect(atrasada).toContainText(NEGOCIO);
  await expect(atrasada).toContainText("Atrasada");
  await expect(atrasada).toContainText("Ligação");
  await expect(futura).toContainText("Pendente");
  await expect(page.getByRole("status").first()).toContainText("2 atividades");

  await page.getByRole("button", { name: "Atrasadas", exact: true }).click();
  await expect(futura).toHaveCount(0);
  await expect(atrasada).toHaveCount(1);
  await page.getByRole("button", { name: "Todas", exact: true }).click();

  await futura.getByRole("button", { name: `Ver detalhes de ${TITULO_FUTURA}` }).click();
  const detalhes = page.getByRole("dialog", { name: TITULO_FUTURA });
  await expect(detalhes).toContainText(NEGOCIO);
  await expect(detalhes).toContainText("Levar medidor.");
  await expect(detalhes.getByRole("link", { name: `Abrir ${NEGOCIO}` })).toHaveAttribute("href", `/comercial/pipelines?pipeline=${pipeline.id}&lead=${negocio.id}`);
  await expect(detalhes.getByText(/Criada por/)).toBeVisible();
  await detalhes.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(detalhes).toHaveCount(0);
});

test("filtros do modal restringem por tipo", async ({ page }) => {
  // O Figma não desenha de onde o 10C abre: a tela o abre por ?filtros=1.
  await page.goto("/comercial/atividades?filtros=1");
  await aguardarCarga(page);
  const filtros = page.getByRole("dialog", { name: "Filtros de atividades" });
  await filtros.getByRole("button", { name: "Tipo" }).click();
  await filtros.getByRole("option", { name: "Visita" }).click();
  await filtros.getByRole("button", { name: "Aplicar filtros" }).click();
  await page.getByRole("searchbox", { name: "Buscar atividade ou negócio" }).fill(String(marca));
  await expect(page.getByRole("row").filter({ hasText: TITULO_FUTURA })).toHaveCount(1);
  await expect(page.getByRole("row").filter({ hasText: TITULO_ATRASADA })).toHaveCount(0);
});

test("reagenda a atividade e conclui pelo pop-up do desenho", async ({ page }) => {
  await buscar(page, TITULO_FUTURA);
  const linha = page.getByRole("row").filter({ hasText: TITULO_FUTURA });
  await linha.getByRole("button", { name: `Reagendar ${TITULO_FUTURA}` }).click();
  const reagendar = page.getByRole("dialog", { name: "Reagendar visita" });
  await reagendar.getByRole("button", { name: "Nova data" }).click();
  await page.getByRole("grid").getByRole("button", { name: /20 de/ }).first().click();
  const resposta = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/atividades/"));
  await reagendar.getByRole("button", { name: "Reagendar", exact: true }).click();
  expect((await resposta).status()).toBe(200);
  await expect(reagendar).toHaveCount(0);
  await expect(linha).toContainText(/20 .* · /);

  await linha.getByRole("button", { name: `Concluir ${TITULO_FUTURA}` }).click();
  const popup = page.getByRole("dialog", { name: "Concluir esta atividade?" });
  // O 10G não tem campo: a tela manda o resultado padrão que a API exige.
  await expect(popup.getByRole("textbox")).toHaveCount(0);
  const conclusao = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/conclusao"));
  await popup.getByRole("button", { name: "Concluir", exact: true }).click();
  expect((await conclusao).status()).toBe(200);
  await expect(popup).toHaveCount(0);
  await expect(linha).toContainText("Concluída");
});

test("calendário agrupa por mês e no celular a lista usa o menu de ações", async ({ page }) => {
  await page.goto("/comercial/atividades?visao=calendario");
  await aguardarCarga(page);
  await page.getByRole("searchbox", { name: "Buscar atividade ou negócio" }).fill(String(marca));
  const cartao = page.getByTestId("cartao-de-atividade").filter({ hasText: TITULO_ATRASADA });
  await expect(cartao).toContainText(NEGOCIO);
  await expect(cartao).toContainText("Atrasada");
  await expect(page.getByRole("region").filter({ hasText: /de 20\d\d/ }).first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/comercial/atividades");
  await aguardarCarga(page);
  await page.getByRole("searchbox", { name: "Buscar atividade" }).fill(String(marca));
  await page.getByRole("button", { name: `Mais ações de ${TITULO_ATRASADA}` }).click();
  await expect(page.getByRole("button", { name: "Reagendar" })).toBeVisible();
  await page.getByRole("button", { name: "Ver detalhes" }).click();
  await expect(page.getByRole("dialog", { name: TITULO_ATRASADA })).toBeVisible();
});

test("desempenho da equipe e Nova tarefa", async ({ page }) => {
  await buscar(page, TITULO_ATRASADA);
  // O formulário é o da ficha do lead, com a escolha do lead ou cliente.
  await page.getByRole("button", { name: "Nova tarefa" }).click();
  const nova = page.getByRole("dialog", { name: "Nova tarefa" });
  await nova.getByRole("button", { name: "Criar tarefa" }).click();
  await expect(nova.getByText("Escolha o lead ou o cliente.")).toBeVisible();
  await nova.getByRole("button", { name: "Fechar" }).click();
  await expect(nova).toBeHidden();
  const desempenho = page.getByRole("region", { name: "Desempenho da equipe" });
  await expect(desempenho.getByRole("article", { name: "Atividades por responsável" })).toBeVisible();
  await expect(desempenho.getByRole("article", { name: "Entregas no prazo" })).toBeVisible();
  await expect(desempenho.getByRole("article", { name: "Concluídas por semana" })).toContainText("Time inteiro · 6 semanas");
  await desempenho.getByRole("button", { name: "Filtrar o desempenho por responsável" }).click();
  await page.getByRole("option", { name: /Todos os responsáveis/ }).click();
});

test("cancelar atividade pelo 10H: mostra o Local, mantém na agenda como Cancelada e conta no desempenho", async ({ page, request, baseURL }) => {
  const titulo = `Cancelar E2E ${marca}`;
  const local = `Rua do Teste ${marca}, 10`;
  const inicio = Date.now() + 2 * 86_400_000;
  await criar<Activity>(request, baseURL!, "/api/atividades", {
    requestId: crypto.randomUUID(), target: { kind: "deal", dealId: negocio.id }, type: "visit", title: titulo, notes: "", priority: "normal", ownerId: responsavelId, location: local,
    startsAt: new Date(inicio).toISOString(), dueAt: new Date(inicio + 3_600_000).toISOString(),
  });
  await buscar(page, titulo);
  const linha = page.getByRole("row").filter({ hasText: titulo });
  await linha.getByRole("button", { name: `Ver detalhes de ${titulo}` }).click();
  const detalhes = page.getByRole("dialog", { name: titulo });
  await expect(detalhes).toContainText(local);
  await expect(detalhes.getByRole("link", { name: /Ver no mapa/ })).toHaveAttribute("href", /google\.com\/maps\/search/);
  await detalhes.getByRole("button", { name: "Cancelar atividade" }).click();
  const popup = page.getByRole("dialog", { name: "Cancelar esta atividade?" });
  await popup.getByRole("button", { name: "Voltar" }).click();
  await expect(popup).toHaveCount(0);

  await linha.getByRole("button", { name: `Ver detalhes de ${titulo}` }).click();
  await page.getByRole("dialog", { name: titulo }).getByRole("button", { name: "Cancelar atividade" }).click();
  await page.getByRole("dialog", { name: "Cancelar esta atividade?" }).getByRole("button", { name: "Cancelar atividade" }).click();
  await expect(page.getByRole("dialog", { name: "Cancelar esta atividade?" })).toHaveCount(0);
  await expect(linha).toContainText("Cancelada");
  await expect(linha.getByRole("button", { name: `Concluir ${titulo}` })).toBeDisabled();

  // Persistiu na API: recarrega e a atividade continua cancelada.
  await buscar(page, titulo);
  await expect(page.getByRole("row").filter({ hasText: titulo })).toContainText("Cancelada");
  await expect(page.getByRole("region", { name: "Desempenho da equipe" }).getByRole("article", { name: "Entregas no prazo" })).toContainText("Canceladas");
});

test("Negócios parados: Criar atividades cria uma atividade por negócio", async ({ page }) => {
  // Um negócio só fica parado depois de 7 dias: simula apenas a lista; o lote vai à API de verdade.
  await page.route("**/api/atividades/negocios-parados*", (rota) => rota.fulfill({
    json: { deals: [{ dealId: negocio.id, title: NEGOCIO, stageName: "Entrada", pipelineId: pipeline.id, pipelineName: pipeline.name, ownerId: responsavelId, ownerName: null, lastActivityAt: new Date(Date.now() - 12 * 86_400_000).toISOString(), daysIdle: 12 }] },
  }));
  await page.goto("/comercial/atividades?parados=1");
  const popup = page.getByRole("dialog", { name: "1 negócio parado" });
  await expect(popup).toContainText("Parado há 12 dias");
  const lote = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/atividades/lote"));
  await popup.getByRole("button", { name: "Criar atividades" }).click();
  expect((await lote).status()).toBe(201);
  await expect(popup).toHaveCount(0);
  await aguardarCarga(page);
  await page.getByRole("searchbox", { name: "Buscar atividade ou negócio" }).fill(NEGOCIO);
  await expect(page.getByRole("row").filter({ hasText: "Próximo passo" })).toHaveCount(1, { timeout: 30_000 });
});
