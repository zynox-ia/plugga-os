import { expect, test, type APIRequestContext } from "@playwright/test";
import type { CreateClientResponse, Deal, Pipeline, PipelinePeopleResponse } from "@plugga/shared";
import { paginasDaLista } from "../app/components/pipelines/paginacao-da-lista";

// IP sintético próprio: as criações pela API não dividem o balde de throttle com a suíte paralela (429 na CI 45233111029).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.241" } });

test.describe.configure({ mode: "default" });

let pipeline: Pipeline;
let clientes: CreateClientResponse["client"][];
let negocios: Deal[];

async function criar<T>(request: APIRequestContext, baseURL: string, caminho: string, dados: Record<string, unknown>): Promise<T> {
  const resposta = await request.post(caminho, { headers: { origin: baseURL }, data: dados });
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return resposta.json();
}

test.beforeAll(async ({ request, baseURL }) => {
  test.setTimeout(240_000);
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const marca = Date.now();
  const resposta = await request.get("/api/pipelines/pessoas?companyId=plugga");
  expect(resposta.ok()).toBe(true);
  const lista: PipelinePeopleResponse = await resposta.json();
  const ownerId = lista.people[0]!.id;
  pipeline = await criar<Pipeline>(request, baseURL!, "/api/pipelines", {
    companyId: "plugga", name: `Lista E2E ${marca}`, description: null,
    valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: [
      { name: "Entrada", color: "#0077FF", staleAfterDays: null, asksClientConversion: false },
      { name: "Proposta", color: "#00A3FF", staleAfterDays: null, asksClientConversion: false },
    ], tags: [{ name: "Alta prioridade", color: "#00AF88" }, { name: "Indicação", color: "#007C5F" }], lossReasons: [{ name: "Sem interesse", asksRevisitDate: false }], members: [],
  });
  // A API limita 60 mutações por minuto e IP, e o beforeAll volta a rodar no worker que
  // reinicia após uma falha: com um cliente, são 29 criações por rodada, e duas cabem no limite.
  clientes = [];
  for (let i = 0; i < 1; i++) {
    const { client } = await criar<CreateClientResponse>(request, baseURL!, "/api/clientes", {
      personType: "pj", name: `Cliente sintético lista ${marca} ${i}`,
      email: `lista-cache-${marca}-${i}@teste.local`,
    });
    clientes.push(client);
  }
  negocios = [];
  for (let i = 0; i < 25; i++) {
    negocios.push(await criar<Deal>(request, baseURL!, "/api/leads", {
      pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id,
      clientId: clientes[i % clientes.length]!.id, ownerId,
      title: `${i < 15 ? "Grupo" : "Extra"} ${marca} ${String(i).padStart(2, "0")}`,
      lead: { personType: "pj", name: `${i < 15 ? "Grupo" : "Extra"} ${marca} ${String(i).padStart(2, "0")}`, email: `lista-lead-${marca}-${i}@teste.local` },
    }));
  }
  await criar<Deal>(request, baseURL!, `/api/leads/${negocios[24]!.id}/ganho`, {});
  await criar<Deal>(request, baseURL!, `/api/leads/${negocios[23]!.id}/perda`, {
    lossReasonId: pipeline.lossReasons[0]!.id, revisitOn: "", note: "",
  });
});

test.afterAll(async ({ request, baseURL }) => {
  if (pipeline) await criar<Pipeline>(request, baseURL!, `/api/pipelines/${pipeline.id}/arquivar`, {});
});

test("mantém os números da paginação limitados mesmo com milhares de páginas", () => {
  expect(paginasDaLista(1, 20)).toEqual([1, 2, 3, 20]);
  expect(paginasDaLista(10, 20)).toEqual([1, 9, 10, 11, 20]);
  expect(paginasDaLista(20, 20)).toEqual([1, 18, 19, 20]);
  for (const total of [1, 5, 7, 8, 20, 10_000]) {
    for (const atual of [1, Math.ceil(total / 2), total]) {
      const numeros = paginasDaLista(atual, total);
      expect(numeros.length).toBeLessThanOrEqual(7);
      expect(numeros).toContain(atual);
      expect(numeros[0]).toBe(1);
      expect(numeros.at(-1)).toBe(total);
      expect(numeros.every((n, i) => n >= 1 && n <= total && (i === 0 || n > numeros[i - 1]!))).toBe(true);
    }
  }
});

