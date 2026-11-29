import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Centro de custo por projeto (PLU-362, F6), de ponta a ponta: a tela lê a API real, sem dado de exemplo. O spec cria, por API, um cliente,
 * um projeto (a obra) com orçamento e o que se vincula a ele: uma cobrança, duas contas a pagar (uma paga, outra sem categoria), uma conta
 * cancelada, uma saída de estoque e um pedido de compra. Depois confere, pela tela, a lista em cards com os números do servidor, a ficha em
 * modal (Visão geral e as abas), a página inteira, o estado vazio do filtro e a permissão (sem a tela, a página não existe).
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

test("a lista em cards mostra o projeto com os números do servidor, e a busca por código leva ao projeto", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/centro-de-custo?busca=${encodeURIComponent(marca() + " CC " + sufixo)}`);
  await expectar(page.getByRole("heading", { name: "Centro de custo", level: 1 })).toBeVisible();

  const card = page.getByRole("article", { name: new RegExp(literal(nomeDoProjeto())) });
  await expectar(card).toBeVisible();
  // O título do card é o cliente; o projeto vai no nome acessível.
  await expectar(card.getByRole("heading", { level: 3 })).toHaveText(nomeDoCliente());
  await expectar(card).toContainText("R$ 0,00");
  await expectar(card).toContainText("+ R$ 12.000,00 a receber");
  await expectar(card).toContainText("R$ 8.500,00");
  await expectar(card).toContainText("+ R$ 1.500,00 a pagar");
  await expectar(card).toContainText("20% consumido");

  // Os cartões do topo somam só o projeto filtrado.
  const resumo = page.getByRole("group", { name: "Resumo dos projetos mostrados" });
  await expectar(resumo).toContainText("− R$ 8.500,00");
  await expectar(resumo).toContainText("+ R$ 12.000 a receber");

  // A busca por código (CP-) é no servidor: a conta da obra leva a ela, e um código que não é dela não.
  await page.goto(`/financeiro/centro-de-custo?busca=${encodeURIComponent(dados.paga)}`);
  await expectar(page.getByRole("article", { name: new RegExp(literal(nomeDoProjeto())) })).toBeVisible();
  await page.goto("/financeiro/centro-de-custo?busca=CP-9999999");
  await expectar(page.getByText("Nenhum projeto com esses filtros")).toBeVisible();
  await expectar(page.getByRole("button", { name: "Limpar filtros" })).toBeVisible();
});

test("a ficha em modal lê o detalhe: visão geral, entradas, saídas por grupo, material e compras", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/centro-de-custo?projeto=${dados.projetoId}`);
  const ficha = page.getByRole("dialog", { name: `Centro de custo de ${nomeDoProjeto()}` });
  await expectar(ficha).toBeVisible();

  // Visão geral: o resumo do servidor.
  await expectar(ficha.getByRole("tab", { name: /^Visão geral/ })).toHaveAttribute("aria-selected", "true");
  const resumo = ficha.getByRole("group", { name: `Resumo do centro de custo de ${nomeDoProjeto()}` });
  await expectar(resumo).toContainText("− R$ 8.500,00");
  await expectar(resumo).toContainText("20%");
  await expectar(ficha.getByRole("region", { name: "Dados do projeto" })).toContainText("R$ 50.000,00");

  // Entradas: a cobrança a receber.
  await ficha.getByRole("tab", { name: /^Entradas/ }).click();
  await expectar(ficha.getByText(dados.cobranca)).toBeVisible();
  await expectar(ficha.getByText(/A receber · vence/)).toBeVisible();

  // Saídas: os grupos do servidor (Material, A classificar), a conta cancelada fora dos totais, sem "Frete".
  await ficha.getByRole("tab", { name: /^Saídas/ }).click();
  const grupos = ficha.getByRole("list", { name: "Para onde foi o dinheiro" });
  await expectar(grupos).toContainText("Material e equipamentos");
  await expectar(grupos).toContainText("A classificar");
  await expectar(ficha).not.toContainText("Frete");
  await expectar(ficha.getByText(dados.paga)).toBeVisible();
  await expectar(ficha.getByText(dados.semCategoria)).toBeVisible();
  await expectar(ficha.getByText("Cancelada · fora dos totais")).toBeVisible();

  // Material: a saída de estoque, pelo custo médio do dia (40 m × R$ 12,50).
  await ficha.getByRole("tab", { name: /^Material do estoque/ }).click();
  await expectar(ficha.getByText(`Cabo ${marca()} CC ${sufixo} (sintético)`)).toBeVisible();
  await expectar(ficha.getByRole("region", { name: /Material do estoque/ }).or(ficha.locator("#material"))).toContainText("R$ 500,00");

  // Compras: o pedido do projeto, ainda sem conta a pagar.
  await ficha.getByRole("tab", { name: /^Compras/ }).click();
  await expectar(ficha.getByText(`Estrutura ${marca()} CC ${sufixo} (sintético)`)).toBeVisible();
  await expectar(ficha.getByText("ainda sem conta a pagar")).toBeVisible();

  await ficha.getByRole("button", { name: "Fechar" }).click();
  await expectar(ficha).toBeHidden();
});

test("a página inteira do projeto lê o detalhe; um id que não existe é 404", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/centro-de-custo/${dados.projetoId}`);
  await expectar(page.getByRole("heading", { name: nomeDoProjeto(), level: 1 })).toBeVisible();
  for (const secao of ["Entradas", "Saídas", "Material do estoque", "Compras do projeto"]) await expectar(page.getByRole("heading", { name: secao, level: 2 })).toBeVisible();

  const inexistente = await page.goto("/financeiro/centro-de-custo/00000000-0000-4000-8000-0000000000ff");
  expect(inexistente?.status()).toBe(404);
  const semId = await page.goto("/financeiro/centro-de-custo/usina-solar");
  expect(semId?.status()).toBe(404);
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
