import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Centro de custo por projeto (Figma 06A a 06D), de ponta a ponta: a tela lê a API real, sem dado de exemplo. O spec cria, por API, um cliente,
 * um projeto (a obra) com orçamento e o que se vincula a ele: uma cobrança, duas contas a pagar (uma paga, outra sem categoria), uma conta
 * cancelada, uma saída de estoque e um pedido de compra. Depois confere, pela tela, os Cards, a Lista (ordem, seleção e exportação do resumo),
 * o Por cliente (com os próximos vencimentos), a janela de detalhes aberta pelo endereço, o celular, o estado vazio do filtro e a permissão
 * (sem a tela, a página não existe). O conteúdo da janela de detalhes tem o spec dele.
 *
 * Dados sintéticos: o cliente, o projeto, o item, o pedido e os lançamentos levam a marca da execução no nome ou na descrição, e a limpeza
 * (e2e/support/limpeza-e2e.sql) apaga o que tem a marca; o cliente é desativado no afterAll. As contas de exemplo vêm do seed com
 * SEED_SAMPLE_TEAM=true: `financeiro.receber.e2e` (membro só com Contas a receber, sem a tela Centro de custo).
 *
 * Valores (R$): orçamento 50.000,00; cobrança 12.000,00 (a receber); conta paga de material 8.000,00; conta aberta sem categoria 1.500,00;
 * conta cancelada 999,00 (fora de tudo); saída de estoque 40 m × 12,50 = 500,00. Logo: recebido 0; a receber 12.000; pago 8.000; a pagar 1.500;
 * gasto = pago + material = 8.500; resultado = −8.500; comprometido = 8.000 + 1.500 + 500 = 10.000 (20% do orçamento).
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.241" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expectar = expect.configure({ timeout: 20_000 });
const SENHA = process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me";
const sufixo = Date.now().toString(36).toUpperCase();
const marca = () => marcaDaExecucao();
const nomeDoCliente = () => `Cliente ${marca()} CC ${sufixo} (sintético)`;
const nomeDoProjeto = () => `Projeto ${marca()} CC ${sufixo} (sintético)`;
const literal = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dia = (dias: number) => new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
const hoje = dia(0);
const competencia = hoje.slice(0, 7);

const PDF = { name: "comprovante-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };

const dados = { clienteId: "", projetoId: "", cobranca: "", paga: "", semCategoria: "", pedido: "" };

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const ok = async (resposta: Awaited<ReturnType<APIRequestContext["post"]>>, esperado: number | number[] = [200, 201]) => {
    expect([esperado].flat(), await resposta.text()).toContain(resposta.status());
    return resposta.json() as Promise<Record<string, unknown> & { id: string }>;
  };

  const cliente = await ok(await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente(), email: `cc-${sufixo.toLowerCase()}@teste.local` } }));
  dados.clienteId = ((cliente as unknown as { client: { id: string } }).client).id;

  const opcoesDasObras = (await (await request.get("/api/engenharia/obras/opcoes")).json()) as { responsaveis: { id: string; nome: string }[] };
  const obra = await ok(await request.post("/api/engenharia/obras", { headers: H, data: {
    empresa: "plugga", clienteId: dados.clienteId, nome: nomeDoProjeto(), tipo: "obra_solar", potenciaKwp: "30", responsavelId: opcoesDasObras.responsaveis[0]?.id ?? null,
    inicioEm: dia(-30), entregaPrevistaEm: dia(120),
  } }));
  dados.projetoId = obra.id;
  await ok(await request.patch(`/api/engenharia/obras/${obra.id}`, { headers: H, data: { orcamento: "50000.00" } }), 200);

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = (natureza: string, tipo: "receita" | "despesa") => opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === tipo && c.natureza === natureza && c.ativa);
  const receita = categoria("receita", "receita");
  const material = categoria("material", "despesa");
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa);
  const fornecedor = opcoes.fornecedores[0];
  expect(receita && material && conta && fornecedor, "categorias, conta corrente e fornecedor da Plugga no seed").toBeTruthy();

  const cobranca = (await ok(await request.post("/api/financeiro/cobrancas", { headers: H, data: {
    empresa: "plugga", clientId: dados.clienteId, competencia, categoriaId: receita!.id, descricao: `Entrada ${marca()} CC ${sufixo} (sintético)`, valor: "12000.00", vencimento: dia(20), ucIds: [], projetoId: obra.id,
  } }))) as unknown as Lancamento;
  dados.cobranca = cobranca.codigo;

  const novaConta = async (descricao: string, valor: string, categoriaId?: string) => (await ok(await request.post("/api/financeiro/lancamentos", { headers: H, data: {
    empresa: "plugga", fornecedorId: fornecedor!.id, ...(categoriaId ? { categoriaId } : {}), contaCorrenteId: conta!.id, descricao: `${descricao} ${marca()} CC ${sufixo} (sintético)`, valor, vencimento: dia(10), forma: "pix", projetoId: obra.id,
  } }))) as unknown as Lancamento;

  const paga = await novaConta("Material pago", "8000.00", material!.id);
  dados.paga = paga.codigo;
  await ok(await request.post(`/api/financeiro/lancamentos/${paga.id}/acoes`, { headers: H, data: { acao: "aprovar" } }));
  await ok(await request.post(`/api/financeiro/lancamentos/${paga.id}/anexos`, { headers: H, multipart: { tipo: "comprovante", arquivo: PDF } }));
  await ok(await request.post(`/api/financeiro/lancamentos/${paga.id}/acoes`, { headers: H, data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta!.id, pagoEm: hoje } }));

  const semCategoria = await novaConta("Conta aberta", "1500.00");
  dados.semCategoria = semCategoria.codigo;
  const cancelada = await novaConta("Conta em dobro", "999.00");
  await ok(await request.post(`/api/financeiro/lancamentos/${cancelada.id}/acoes`, { headers: H, data: { acao: "cancelar", motivo: "Lançada em dobro (dado sintético)" } }));

  const item = await ok(await request.post("/api/suprimentos/estoque/itens", { headers: H, data: {
    empresa: "plugga", nome: `Cabo ${marca()} CC ${sufixo} (sintético)`, categoria: "material_eletrico", unidade: "m", estoqueMinimo: "0", saldoInicial: "100", custoUnitario: "12.50",
  } }));
  await ok(await request.post("/api/suprimentos/estoque/movimentacoes", { headers: H, data: { tipo: "saida", itemId: item.id, quantidade: "40", destino: { tipo: "obra", obraId: obra.id } } }));

  const pedido = await ok(await request.post("/api/suprimentos/compras/pedidos", { headers: H, data: {
    empresa: "plugga", titulo: `Estrutura ${marca()} CC ${sufixo} (sintético)`, destino: "obra", obraId: obra.id, itens: [{ descricao: "Perfil de alumínio", quantidade: "10", unidade: "un" }], prazoEntregaDesejado: dia(30),
  } }));
  dados.pedido = String((pedido as unknown as { codigo?: string }).codigo ?? "");
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

