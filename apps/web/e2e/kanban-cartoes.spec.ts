import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Deal, Pipeline, PipelinePeopleResponse } from "@plugga/shared";

// IP sintético próprio: as criações pela API não dividem o balde de throttle com a suíte paralela (429 na CI 45233111029).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.244" } });

test.describe.configure({ mode: "default" });
let pipeline: Pipeline;
let negocio: Deal;

async function criar<T>(request: APIRequestContext, origin: string, caminho: string, data: Record<string, unknown>): Promise<T> {
  const resposta = await request.post(caminho, { headers: { origin }, data });
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return resposta.json();
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const marca = Date.now();
  const resposta = await request.get("/api/pipelines/pessoas?companyId=plugga");
  expect(resposta.ok()).toBe(true);
  const pessoas: PipelinePeopleResponse = await resposta.json();
  pipeline = await criar<Pipeline>(request, baseURL!, "/api/pipelines", {
    companyId: "plugga", name: `Cartões compactos E2E ${marca}`, description: null,
    valueLabel: "Investimento estimado", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: ["Entrada", "Proposta", "Negociação", "Fechamento"].map((name) => ({ name, color: "#0077FF", staleAfterDays: null, asksClientConversion: false })),
    tags: [{ name: "Atendimento prioritário", color: "#0077FF" }], lossReasons: [], members: [],
  });
  negocio = await criar<Deal>(request, baseURL!, "/api/leads", {
    pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id,
    ownerId: pessoas.people[0]!.id, title: "Projeto solar residencial", value: "65000", expectedCloseDate: "2099-12-31",
    tagIds: [pipeline.tags[0]!.id],
    lead: {
      personType: "pj", name: `Cliente sintético dos cartões ${marca}`, email: `cartoes-${marca}@teste.local`,
    },
  });
});

test.afterAll(async ({ request, baseURL }) => {
  if (pipeline) await criar<Pipeline>(request, baseURL!, `/api/pipelines/${pipeline.id}/arquivar`, {});
});