test("pagina seis registros sem rótulo de tamanho nem campo de salto", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  await expect(page.locator(".lista-negocios tbody tr")).toHaveCount(6);
  await expect(page.locator(".card-subtitulo")).toHaveCount(0);
  await expect(page.getByText("6 por página", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("spinbutton", { name: "Ir para página", exact: true })).toHaveCount(0);
  const card = page.locator(".lista-negocios > article");
  expect((await card.boundingBox())!.width).toBeCloseTo((await page.locator(".painel-quadro").boundingBox())!.width, 0);
  await expect(card).not.toHaveCSS("backdrop-filter", "none");
  // Desde o 66225cc a lista abre no filtro Situação "Em aberto": dos 25 do cenário, 1 ganho e 1 perdido ficam fora.
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 1–6 de 23");
  await expect(page.getByText("1 de 4", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Página anterior", exact: true })).toBeDisabled();
  // O Figma (01B) só tem anterior, "N de M" e próxima: sem primeira/última nem números de página.
  await expect(page.getByRole("button", { name: "Primeira página", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Ir para a página/ })).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 19–23 de 23");
  await expect(page.getByText("4 de 4", { exact: true })).toBeVisible();
  await expect(page.locator(".lista-negocios tbody tr")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Próxima página", exact: true })).toBeDisabled();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Página anterior", exact: true }).click();
  await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 13–18 de 23");
  await expect(page.getByText("3 de 4", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Página anterior", exact: true }).click();
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 7–12 de 23");
});

test("lista e Kanban rolam por dentro sem deslocar controles ou rodapé do agente", async ({ page }) => {
  test.setTimeout(60_000);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 768, height: 1000 }, { width: 320, height: 1000 }]) {
    await page.setViewportSize(viewport);
    for (const visao of ["kanban", "lista"]) {
      await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=${visao}`);
      await expect(page.locator(".painel-quadro, [data-painel-quadro]")).toBeVisible();
      if (visao === "lista" && viewport.width < 768) {
        // Desde o 66225cc a lista no celular vira cartões que rolam com a página, sem rolagem interna.
        const regiao = page.getByRole("region", { name: "Oportunidades do pipeline", exact: true });
        expect(await regiao.evaluate((el) => getComputedStyle(el).overflowY)).toBe("visible");
        await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeInViewport();
        const proxima = page.getByRole("button", { name: "Próxima página", exact: true });
        await proxima.scrollIntoViewIfNeeded();
        await expect(proxima).toBeInViewport({ ratio: 1 });
        await proxima.click();
        await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 7–12 de 23");
        continue;
      }
      if (visao === "kanban" && viewport.width < 768) {
        // No celular o quadro tem 680 px (Figma 01A mobile, 191:26695) e a página rola; a coluna segue rolando por dentro.
        await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeInViewport();
        await expect.poll(async () => (await page.locator("[data-quadro-colunas]").boundingBox())!.height).toBe(680);
        const coluna = page.getByRole("region", { name: "Negócios em Entrada", exact: true });
        const topo = page.locator("[data-coluna-topo]").first();
        await topo.scrollIntoViewIfNeeded();
        const antes = (await topo.boundingBox())!.y;
        expect(await coluna.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
        await coluna.evaluate((el) => { el.scrollTop = el.scrollHeight; });
        await expect.poll(() => coluna.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect((await topo.boundingBox())!.y).toBeCloseTo(antes, 0);
        continue;
      }
      await expect.poll(() => page.locator("main").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      const agente = (await page.getByRole("button", { name: "Agent", exact: true }).boundingBox())!;
      const painel = (await page.locator(".painel-quadro, [data-painel-quadro]").boundingBox())!;
      expect(agente.y + agente.height).toBeLessThanOrEqual(viewport.height);
      expect(painel.y + painel.height).toBeLessThan(agente.y);
      if (viewport.width > 820) {
        await expect.poll(async () => {
          const lateral = (await page.getByRole("complementary", { name: "Navegação principal", exact: true }).boundingBox())!;
          return Math.abs(painel.y + painel.height - lateral.y - lateral.height);
        }).toBeLessThanOrEqual(1);
      }
      const controle = visao === "lista" ? page.locator(".lista-paginacao") : page.locator("[data-coluna-topo]").first();
      const antes = (await controle.boundingBox())!;
      const rolagem = visao === "lista" ? page.getByRole("region", { name: "Oportunidades do pipeline", exact: true }) : page.getByRole("region", { name: "Negócios em Entrada", exact: true });
      const excedente = await rolagem.evaluate((el) => el.scrollHeight - el.clientHeight);
      if (visao === "kanban" || viewport.height === 720) expect(excedente).toBeGreaterThan(0);
      await rolagem.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      if (excedente > 0) await expect.poll(() => rolagem.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect((await controle.boundingBox())!.y).toBeCloseTo(antes.y, 0);
      if (visao === "kanban" && viewport.height === 720) {
        await rolagem.focus();
        await page.keyboard.press("Home");
        await expect.poll(() => rolagem.evaluate((el) => el.scrollTop)).toBe(0);
      }
      if (visao === "lista") {
        const topo = (await page.locator("thead").boundingBox())!;
        expect(topo.y).toBeCloseTo((await rolagem.boundingBox())!.y, 0);
        await rolagem.focus();
        await page.keyboard.press("Home");
        await expect.poll(() => rolagem.evaluate((el) => el.scrollTop)).toBe(0);
        await page.getByRole("button", { name: "Próxima página", exact: true }).click();
        await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 7–12 de 23");
      }
    }
  }
});

test("ações em lote, menus e estado vazio continuam acessíveis no painel limitado", async ({ page }) => {
  test.setTimeout(60_000);
  for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 1000 }, { width: 320, height: 600 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
    await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
    await page.getByRole("checkbox", { name: "Selecionar todos os leads visíveis", exact: true }).check();
    const lote = page.getByRole("region", { name: "Ações em lote", exact: true });
    await lote.scrollIntoViewIfNeeded();
    await expect(lote).toBeInViewport({ ratio: 1 });
    const proxima = page.getByRole("button", { name: "Próxima página", exact: true });
    await proxima.scrollIntoViewIfNeeded();
    await expect(proxima).toBeInViewport({ ratio: 1 });
    if (viewport.width > 820) await expect.poll(() => page.locator("main").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    expect((await page.getByRole("region", { name: "Oportunidades do pipeline", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(160);
    await page.getByRole("button", { name: "Cancelar seleção", exact: true }).click();
    const rolagem = page.getByRole("region", { name: "Oportunidades do pipeline", exact: true });
    await rolagem.evaluate((el) => { el.scrollTop = el.scrollHeight; el.scrollLeft = el.scrollWidth; });
    if (viewport.width < 768) {
      // Figma 195:39536: o cartão compacto não tem o ⋯; as ações ficam no detalhe, que abre ao tocar na linha.
      // Em nenhum cartão, inclusive o último (que tem regra de borda própria).
      await expect(page.locator("tbody tr").last()).toBeVisible();
      await expect(page.getByRole("button", { name: /^Ações de / }).and(page.locator(":visible"))).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Ver detalhes de / }).and(page.locator(":visible"))).toHaveCount(0);
      await page.locator("tbody tr").last().locator("td").first().click({ position: { x: 8, y: 8 } });
      await expect(page.getByRole("dialog", { name: "Detalhes do lead", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
    } else {
      await page.getByRole("button", { name: /^Ações de / }).last().click();
      await expect(page.locator(".menu-negocio-lista")).toBeInViewport();
      await page.keyboard.press("Escape");
    }
    await page.getByRole("searchbox", { name: "Buscar negócios", exact: true }).fill("Sem resultado sintético inexistente");
    await expect(page.getByText("Nenhum lead encontrado", { exact: true })).toBeVisible();
    if (viewport.height >= 700) await expect.poll(() => page.locator("main").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Assistente IA", exact: true })).toBeInViewport();
    await page.getByRole("button", { name: "Fechar assistente", exact: true }).click();
  }
});

test("janelas baixas mantêm o conteúdo alcançável e o agente visível", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  for (const visao of ["kanban", "lista"]) {
    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=${visao}`);
    const agente = (await page.getByRole("button", { name: "Agent", exact: true }).boundingBox())!;
    expect(agente.y + agente.height).toBeLessThanOrEqual(480);
    await page.locator("main").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const base = (await page.locator(".painel-quadro, [data-painel-quadro]").boundingBox())!;
    expect(base.height).toBeGreaterThanOrEqual(240);
    expect(base.y + base.height).toBeLessThan(agente.y);
    if (visao === "lista") await expect(page.getByRole("button", { name: "Próxima página", exact: true })).toBeInViewport();
  }
});