test.afterAll(async ({ request, baseURL }) => {
  if (!dados.clienteId) return;
  const resposta = await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  expect(resposta.ok()).toBe(true);
});

const projetoDaLista = (page: Page) => page.getByRole("article", { name: new RegExp(literal(nomeDoProjeto())) });
const buscaDaExecucao = () => `/financeiro/centro-de-custo?busca=${encodeURIComponent(marca() + " CC " + sufixo)}`;

test("os Cards mostram o projeto com os números do servidor; a busca por código leva a ele e o cancelado fica fora das somas", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(buscaDaExecucao());
  await expectar(page.getByRole("heading", { name: "Centro de custo", level: 1 })).toBeVisible();

  const card = projetoDaLista(page);
  await expectar(card).toBeVisible();
  await expectar(card.getByRole("button", { name: nomeDoProjeto(), exact: true })).toBeVisible();
  await expectar(card).toContainText("Energia solar");
  await expectar(card).toContainText("− R$ 8.500");
  await expectar(card).toContainText("20% do orçamento");
  await expectar(card).toContainText("R$ 50.000");
  await expectar(card.getByRole("img", { name: /Orçamento de R\$ 50\.000: 20% comprometido, R\$ 8\.500 já saiu e R\$ 1\.500 a pagar/ })).toBeVisible();

  // A faixa do topo soma só o projeto filtrado: gasto = pago + material (a conta cancelada de R$ 999 não entra) e o orçamento consumido.
  const faixa = page.getByRole("region", { name: "Resumo dos projetos" });
  await expectar(faixa).toContainText("− R$ 8.500");
  await expectar(faixa.getByRole("img", { name: "Gasto R$ 8.500" })).toBeVisible();
  await expectar(faixa.getByRole("img", { name: /Orçamento consumido: 20%\. R\$ 10\.000 de R\$ 50\.000/ })).toBeVisible();
  await expectar(faixa).not.toContainText("999");
  await expectar(faixa).toContainText("Nenhum projeto acima");

  // A busca por código (CP-) é no servidor: a conta do projeto leva a ele, e um código que não é dele não.
  await page.goto(`/financeiro/centro-de-custo?busca=${encodeURIComponent(dados.paga)}`);
  await expectar(projetoDaLista(page)).toBeVisible();
  await page.goto("/financeiro/centro-de-custo?busca=CP-9999999");
  await expectar(page.getByText("Nenhum projeto com esses filtros")).toBeVisible();
  // O vazio não esconde a situação: dá para voltar a Todos, e "Limpar filtros" limpa a busca.
  await expectar(page.getByRole("tab", { name: "Todos" })).toBeVisible();
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page).toHaveURL(/\/financeiro\/centro-de-custo$/);
});