test("cartão compacto preserva identificação e detalhes sem o bloco de investimento e previsão", async ({ page }) => {
  const chamadasSolar: string[] = [];
  page.on("request", (requisicao) => { if (/\/api\/leads\/[^/?]+\/(projetos-solares|propostas)(\?|$)/.test(requisicao.url())) chamadasSolar.push(requisicao.url()); });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  const cartao = page.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true });
  await expect(cartao).toBeVisible();
  await expect(cartao.getByText("Investimento estimado", { exact: true })).toHaveCount(0);
  await expect(cartao.getByText("Previsão", { exact: true })).toHaveCount(0);
  await expect(cartao.getByText(negocio.lead.name, { exact: true })).toBeVisible();
  await expect(cartao.getByText(negocio.owner.name, { exact: true })).toBeVisible();
  await expect(cartao.getByText("Atendimento prioritário", { exact: true })).toBeVisible();
  await expect(cartao.getByText(/\d+d na etapa/)).toBeVisible();
  expect((await cartao.boundingBox())!.height).toBeLessThanOrEqual(240);
  expect((await cartao.boundingBox())!.width).toBeLessThanOrEqual(320);
  await expect(cartao.getByText(`PLU-${String(negocio.number).padStart(4, "0")}`, { exact: true })).toBeVisible();
  await expect(cartao.locator("time")).toHaveAttribute("datetime", negocio.createdAt);
  await expect(cartao.locator("time")).toHaveText(new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Manaus" }).format(new Date(negocio.createdAt)));
  // Figma 191:26031: com valor, o cartão mostra o valor curto nos metadados (sem selo de situação).
  await expect(cartao.getByText("R$ 65 mil", { exact: true })).toBeVisible();
  await expect(cartao.getByText("Em aberto", { exact: true })).toHaveCount(0);
  await cartao.getByRole("button", { name: `Ver lead ${negocio.lead.name}`, exact: true }).focus();
  await page.keyboard.press("Enter");
  const detalhes = page.getByRole("dialog", { name: "Detalhes do lead", exact: true });
  await expect(detalhes).toBeVisible();
  const cabecalho = detalhes.locator("header").first();
  // Figma 03A: Perdido e Ganho ficam no cabeçalho da ficha, na aba Visão geral.
  await expect(cabecalho.getByRole("button", { name: pipeline.lostLabel, exact: true })).toBeVisible();
  const encerramento = cabecalho;
  await encerramento.getByRole("button", { name: pipeline.wonLabel, exact: true }).click();
  const confirmarGanho = page.getByRole("dialog", { name: `Marcar como ${pipeline.wonLabel.toLowerCase()}`, exact: true });
  // Figma 245:118853: criar cliente vem escolhido; fora do Solar dá para registrar só o ganho.
  await expect(confirmarGanho.getByRole("radio", { name: /^Criar cliente/ })).toBeChecked();
  await expect(confirmarGanho.getByRole("radio", { name: /^Não criar cliente/ })).not.toBeChecked();
  await confirmarGanho.getByRole("button", { name: "Cancelar", exact: true }).click();
  // Figma 03A: o pop-up abre por cima da ficha, que continua aberta ao cancelar.
  await expect(confirmarGanho).toHaveCount(0);
  await expect(detalhes).toBeVisible();
  // O pop-up de ganho lê as propostas para mostrar a vigente (Figma 245:118853); projeto Solar, nunca, e nada mais daqui em diante.
  expect(chamadasSolar.filter((url) => url.includes("projetos-solares"))).toEqual([]);
  chamadasSolar.length = 0;
  await cabecalho.getByRole("button", { name: "Mais ações do lead" }).click();
  await expect(cabecalho.getByRole("menuitem", { name: "Editar lead", exact: true })).toBeVisible();
  await expect(cabecalho.getByRole("menuitem", { name: "Mover negócio", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detalhes.getByRole("link", { name: "Abrir ficha completa" })).toHaveCount(0);
  await expect(detalhes.getByText("Unidades Consumidoras Vinculadas:")).toHaveCount(0);
  await expect(cabecalho.getByRole("heading", { name: negocio.lead.name, exact: true })).toBeVisible();
  await expect(cabecalho.getByText(negocio.owner.name, { exact: true })).toBeVisible();
  await expect(detalhes.getByRole("heading", { name: "Resumo do negócio", exact: true })).toBeVisible();
  const indicadores = detalhes.getByRole("region", { name: "Indicadores do negócio" });
  await expect(indicadores).toContainText("65.000,00");
  const resumo = detalhes.getByRole("region", { name: "Resumo comercial" });
  await expect(resumo.getByText("Previsão de fechamento", { exact: true })).toBeVisible();
  await expect(resumo).toContainText("31/12/2099");
  await expect(detalhes.getByRole("tab", { name: "Propostas", exact: true })).toBeEnabled();
  const abas = detalhes.getByRole("tablist", { name: "Seções do lead" });
  await expect(abas).toHaveAttribute("aria-orientation", "horizontal");
  await expect(abas.getByRole("tab")).toHaveText(["Visão geral", "Perfil", "Tarefas", "Propostas", "Projetos", "Histórico", "Documentos"]);
  await abas.getByRole("tab", { name: "Visão geral", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(abas.getByRole("tab", { name: "Perfil", exact: true })).toBeFocused();
  await expect(abas.getByRole("tab", { name: "Perfil", exact: true })).toHaveAttribute("aria-selected", "true");
  await detalhes.getByRole("button", { name: "Editar perfil", exact: true }).click();
  await expect(detalhes.getByLabel(/^Nome \/ nome fantasia/)).toHaveValue(negocio.lead.name);
  await expect(detalhes.getByLabel("E-mail", { exact: true })).toHaveValue(negocio.lead.email!);
  await expect(detalhes.getByRole("textbox", { name: /CPF|CNPJ|Documento/ })).toHaveCount(0);
  await abas.getByRole("tab", { name: "Projetos", exact: true }).click();
  // Fora do processo Solar a aba é o vazio do Figma (273:393973); valor e previsão estão na Visão geral, conferidos acima.
  await expect(detalhes.getByRole("tabpanel").getByRole("heading", { name: "Nenhum projeto cadastrado", exact: true })).toBeVisible();
  await expect(detalhes.getByLabel(/^Investimento estimado/)).toHaveCount(0);
  await abas.getByRole("tab", { name: "Documentos", exact: true }).click();
  await expect(abas.getByRole("tab", { name: "Documentos", exact: true })).toHaveAttribute("aria-selected", "true");
  const documentos = detalhes.getByRole("tabpanel");
  await expect(documentos.getByRole("heading", { name: "Nenhum documento enviado", exact: true })).toBeVisible();
  await expect(documentos.getByText("Envie aqui os arquivos relacionados a este lead.", { exact: true })).toBeVisible();
  await expect(documentos.getByRole("button", { name: "Enviar documentos", exact: true })).toBeEnabled();
  await expect(documentos.getByRole("combobox", { name: "Filtrar documentos" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detalhes).toBeInViewport();
  await expect(cabecalho.getByRole("heading", { name: negocio.lead.name, exact: true })).toBeVisible();
  await expect(cabecalho.getByRole("button", { name: "Mais ações do lead" })).toBeVisible();
  await abas.getByRole("tab", { name: "Documentos", exact: true }).scrollIntoViewIfNeeded();
  await expect(abas.getByRole("tab", { name: "Documentos", exact: true })).toBeVisible();
  await expect(documentos.getByRole("heading", { name: "Nenhum documento enviado", exact: true })).toBeVisible();
  await expect(documentos.getByRole("button", { name: "Enviar documentos", exact: true })).toBeVisible();
  await detalhes.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(detalhes).toHaveCount(0);
  expect(chamadasSolar, "pipeline não-Solar não deve consultar projetos-solares nem propostas").toEqual([]);
});

test("prioridade persiste no cadastro do lead", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  const cartao = page.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true });
  const prioridade = cartao.getByRole("button", { name: `Prioridade de ${negocio.lead.name}`, exact: true });
  // Figma 191:25868: cartão sem prioridade não desenha selo, nem ao apontar o cartão.
  await expect(prioridade).toHaveCount(0);
  const definida = await page.request.patch(`/api/leads/${negocio.id}/prioridade`, { data: { priority: "normal" }, headers: { origin: new URL(page.url()).origin } });
  expect(definida.ok()).toBe(true);
  await page.reload();
  await expect(prioridade).toContainText("Normal");
  await prioridade.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Escolher prioridade", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Escolher prioridade", exact: true })).toHaveCount(0);
  await expect(prioridade).toBeFocused();
  for (const label of ["Urgente", "Médio", "Normal"]) {
    await prioridade.click();
    const seletor = page.getByRole("dialog", { name: "Escolher prioridade", exact: true });
    await expect(seletor).toBeInViewport();
    const resposta = page.waitForResponse((r) => r.url().includes(`/api/leads/${negocio.id}/prioridade`) && r.request().method() === "PATCH");
    await seletor.getByRole("button", { name: label, exact: true }).click();
    expect((await resposta).ok()).toBe(true);
    await expect(seletor).toHaveCount(0);
    await expect(prioridade).toBeFocused();
    await expect(prioridade).toContainText(label);
    if (label === "Urgente") {
      // Plugga/Selo pequeno (Figma 191:25415): fundo #FDECEA, texto #B42318, 10/16 600, sem ícone.
      await expect(prioridade.locator("svg")).toHaveCount(0);
      await expect(prioridade).toHaveCSS("background-color", "rgb(253, 236, 234)");
      await expect(prioridade).toHaveCSS("color", "rgb(180, 35, 24)");
      await expect(prioridade).toHaveCSS("font-weight", "600");
      await expect(prioridade).toHaveCSS("font-size", "10px");
    }
    await expect(page.getByRole("dialog", { name: "Detalhes do lead", exact: true })).toHaveCount(0);
  }
  await page.reload();
  await expect(prioridade).toContainText("Normal");
});