test("ordenação pelo cabeçalho e alinhamento da primeira coluna", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  const cabecalho = await page.locator(".lista-negocios > article h2").boundingBox();
  const coluna = await page.getByRole("button", { name: "Negócio", exact: true }).boundingBox();
  expect(cabecalho!.x).toBeCloseTo(coluna!.x, 0);
  await expect(page.getByRole("combobox", { name: "Ordenar oportunidades" })).toHaveCount(0);
  await page.getByRole("button", { name: "Negócio", exact: true }).click();
  await expect(page.getByRole("columnheader").first()).toHaveAttribute("aria-sort", "ascending");
  // A lista abre em "Em aberto": os 23 primeiros do cenário (o 23 perdeu e o 24 ganhou).
  await expect(page.locator(".lead-nome")).toHaveText(negocios.slice(0, 23).map((n) => n.title).sort((a, b) => a.localeCompare(b, "pt-BR")).slice(0, 6));
  await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
  const caixa = (await page.getByRole("checkbox", { name: "Selecionar todos os leads visíveis" }).boundingBox())!;
  const titulo = (await page.getByRole("button", { name: "Negócio", exact: true }).boundingBox())!;
  expect(Math.abs(caixa.y + caixa.height / 2 - titulo.y - titulo.height / 2)).toBeLessThanOrEqual(1);
});

