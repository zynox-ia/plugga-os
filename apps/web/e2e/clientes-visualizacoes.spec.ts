import { expect, test, type Page } from "@playwright/test";
import type { CreateClientResponse } from "@plugga/shared";

// IP sintético próprio: as criações pela API não dividem o balde de throttle com a suíte paralela (429 na CI 45233111029).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.243" } });

// Com fullyParallel o worker roda o beforeAll de novo quando volta a este arquivo, sem reavaliar o
// módulo: prefixo e ids são de cada rodada, senão a busca soma os clientes da rodada anterior.
// Telefones únicos por execução; o sufixo identifica os desta rodada.
let sufixoDoTelefone = "";
let prefixo = "";
const ids: string[] = [];

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  sufixoDoTelefone = String(Date.now()).slice(-7);
  prefixo = `Carteira E2E ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  ids.length = 0;
  for (let i = 0; i < 8; i++) {
    const resposta = await request.post("/api/clientes", { headers: { origin: baseURL! }, data: {
      personType: i < 2 ? "pf" : "pj", name: `${prefixo} ${i + 1}`,
      email: `carteira-${Date.now()}-${i}@teste.local`, phone: `119${sufixoDoTelefone}${i}`, city: "Cidade Sintética", state: "SP",
    } });
    expect(resposta.ok(), await resposta.text()).toBe(true);
    ids.push((await resposta.json() as CreateClientResponse).client.id);
  }
});

test.afterAll(async ({ request, baseURL }) => {
  for (const id of ids) {
    const resposta = await request.post(`/api/clientes/${id}/inactivate`, { headers: { origin: baseURL! }, data: {} });
    expect(resposta.ok()).toBe(true);
  }
});

const nomeDe = (n: number) => `${prefixo} ${n}`;
const linhasDaTabela = (page: Page) => page.getByRole("table", { name: "Clientes cadastrados" }).locator("tbody tr");
const abrirLista = async (page: Page) => { await page.getByRole("tab", { name: "Lista", exact: true }).click(); };
const confirmarInativacao = async (page: Page, nome: string) => {
  const popup = page.getByRole("dialog", { name: `Inativar ${nome}?`, exact: true });
  await expect(popup).toBeVisible();
  await popup.getByRole("button", { name: "Inativar", exact: true }).click();
};
const abrirMenu = async (page: Page, nome: string) => {
  await page.getByRole("button", { name: `Ações de ${nome}`, exact: true }).click();
  return page.getByRole("menu", { name: `Ações de ${nome}`, exact: true });
};

test("cards mostram avatar de ícone, tipo e cidade; o modal de filtros acompanha cards e lista", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  const cards = page.getByRole("tabpanel", { name: "Cards", exact: true });
  await expect(cards.getByRole("article")).toHaveCount(6);
  await expect(cards.locator("dl > div:first-child dt")).toHaveText(Array(6).fill("Telefone de contato"));
  const primeiro = cards.getByRole("article").first();
  await expect(primeiro.locator("[data-avatar-cliente] svg")).toBeVisible();
  await expect(primeiro.locator("[data-avatar-cliente]")).toHaveText("");
  await expect(primeiro).toContainText("Pessoa física · Cidade Sintética/SP");
  await expect(page.getByText("Dados fictícios para aprovação do layout")).toHaveCount(0);
  await expect(cards.locator("[data-total-clientes]")).toHaveText("8 clientes");
  await page.getByRole("button", { name: /^Filtros de clientes/ }).click();
  const filtros = page.getByRole("dialog", { name: "Filtros de clientes", exact: true });
  await filtros.getByRole("combobox", { name: "Cadastro", exact: true }).click();
  await page.getByRole("option", { name: "Pessoa física", exact: true }).click();
  await filtros.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(filtros).toHaveCount(0);
  await expect(cards.getByRole("article")).toHaveCount(2);
  const pessoaFisica = cards.getByRole("article").first();
  await expect(pessoaFisica.locator("dl dt")).toHaveText(["Telefone de contato", "Tipo de cadastro"]);
  await expect(pessoaFisica.locator("dl dd").first()).toHaveText(new RegExp(`\\(11\\).*${sufixoDoTelefone.slice(-3)}[01]$`));
  await expect(page.getByRole("button", { name: /^Filtros de clientes/ })).toContainText("Pessoa física");
  await abrirLista(page);
  await expect(linhasDaTabela(page)).toHaveCount(2);
  await expect(page.getByRole("navigation", { name: "Paginação da lista de clientes" })).toContainText("Mostrando 1–2 de 2");
});

test("filtros por cidade e responsável combinam, limpam e o menu devolve o foco", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await page.getByRole("button", { name: /^Filtros de clientes/ }).click();
  const filtros = page.getByRole("dialog", { name: "Filtros de clientes", exact: true });
  const cidade = filtros.getByRole("combobox", { name: "Cidade", exact: true });
  await cidade.click();
  const menu = page.getByRole("listbox", { name: "Cidade", exact: true });
  await expect(menu.getByRole("option", { selected: true })).toBeFocused();
  await expect(menu.getByRole("option", { name: "Cidade Sintética", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cidade).toBeFocused();
  await expect(filtros).toBeVisible();
  await cidade.click();
  await page.getByRole("option", { name: "Cidade Sintética", exact: true }).click();
  await filtros.getByRole("combobox", { name: "Situação", exact: true }).click();
  await page.getByRole("option", { name: "Inativo", exact: true }).click();
  await filtros.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(page.getByText("Nenhum cliente encontrado para a busca.")).toBeVisible();
  await page.getByRole("button", { name: /^Filtros de clientes/ }).click();
  await page.getByRole("dialog", { name: "Filtros de clientes", exact: true }).getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await page.getByRole("button", { name: "Aplicar filtros", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Cards", exact: true }).getByRole("article")).toHaveCount(6);
});

test("busca e situação consultam o cadastro e mantêm a lista selecionada", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  await page.getByLabel("Buscar cliente", { exact: true }).fill(nomeDe(1));
  await page.getByRole("button", { name: "Buscar clientes", exact: true }).click();
  await expect(linhasDaTabela(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Inativos", exact: true }).click();
  await expect(page.getByText("Nenhum cliente encontrado para a busca.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Lista", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await expect(page.getByLabel("Buscar cliente", { exact: true })).toHaveValue("");
});

test("o menu da linha alterna a situação, persiste e funciona pelo teclado", async ({ page, request }) => {
  const nome = nomeDe(1);
  await page.goto(`/clientes?q=${encodeURIComponent(nome)}`);
  await abrirLista(page);
  const linha = linhasDaTabela(page).first();
  await expect(linha).toContainText("Ativo");
  await (await abrirMenu(page, nome)).getByRole("menuitem", { name: "Inativar cliente", exact: true }).click();
  await confirmarInativacao(page, nome);
  await expect(linha).toContainText("Inativo");
  expect((await (await request.get(`/api/clientes/${ids[0]}`)).json()).active).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await abrirLista(page);
  await expect(linhasDaTabela(page).first()).toContainText("Inativo");
  await page.getByRole("button", { name: `Ações de ${nome}`, exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Ativar cliente", exact: true }).press("Enter");
  await expect(linhasDaTabela(page).first()).toContainText("Ativo");
});

test("o menu bloqueia a linha durante o envio e mantém a situação quando há erro", async ({ page }) => {
  const nome = nomeDe(2);
  let liberar!: () => void;
  const respostaPendente = new Promise<void>((resolve) => { liberar = resolve; });
  let chamadas = 0;
  await page.route(`**/api/clientes/${ids[1]}/inactivate`, async (rota) => {
    chamadas++;
    await respostaPendente;
    await rota.fulfill({ status: 500, json: { message: "Falha sintética ao salvar situação." } });
  });
  await page.goto(`/clientes?q=${encodeURIComponent(nome)}`);
  await abrirLista(page);
  const gatilho = page.getByRole("button", { name: `Ações de ${nome}`, exact: true });
  try {
    await (await abrirMenu(page, nome)).getByRole("menuitem", { name: "Inativar cliente", exact: true }).click();
    await confirmarInativacao(page, nome);
    await expect(gatilho).toBeDisabled();
    await expect.poll(() => chamadas).toBe(1);
  } finally { liberar(); }
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Falha sintética ao salvar situação.");
  await expect(gatilho).toBeEnabled();
  await expect(linhasDaTabela(page).first()).toContainText("Ativo");
});

test("inativar com o filtro de ativos tira a linha da lista sem abrir a ficha", async ({ page, request, baseURL }) => {
  const nome = nomeDe(3);
  await page.goto(`/clientes?q=${encodeURIComponent(nome)}&active=true`);
  await abrirLista(page);
  await expect(page.getByRole("button", { name: "Ativos", exact: true })).toHaveAttribute("aria-pressed", "true");
  await (await abrirMenu(page, nome)).getByRole("menuitem", { name: "Inativar cliente", exact: true }).click();
  await confirmarInativacao(page, nome);
  await expect(page.getByText("Nenhum cliente encontrado para a busca.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await (await request.get(`/api/clientes/${ids[2]}`)).json()).active).toBe(false);
  const restauracao = await request.post(`/api/clientes/${ids[2]}/activate`, { headers: { origin: baseURL! }, data: {} });
  expect(restauracao.ok()).toBe(true);
});

test("lista pagina seis clientes e preserva página e visualização ao abrir a ficha", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  const paginacao = page.getByRole("navigation", { name: "Paginação da lista de clientes" });
  await expect(linhasDaTabela(page)).toHaveCount(6);
  await expect(paginacao).toContainText("Mostrando 1–6 de 8");
  await expect(paginacao).toContainText("1 de 2");
  await paginacao.getByRole("button", { name: "Próxima página", exact: true }).click();
  await expect(linhasDaTabela(page)).toHaveCount(2);
  await expect(paginacao).toContainText("Mostrando 7–8 de 8");
  await linhasDaTabela(page).first().getByRole("button", { name: /^Ver ficha de/ }).click();
  await expect(page.getByRole("dialog", { name: /^Ficha de/ })).toBeVisible();
  await page.getByRole("button", { name: "Fechar ficha", exact: true }).click();
  await expect(paginacao).toContainText("Mostrando 7–8 de 8");
  await expect(page.getByRole("tab", { name: "Lista", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("lista seleciona clientes entre páginas, aplica em lote e exporta", async ({ page, request, baseURL }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  const painel = page.getByRole("tabpanel", { name: "Lista", exact: true });
  const barra = page.getByRole("region", { name: "Clientes selecionados", exact: true });
  await expect(painel.getByRole("heading", { name: /^8 clientes$/ })).toBeVisible();
  await painel.getByRole("button", { name: "Selecionar clientes", exact: true }).click();
  await painel.getByRole("checkbox", { name: "Selecionar todos os clientes visíveis", exact: true }).check();
  await expect(barra).toContainText("6 clientes selecionados");
  await painel.getByRole("button", { name: "Próxima página", exact: true }).click();
  await painel.getByRole("checkbox", { name: "Selecionar todos os clientes visíveis", exact: true }).check();
  await expect(barra).toContainText("8 clientes selecionados");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const [download] = await Promise.all([page.waitForEvent("download"), barra.getByRole("button", { name: "Exportar", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("clientes.csv");
  await barra.getByRole("button", { name: "Limpar seleção", exact: true }).click();
  await expect(barra).toHaveCount(0);
  await expect(painel.getByRole("button", { name: "Cancelar seleção", exact: true })).toBeFocused();
  await painel.getByRole("checkbox", { name: `Selecionar ${nomeDe(7)}`, exact: true }).check();
  await painel.getByRole("checkbox", { name: `Selecionar ${nomeDe(8)}`, exact: true }).check();
  await expect(barra).toContainText("2 clientes selecionados");
  await barra.getByRole("button", { name: "Aplicar", exact: true }).click();
  await confirmarInativacao(page, "2 clientes");
  await expect(barra).toHaveCount(0);
  for (const indice of [6, 7]) {
    await expect.poll(async () => (await (await request.get(`/api/clientes/${ids[indice]}`)).json()).active).toBe(false);
    const restauracao = await request.post(`/api/clientes/${ids[indice]}/activate`, { headers: { origin: baseURL! }, data: {} });
    expect(restauracao.ok()).toBe(true);
  }
  await painel.getByRole("button", { name: "Cancelar seleção", exact: true }).click();
  await expect(painel.getByRole("checkbox")).toHaveCount(0);
});

test("lista ordena clientes sem alterar a seleção ou abrir a ficha", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  await page.getByRole("button", { name: "Selecionar clientes", exact: true }).click();
  await page.getByRole("checkbox", { name: `Selecionar ${nomeDe(1)}`, exact: true }).check();
  await page.getByRole("columnheader", { name: "Cliente", exact: true }).getByRole("button").click();
  await expect(page.getByRole("columnheader", { name: "Cliente", exact: true })).toHaveAttribute("aria-sort", "descending");
  await expect(linhasDaTabela(page).first()).toContainText(nomeDe(8));
  await expect(linhasDaTabela(page).first().locator("[data-avatar-cliente] svg")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Clientes selecionados", exact: true })).toContainText("1 cliente selecionado");
  await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: `Selecionar ${nomeDe(1)}`, exact: true })).toBeChecked();
});

test("o menu da linha abre sem cortar nem abrir a ficha e devolve o foco", async ({ page, request, baseURL }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  await page.getByRole("button", { name: "Próxima página", exact: true }).click();
  const linha = linhasDaTabela(page).last();
  const avatar = linha.locator("[data-avatar-cliente]");
  await expect(avatar).toHaveText("");
  expect(await avatar.evaluate((elemento) => parseFloat(getComputedStyle(elemento).borderRadius) < elemento.getBoundingClientRect().width / 2)).toBe(true);
  const nome = nomeDe(7);
  const gatilho = page.getByRole("button", { name: `Ações de ${nome}`, exact: true });
  const menu = await abrirMenu(page, nome);
  await expect(menu).toBeVisible();
  const limitesMenu = (await menu.boundingBox())!;
  expect(limitesMenu.y).toBeGreaterThanOrEqual(0);
  expect(limitesMenu.y + limitesMenu.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Ver ficha", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Inativar cliente", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(gatilho).toBeFocused();
  await gatilho.click();
  await menu.getByRole("menuitem", { name: "Ver ficha", exact: true }).click();
  const ficha = page.getByRole("dialog", { name: `Ficha de ${nome}`, exact: true });
  await expect(ficha).toBeVisible();
  await expect.poll(() => ficha.evaluate((elemento) => elemento.contains(document.activeElement))).toBe(true);
  await page.getByRole("button", { name: "Fechar ficha", exact: true }).click();
  await expect(gatilho).toBeFocused();
  expect((await request.get(`/api/clientes/${ids[6]}`)).ok()).toBe(true);
  void baseURL;
});

test("lista mantém o respiro das linhas e cabe na tela sem rolar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  await expect(linhasDaTabela(page)).toHaveCount(6);
  const linha = (await linhasDaTabela(page).first().boundingBox())!;
  expect(linha.height).toBeGreaterThanOrEqual(68);
  expect(linha.height).toBeLessThanOrEqual(70);
  const regiao = page.getByRole("region", { name: "Clientes cadastrados", exact: true });
  await expect.poll(() => regiao.evaluate((elemento) => elemento.scrollHeight - elemento.clientHeight)).toBeLessThanOrEqual(1);
});

test("painel e paginação cabem na tela com o rodapé padrão do Agent", async ({ page }) => {
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeVisible();
  await abrirLista(page);
  for (const tamanho of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(tamanho);
    const paginacao = page.getByRole("navigation", { name: "Paginação da lista de clientes" });
    const agente = page.getByRole("button", { name: "Agent", exact: true });
    await expect(agente).toBeVisible();
    await expect(paginacao).toBeVisible();
    const fimDaPaginacao = async () => { const limites = (await paginacao.boundingBox())!; return limites.y + limites.height; };
    await expect.poll(fimDaPaginacao).toBeLessThanOrEqual(tamanho.height);
    const rodape = (await agente.locator("..").boundingBox())!;
    expect(await fimDaPaginacao()).toBeLessThanOrEqual(rodape.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Agent", exact: true })).toBeVisible();
});

test("fechar a ficha vale na hora, mesmo com o servidor lento: não reabre, atualizar não a traz de volta e Voltar traz", async ({ page }) => {
  // Aqui a animação de saída conta: o modal reaparecia quando a lista demorava mais que ela.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/clientes?q=${encodeURIComponent(prefixo)}`);
  await abrirLista(page);
  await linhasDaTabela(page).first().getByRole("button", { name: /^Ver ficha de/ }).click();
  const ficha = page.getByRole("dialog", { name: /^Ficha de/ });
  await expect(ficha).toBeVisible();
  await expect(page).toHaveURL(/cliente=/);
  await page.route(/\/clientes\?.*_rsc=/, async (rota) => { await new Promise((ok) => setTimeout(ok, 4_000)); await rota.continue().catch(() => undefined); });
  await page.getByRole("button", { name: "Fechar ficha", exact: true }).click();
  await expect(ficha).toHaveCount(0, { timeout: 1_500 });
  expect(page.url()).not.toContain("cliente=");
  // Passa do ponto em que o modal voltava (0,5 s depois da saída).
  await page.waitForTimeout(1_200);
  await expect(ficha).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.goBack();
  await expect(ficha).toBeVisible();
  await page.getByRole("button", { name: "Fechar ficha", exact: true }).click();
  await expect(ficha).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Clientes", exact: true })).toBeVisible();
  await expect(ficha).toHaveCount(0);
});