test("a Lista ordena por coluna, marca projetos e baixa o resumo em PDF e em CSV; o estado vai no endereço", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(buscaDaExecucao());
  await page.getByRole("tab", { name: "Lista" }).click();
  await expect(page).toHaveURL(/visao=lista/);
  const linha = page.getByRole("row").filter({ hasText: nomeDoProjeto() });
  await expectar(linha).toBeVisible();
  await expectar(linha).toContainText("− R$ 8.500");
  await expectar(linha.getByRole("img", { name: /Gasto R\$ 8\.500 e recebido R\$ 0: faltam R\$ 8\.500/ })).toBeVisible();

  await page.getByRole("button", { name: /^Resultado: ordenar/ }).click();
  await expect(page).toHaveURL(/ordenar=resultado&direcao=asc/);

  await page.getByRole("button", { name: "Selecionar projetos" }).click();
  await linha.getByRole("checkbox").check({ force: true });
  const barra = page.getByRole("region", { name: "Ações em lote" });
  await expectar(barra).toContainText("1 selecionado · − R$ 8.500");
  const pdf = page.waitForEvent("download");
  await barra.getByRole("button", { name: "Aplicar" }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/i);
  await expectar(page.getByRole("status").filter({ hasText: "exportado em PDF" })).toBeVisible();

  await barra.getByRole("combobox", { name: "Formato do arquivo" }).click();
  await page.getByRole("option", { name: "CSV" }).click();
  const csv = page.waitForEvent("download");
  await barra.getByRole("button", { name: "Aplicar" }).click();
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/i);

  await barra.getByRole("button", { name: /Limpar/ }).click();
  await expectar(barra).toBeHidden();
});

test("Por cliente abre o cliente com os projetos e os próximos vencimentos (a receber e a pagar em aberto)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(`${buscaDaExecucao()}&visao=clientes`);
  const cliente = page.locator("button[data-cliente]").filter({ hasText: nomeDoCliente() });
  await expectar(cliente).toBeVisible();
  // Sem a faixa do topo nesta visão (Figma 06C); o primeiro cliente já vem aberto.
  await expectar(page.getByRole("region", { name: "Resumo dos projetos" })).toHaveCount(0);
  await expectar(page.getByRole("region", { name: `Cliente ${nomeDoCliente()}` })).toContainText("− R$ 8.500");
  await expectar(page.getByRole("article", { name: nomeDoProjeto() })).toBeVisible();
  const vencimentos = page.getByRole("region", { name: "Próximos vencimentos" });
  await expectar(vencimentos).toContainText("R$ 12.000");
  await expectar(vencimentos).toContainText("R$ 1.500");
  await expectar(vencimentos).toContainText(nomeDoProjeto());
  await expect(page).toHaveURL(/visao=clientes/);
});

test("a janela de detalhes abre pelo endereço e fecha tirando o projeto do endereço", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(`${buscaDaExecucao()}&projeto=${dados.projetoId}`);
  const janela = page.getByRole("dialog");
  await expectar(janela).toBeVisible();
  await janela.getByRole("button", { name: /Fechar/ }).first().click();
  await expectar(janela).toBeHidden();
  await expect(page).not.toHaveURL(/projeto=/);
  // O olho do card abre a mesma janela.
  await projetoDaLista(page).getByRole("button", { name: /Ver os detalhes/ }).click();
  await expect(page).toHaveURL(new RegExp(`projeto=${dados.projetoId}`));
  await expectar(page.getByRole("dialog")).toBeVisible();
});

test("no celular as três visões cabem na tela, sem rolagem lateral", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bloquearTerceiros(page);
  for (const visao of ["cards", "lista", "clientes"]) {
    await page.goto(`${buscaDaExecucao()}&visao=${visao}`);
    await expectar(page.getByRole("heading", { name: "Centro de custo", level: 1 })).toBeVisible();
    await expectar(page.getByText(nomeDoProjeto()).first().or(page.getByText(nomeDoCliente()).first())).toBeVisible();
    const largura = await page.evaluate(() => ({ pagina: document.documentElement.scrollWidth, janela: window.innerWidth }));
    expect(largura.pagina, `visão ${visao}`).toBeLessThanOrEqual(largura.janela);
  }
});

test("sem a tela Centro de custo, a página não abre e a API recusa", async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "203.0.113.242" } });
  const pagina = await contexto.newPage();
  try {
    await bloquearTerceiros(pagina);
    const entrou = await pagina.request.post("/api/auth/login", { headers: { origin: new URL(baseURL!).origin }, data: { email: "financeiro.receber.e2e@plugga.local", password: SENHA } });
    expect(entrou.ok(), "login de financeiro.receber.e2e (precisa de SEED_SAMPLE_TEAM=true no seed)").toBeTruthy();
    await pagina.goto("/financeiro/centro-de-custo");
    await expect(pagina).not.toHaveURL(/centro-de-custo/, { timeout: 15_000 });
    await expect(pagina.getByRole("heading", { name: "Centro de custo", level: 1 })).toHaveCount(0);
    const detalhe = await pagina.request.get(`/api/financeiro/centro-de-custo/${dados.projetoId}`);
    expect(detalhe.status()).toBe(403);
  } finally {
    await contexto.close();
  }
});