test("cartão mantém conteúdo e menu contidos nas quatro larguras e preserva arraste", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  const cartao = page.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true });
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(cartao).toBeInViewport();
    expect(await cartao.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    // A barra lateral anima (transition de .25s) depois do resize e o cartão refaz o layout:
    // prioridade e ações são medidas juntas, quando o layout assenta.
    const medidas = () => cartao.evaluate((el, nome) => {
      const caixa = (rotulo: string) => el.querySelector(`button[aria-label="${rotulo}"]`)!.getBoundingClientRect();
      const prioridade = caixa(`Prioridade de ${nome}`); const acoes = caixa(`Ações de ${nome}`);
      return { folga: acoes.left - prioridade.right, desalinho: Math.abs(prioridade.top + prioridade.height / 2 - acoes.top - acoes.height / 2) };
    }, negocio.lead.name);
    await expect.poll(async () => (await medidas()).desalinho).toBeLessThan(0.5);
    expect((await medidas()).folga).toBeGreaterThanOrEqual(0);
    await cartao.getByRole("button", { name: `Ações de ${negocio.lead.name}`, exact: true }).click();
    const menu = page.getByRole("menu", { name: `Ações de ${negocio.lead.name}`, exact: true });
    await expect(menu).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  }
  const destino = page.getByRole("region", { name: "Negócios em Proposta", exact: true });
  const origem = (await cartao.boundingBox())!;
  const alvo = (await destino.boundingBox())!;
  await page.mouse.move(origem.x + 8, origem.y + 8);
  await page.mouse.down();
  await page.mouse.move(origem.x + 24, origem.y + 16, { steps: 5 });
  await expect(cartao).toHaveAttribute("data-arrastando", "true");
  await page.mouse.move(alvo.x + alvo.width / 2, alvo.y + 60, { steps: 10 });
  await page.mouse.move(alvo.x + alvo.width / 2 + 1, alvo.y + 61);
  const persistencia = page.waitForResponse((resposta) => new URL(resposta.url()).pathname === `/api/leads/${negocio.id}/etapa` && resposta.request().method() === "POST");
  await page.mouse.up();
  const resposta = await persistencia;
  expect(resposta.ok()).toBe(true);
  expect((await resposta.json()).stageId).toBe(pipeline.stages[1]!.id);
  await expect(destino.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true })).toBeVisible();
  await page.reload();
  await expect(destino.getByRole("article", { name: `Lead ${negocio.lead.name}`, exact: true })).toBeVisible();
  await expect(cartao.locator("time")).toHaveAttribute("datetime", negocio.createdAt);
  await expect(cartao.getByText(`PLU-${String(negocio.number).padStart(4, "0")}`, { exact: true })).toBeVisible();
});