test("exibe as colunas da lista e revela a seleção somente ao ativá-la", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  const tabela = page.getByRole("table", { name: `Lista de negócios do pipeline ${pipeline.name}` });
  await expect(tabela.getByRole("columnheader")).toHaveText(["Negócio", "Etapa", "Valor", "Responsável", "Na etapa há", "Ações"]);
  await expect(tabela.getByRole("checkbox")).toHaveCount(0);
  const selecionar = page.getByRole("button", { name: "Selecionar negócios", exact: true });
  await selecionar.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Cancelar seleção", exact: true })).toBeFocused();
  await expect(tabela.getByRole("checkbox")).toHaveCount(7);
  const linha = tabela.locator("tbody tr").first();
  await linha.getByRole("checkbox").check();
  await expect(linha).toHaveAttribute("data-selected", "true");
  await expect(page.getByText("1 negócio selecionado", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Detalhes do lead", exact: true })).toHaveCount(0);
  await expect(tabela.getByRole("checkbox", { name: "Selecionar todos os leads visíveis" })).toHaveJSProperty("indeterminate", true);
  await expect(tabela.getByRole("columnheader")).toHaveCount(6);
  await page.getByRole("button", { name: "Limpar seleção", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancelar seleção", exact: true })).toBeFocused();
  await linha.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Cancelar seleção", exact: true }).click();
  await expect(tabela.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
  await selecionar.click();
  await expect(tabela.getByRole("checkbox").first()).not.toBeChecked();
  await expect(linha.getByRole("checkbox")).not.toBeChecked();
});

test("mantém a tabela e os controles contidos em telas estreitas", async ({ page }, testInfo) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const selecionar = page.getByRole("button", { name: "Selecionar negócios", exact: true });
    await expect(selecionar).toBeVisible();
    const card = page.locator(".lista-negocios > article");
    const limite = await card.boundingBox();
    expect(limite!.x + limite!.width).toBeLessThanOrEqual(width + 1);
    const rodape = await page.getByRole("navigation", { name: "Paginação da lista de negócios" }).boundingBox();
    expect(rodape!.x + rodape!.width).toBeLessThanOrEqual(width + 1);
    const paginacao = await page.locator(".lista-paginacao-controles").boundingBox();
    expect(paginacao!.x + paginacao!.width).toBeCloseTo(rodape!.x + rodape!.width - (width < 768 ? 12 : 20), 0);
    const rolagem = page.getByRole("region", { name: "Oportunidades do pipeline", exact: true });
    // No celular (< 768 px) a tabela vira cartões que cabem na largura e rolam com a página.
    expect(await rolagem.evaluate((el) => getComputedStyle(el).overflowX)).toBe(width < 768 ? "visible" : "auto");
    await selecionar.click();
    const todos = page.getByRole("checkbox", { name: "Selecionar todos os leads visíveis" });
    if (width < 768) {
      // No celular o cabeçalho some: o "selecionar todos" fica acima dos cartões, com a contagem da página.
      await expect(todos).toHaveAccessibleDescription("0 de 6 nesta página");
      expect((await todos.boundingBox())!.y).toBeLessThan((await page.locator("tbody tr").first().boundingBox())!.y);
    }
    await todos.check();
    if (width < 768) await expect(todos).toHaveAccessibleDescription("6 de 6 nesta página");
    const barra = page.getByRole("region", { name: "Ações em lote" });
    await expect(barra).toBeVisible();
    await barra.scrollIntoViewIfNeeded();
    await expect(barra).toBeInViewport({ ratio: 1 });
    const limiteBarra = await barra.boundingBox();
    expect(limiteBarra!.x + limiteBarra!.width).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: testInfo.outputPath(`lista-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Cancelar seleção", exact: true }).click();
  }
});

test("seleciona apenas a página visível e preserva a seleção explícita de outras páginas", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  const titulos = await page.locator(".lead-nome").allTextContents();
  expect(titulos).toHaveLength(6);
  const idsVisiveis = negocios.filter((n) => titulos.includes(n.title)).map((n) => n.id);
  await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
  const todos = page.getByRole("checkbox", { name: "Selecionar todos os leads visíveis" });
  await todos.check();
  await expect(page.getByText("6 negócios selecionados", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(todos).not.toBeChecked();
  await todos.check();
  await expect(page.getByText("12 negócios selecionados", { exact: true })).toBeVisible();
  await todos.uncheck();
  await expect(page.getByText("6 negócios selecionados", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Página anterior" }).click();
  await expect(todos).toBeChecked();

  await page.route("**/api/leads/lote", (route) => route.fulfill({ json: { deals: [] } }));
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: "Mover de etapa" }).click();
  await page.getByRole("combobox", { name: "Destino da ação" }).click();
  await page.getByRole("option", { name: pipeline.stages[1]!.name, exact: true }).click();
  const envio = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/leads/lote");
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  expect((await envio).postDataJSON().dealIds.sort()).toEqual(idsVisiveis.sort());
  // O lote aplicado limpa a seleção: só depois disso uma nova seleção permanece.
  await expect(todos).not.toBeChecked();
  // "Definir prioridade" não existe no desenho da barra de lote (Figma 01C): a barra só tem as ações dos pop-ups.
  await todos.check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await expect(page.getByRole("option", { name: "Definir prioridade" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("exibe o código e o nome do lead de cada linha sem consultar as fichas dos clientes", async ({ page }) => {
  const chamadas: string[] = [];
  await page.route(/\/api\/clientes\/[0-9a-f-]{36}$/, async (route) => {
    chamadas.push(route.request().url());
    await route.fulfill({ status: 503, json: { mensagem: "A lista não deve consultar fichas de clientes." } });
  });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  const codigos = page.locator("tbody tr").locator('span[title^="PLU-"]');
  await expect(codigos).toHaveCount(6);
  const titulos = await page.locator(".lead-nome").allTextContents();
  const esperado = titulos.map((titulo) => negocios.find((negocio) => negocio.title === titulo)!).map((n) => `PLU-${String(n.number).padStart(4, "0")} · ${n.lead.name}`);
  expect(await codigos.allTextContents()).toEqual(esperado);
  await expect(page.getByText(/lista-lead-/)).toHaveCount(0);
  expect(chamadas).toEqual([]);
});

test("volta uma página após a busca reduzir o número de páginas", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  // "Todos" mantém os 25 do cenário e as 5 páginas, que a busca reduz.
  await page.getByRole("group", { name: "Situação" }).getByRole("button", { name: "Todos", exact: true }).click();
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  await page.getByRole("searchbox", { name: "Buscar negócios" }).fill("Grupo");
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 13–15 de 15");
  await page.getByRole("button", { name: "Página anterior" }).click();
  await expect(page.locator(".lista-paginacao-info")).toHaveText("Mostrando 7–12 de 15");
});

test("negócios encerrados mantêm o menu com acesso aos detalhes e sem ações inválidas", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  // Ganhos e perdidos só aparecem fora do filtro padrão "Em aberto": cada um no seu filtro de Situação.
  for (const [indice, situacao] of [[24, "Ganhos"], [23, "Perdidos"]] as const) {
    const encerrado = negocios[indice]!;
    await page.getByRole("searchbox", { name: "Buscar negócios" }).fill("");
    await page.getByRole("group", { name: "Situação" }).getByRole("button", { name: situacao, exact: true }).click();
    // O cenário tem 1 ganho e 1 perdido: cada filtro traz só o seu, sem misturar.
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Buscar negócios" }).fill(encerrado.title);
    const linha = page.getByRole("row").filter({ hasText: encerrado.title });
    await expect(linha).toHaveCount(1);
    await expect(linha.locator('td[data-l="Na etapa há"]')).toHaveText(/^(hoje|1 dia|\d+ dias)$/);
    await linha.getByRole("button", { name: `Ações de ${encerrado.title}`, exact: true }).click();
    const menu = page.getByRole("menu", { name: `Ações de ${encerrado.title}`, exact: true });
    // Encerrado: detalhes e edição (mais "Reabrir negócio" nos perdidos), nunca etapa, ganho, perda ou transferência.
    const itensDoEncerrado = (await menu.getByRole("menuitem").allInnerTexts()).map((texto) => texto.trim());
    expect(itensDoEncerrado.slice(0, 2)).toEqual(["Ver detalhes", "Editar"]);
    for (const invalido of ["Marcar como ganho", "Marcar como perdido", "Mover negócio", "Registrar contato"]) expect(itensDoEncerrado).not.toContain(invalido);
    await menu.getByRole("menuitem", { name: "Ver detalhes", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Detalhes do lead", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await linha.getByRole("button", { name: `Ver detalhes de ${encerrado.title}`, exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Detalhes do lead", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("negócio aberto mostra no menu os itens do Figma", async ({ page }) => {
  const aberto = negocios[22]!;
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  await page.getByRole("searchbox", { name: "Buscar negócios" }).fill(aberto.title);
  await page.getByRole("button", { name: `Ações de ${aberto.title}`, exact: true }).click();
  const menu = page.getByRole("menu", { name: `Ações de ${aberto.title}`, exact: true });
  // Plugga/Menu de ações (Figma 343:276920): fundo branco chapado, sem vidro.
  await expect(menu).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const itens = (await menu.getByRole("menuitem").allInnerTexts()).map((texto) => texto.trim());
  for (const esperado of ["Ver detalhes", "Editar", "Registrar contato", "Mover negócio", "Marcar como ganho", "Marcar como perdido", "Alterar responsável", "Duplicar negócio", "Arquivar negócio"]) expect(itens).toContain(esperado);
});

test("trocar responsável em lote abre o pop-up Alterar responsável e envia a ação owner", async ({ page }) => {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
  const caixas = page.locator("tbody").getByRole("checkbox");
  await caixas.nth(0).check();
  await caixas.nth(1).check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: "Alterar responsável" }).click();
  // Para "Alterar responsável" não há destino na barra: o pop-up pede o novo responsável.
  await expect(page.getByRole("combobox", { name: "Destino da ação" })).toHaveCount(0);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Alterar responsável", exact: true });
  await expect(popup).toBeVisible();
  await expect(popup.getByText("Os 2 negócios selecionados passam para o novo responsável.")).toBeVisible();
  await expect(popup.getByRole("listitem")).toHaveCount(2);
  const transferir = popup.getByRole("button", { name: "Transferir negócios", exact: true });
  await expect(transferir).toBeDisabled();
  await popup.getByRole("combobox", { name: "Novo responsável" }).click();
  const opcao = page.getByRole("option").first();
  const nome = (await opcao.innerText()).trim();
  await opcao.click();
  await expect(popup.getByRole("combobox", { name: "Novo responsável" })).toContainText(nome);
  await expect(transferir).toBeEnabled();
  await page.route("**/api/leads/lote", (route) => route.fulfill({ json: { deals: [] } }));
  const envio = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/leads/lote");
  await transferir.click();
  const corpo = (await envio).postDataJSON();
  expect(corpo.action.type).toBe("owner");
  expect(corpo.dealIds).toHaveLength(2);
  await expect(popup).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
});

test("editar etiquetas em lote adiciona com Adicionar e retira com Remover, uma chamada por etiqueta", async ({ page }) => {
  const chamadas: { dealIds: string[]; action: { type: string; tagId: string } }[] = [];
  await page.route("**/api/leads/lote", (route) => { chamadas.push(route.request().postDataJSON()); return route.fulfill({ json: { deals: [] } }); });
  async function abrirPopup() {
    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
    await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
    const caixas = page.locator("tbody").getByRole("checkbox");
    await caixas.nth(0).check();
    await caixas.nth(1).check();
    await caixas.nth(2).check();
    await page.getByRole("combobox", { name: "Ação em lote" }).click();
    await page.getByRole("option", { name: "Editar etiquetas" }).click();
    await page.getByRole("button", { name: "Aplicar", exact: true }).click();
    const popup = page.getByRole("dialog", { name: "Editar etiquetas em lote", exact: true });
    await expect(popup).toBeVisible();
    return popup;
  }

  let popup = await abrirPopup();
  await expect(popup.getByText("As mudanças valem para os 3 negócios selecionados.")).toBeVisible();
  await expect(popup.getByRole("listitem")).toHaveCount(2);
  let aplicar = popup.getByRole("button", { name: "Aplicar etiquetas", exact: true });
  await expect(aplicar).toBeDisabled();
  // O selo gira Manter → Adicionar → Remover → Manter, como no Figma.
  await popup.getByRole("button", { name: /^Alta prioridade: Manter/ }).click();
  await expect(popup.getByRole("button", { name: /^Alta prioridade: Adicionar/ })).toBeVisible();
  await expect(popup.getByText("Adicionar aos três negócios", { exact: true })).toBeVisible();
  await expect(aplicar).toBeEnabled();
  await aplicar.click();
  await expect(popup).toHaveCount(0);
  expect(chamadas).toHaveLength(1);
  expect(chamadas[0]!.action.type).toBe("tag");

  popup = await abrirPopup();
  aplicar = popup.getByRole("button", { name: "Aplicar etiquetas", exact: true });
  await popup.getByRole("button", { name: /^Alta prioridade: Manter/ }).click();
  await popup.getByRole("button", { name: /^Alta prioridade: Adicionar/ }).click();
  await expect(popup.getByRole("button", { name: /^Alta prioridade: Remover/ })).toBeVisible();
  await expect(popup.getByText("Retirar dos três negócios", { exact: true })).toBeVisible();
  await expect(aplicar).toBeEnabled();
  await aplicar.click();
  await expect(popup).toHaveCount(0);
  expect(chamadas).toHaveLength(2);
  expect(chamadas[1]!.action.type).toBe("untag");
  expect(chamadas[1]!.action.tagId).toBe(chamadas[0]!.action.tagId);
  expect(chamadas[1]!.dealIds).toHaveLength(3);
});

test("mover etapa em lote: avançar não pede motivo; voltar pede o motivo uma vez e envia a note", async ({ request, baseURL, page }) => {
  const [entrada, proposta] = pipeline.stages as [Pipeline["stages"][number], Pipeline["stages"][number]];
  const alvo = negocios[20]!;
  const movido = await request.post(`/api/leads/${alvo.id}/etapa`, { headers: { origin: baseURL! }, data: { stageId: proposta.id } });
  expect(movido.ok()).toBe(true);
  const chamadas: { dealIds: string[]; action: { type: string; stageId: string; note?: string } }[] = [];
  await page.route("**/api/leads/lote", (route) => { chamadas.push(route.request().postDataJSON()); return route.fulfill({ json: { deals: [] } }); });
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  await page.getByRole("searchbox", { name: "Buscar negócios" }).fill(alvo.title);
  await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
  await page.locator("tbody").getByRole("checkbox").first().check();

  async function aplicarMover(etapa: string) {
    await page.getByRole("combobox", { name: "Ação em lote" }).click();
    await page.getByRole("option", { name: "Mover de etapa" }).click();
    await page.getByRole("combobox", { name: "Destino da ação" }).click();
    await page.getByRole("option", { name: etapa, exact: true }).click();
    await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  }

  // Mesma etapa (Proposta → Proposta) não é retorno: segue direto, sem motivo.
  await aplicarMover(proposta.name);
  await expect.poll(() => chamadas.length).toBe(1);
  expect(chamadas[0]!.action.note).toBeUndefined();
  await expect(page.getByRole("dialog", { name: "Retornar etapa", exact: true })).toHaveCount(0);
  // A chamada conta quando sai, antes da resposta. A barra sumir diz que o lote terminou e a tela limpou a
  // seleção; sem esperar, o check() abaixo acha a caixa ainda marcada e a resposta a desmarca em seguida.
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);

  // Proposta → Entrada volta de etapa: o motivo é pedido antes de qualquer chamada.
  await page.locator("tbody").getByRole("checkbox").first().check();
  await aplicarMover(entrada.name);
  const retorno = page.getByRole("dialog", { name: "Retornar etapa", exact: true });
  await expect(retorno).toBeVisible();
  expect(chamadas).toHaveLength(1);
  const confirmar = retorno.getByRole("button", { name: "Confirmar retorno", exact: true });
  await expect(confirmar).toBeDisabled();
  await retorno.getByRole("textbox").fill("Cliente pediu nova visita");
  await confirmar.click();
  await expect(retorno).toHaveCount(0);
  expect(chamadas).toHaveLength(2);
  expect(chamadas[1]!.action).toEqual({ type: "stage", stageId: entrada.id, note: "Cliente pediu nova visita" });
  expect(chamadas[1]!.dealIds).toEqual([alvo.id]);
});

async function abrirPopupDoLote(page: import("@playwright/test").Page, quantos: number, acao: string) {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&visao=lista`);
  await page.getByRole("button", { name: "Selecionar negócios", exact: true }).click();
  const caixas = page.locator("tbody").getByRole("checkbox");
  for (let i = 0; i < quantos; i++) await caixas.nth(i).check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: acao, exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Destino da ação" })).toHaveCount(0);
}

test("Arquivar, Duplicar e Restaurar na barra de lote abrem os pop-ups como no Figma e chamam a API", async ({ page }) => {
  const total = (esperado: number) => expect(page.locator(".lista-paginacao-info")).toHaveText(new RegExp(`de ${esperado}$`));
  const escolherSituacao = (nome: string) => page.getByRole("group", { name: "Situação" }).getByRole("button", { name: nome, exact: true }).click();
  await abrirPopupDoLote(page, 2, "Arquivar negócios");
  await total(23);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  const arquivar = page.getByRole("dialog", { name: "Arquivar 2 negócios?", exact: true });
  await expect(arquivar).toBeVisible();
  await expect(arquivar.getByText("Eles continuarão disponíveis no filtro de arquivados.")).toBeVisible();
  await expect(arquivar.getByRole("listitem")).toHaveCount(2);
  await expect(arquivar.getByRole("button", { name: "Arquivar", exact: true })).toBeEnabled();
  await arquivar.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(arquivar).toHaveCount(0);
  await expect(page.getByText("2 negócios selecionados", { exact: true })).toBeVisible();

  // Arquivar de verdade: as rotas reais tiram os dois da lista e a barra de lote some.
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  const chamadasDeArquivar: string[] = [];
  page.on("request", (r) => { if (/\/api\/leads\/[^/]+\/arquivar$/.test(new URL(r.url()).pathname)) chamadasDeArquivar.push(r.method()); });
  await arquivar.getByRole("button", { name: "Arquivar", exact: true }).click();
  await expect(arquivar).toHaveCount(0);
  await total(21);
  expect(chamadasDeArquivar).toEqual(["POST", "POST"]);
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
  const arquivados = await page.request.get(`/api/leads?${new URLSearchParams({ pipelineId: pipeline.id, status: "all", archived: "only" })}`);
  expect(arquivados.ok()).toBe(true);
  expect(((await arquivados.json()) as { deals: { id: string }[] }).deals).toHaveLength(2);

  // Duplicar vale para um negócio por vez; nome, pipeline e responsável mostram o que a API cria.
  // O modo de seleção continua ligado depois de uma ação concluída: só a seleção é limpa.
  await expect(page.getByRole("button", { name: "Cancelar seleção", exact: true })).toBeVisible();
  await page.locator("tbody").getByRole("checkbox").nth(0).check();
  await page.locator("tbody").getByRole("checkbox").nth(1).check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: "Duplicar negócio", exact: true }).click();
  await expect(page.getByRole("button", { name: "Aplicar", exact: true })).toBeDisabled();
  await page.locator("tbody").getByRole("checkbox").nth(1).uncheck();
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  const duplicar = page.getByRole("dialog", { name: "Duplicar negócio", exact: true });
  await expect(duplicar).toBeVisible();
  await expect(duplicar.getByRole("textbox", { name: "Nome" })).toHaveValue(/ \(cópia\)$/);
  await expect(duplicar.getByRole("combobox", { name: "Pipeline" })).toContainText(pipeline.name);
  await expect(duplicar.getByRole("combobox", { name: "Responsável" })).toBeVisible();
  await expect(duplicar.getByText("Atividades anteriores", { exact: true })).toBeVisible();
  await duplicar.getByRole("button", { name: "Criar cópia", exact: true }).click();
  await expect(duplicar).toHaveCount(0);
  await total(22);

  // Restaurar só existe no filtro Arquivados: na lista comum a API recusaria.
  await page.locator("tbody").getByRole("checkbox").nth(0).check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await expect(page.getByRole("option", { name: "Arquivar negócios", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Restaurar negócio", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Os dois arquivados aparecem no filtro; restaurados de verdade (um pelo lote, outro pela linha), voltam à lista.
  await escolherSituacao("Arquivados");
  await total(2);
  await page.locator("tbody").getByRole("checkbox").nth(0).check();
  await page.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: "Restaurar negócio", exact: true }).click();
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
  const restaurar = page.getByRole("dialog", { name: "Restaurar negócio", exact: true });
  await expect(restaurar.getByRole("combobox", { name: "Pipeline" })).toContainText(pipeline.name);
  await expect(restaurar.getByRole("combobox", { name: "Etapa" })).toBeVisible();
  await expect(restaurar.getByText("Arquivado", { exact: true })).toBeVisible();
  await restaurar.getByRole("button", { name: "Restaurar", exact: true }).click();
  await expect(restaurar).toHaveCount(0);
  await total(1);
  await page.getByRole("button", { name: "Cancelar seleção", exact: true }).click();
  await page.locator("tbody").getByRole("button", { name: /^Restaurar / }).click();
  await restaurar.getByRole("button", { name: "Restaurar", exact: true }).click();
  await expect(restaurar).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Nenhum lead encontrado" })).toBeVisible();
  await escolherSituacao("Em aberto");
  await total(24);
});