test("converter cria cliente, encerra como ganho e retira o card do Kanban", async ({ page, request, baseURL }) => {
  const marca = Date.now();
  const lead = await criar<Deal>(request, baseURL!, "/api/leads", {
    pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, ownerId: negocio.owner.id,
    title: "Conversão sintética E2E", value: null, expectedCloseDate: null, tagIds: [],
    lead: { personType: "pj", name: `Lead da conversão ${marca}`, email: `conversao-${marca}@teste.local` },
  });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  const cartao = page.getByRole("article", { name: `Lead ${lead.lead.name}`, exact: true });
  await cartao.getByRole("button", { name: `Ações de ${lead.lead.name}`, exact: true }).click();
  const pedido = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/api/leads/${lead.id}/converter`));
  await page.getByRole("menuitem", { name: "Converter em cliente", exact: true }).click();
  const resposta = await pedido;
  expect(resposta.ok()).toBe(true);
  const convertido = await resposta.json();
  expect(convertido.lead.status).toBe("won");
  expect(convertido.lead.closedAt).not.toBeNull();
  expect(convertido.lead.client.id).toBe(convertido.client.id);
  const sucesso = page.getByRole("dialog", { name: "Cliente convertido com sucesso", exact: true });
  await expect(sucesso).toBeVisible();
  await expect(sucesso).toHaveCSS("backdrop-filter", /blur\(20px\)/);
  await expect(sucesso.getByRole("textbox")).toHaveCount(0);
  await sucesso.getByRole("button", { name: "Fechar confirmação", exact: true }).click();
  await expect(sucesso).toHaveCount(0);
  await expect(cartao).toHaveCount(0);
  await page.reload();
  await expect(cartao).toHaveCount(0);
  const leitura = await request.get(`/api/leads/${lead.id}`);
  expect(leitura.ok()).toBe(true);
  expect(await leitura.json()).toMatchObject({ status: "won", client: { id: convertido.client.id } });
  const cliente = await request.get(`/api/clientes/${convertido.client.id}`);
  expect(cliente.ok()).toBe(true);
});
