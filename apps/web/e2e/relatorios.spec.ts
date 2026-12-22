import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { listarRelatoriosSalvosRespostaSchema, type Lancamento, type ModeloDeRelatorio, type OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Relatórios do Financeiro (Figma 07A a 07C), de ponta a ponta: a página lê a API real, sem dado de exemplo. O spec cria, por API, o que cada modelo
 * precisa para ter o que desenhar (um cliente, um projeto, uma cobrança em aberto, contas a pagar de material e de imposto pagas hoje e uma em aberto),
 * cria um relatório de CADA um dos 8 modelos e confere, pela tela, que o card de cada modelo desenha o gráfico próprio (barras, anel, ranking, colunas
 * semanais, colunas por faixa e linha) e não o estado vazio. Depois confere a Lista (ordem, seleção, exportação em lote em .zip e em arquivo único), a busca e
 * a empresa no endereço, a paginação, o menu "…" (ver, editar, duplicar, exportar, excluir), o relatório aberto por `?relatorio=<id>`, o estado vazio do
 * filtro e o celular. O conteúdo das janelas tem o spec delas.
 *
 * Dados sintéticos: o cliente, o projeto, as contas e os relatórios levam a marca da execução no nome ou na descrição; o `afterAll` apaga os relatórios e
 * desativa o cliente, e a limpeza geral (e2e/support/limpeza-e2e.sql) apaga o que tem a marca.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.242" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expectar = expect.configure({ timeout: 20_000 });
const sufixo = Date.now().toString(36).toUpperCase();
const marca = () => marcaDaExecucao();
const chave = () => `${marca()} B ${sufixo}`;
const dia = (dias: number) => new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
const hoje = dia(0);

const PDF = { name: "comprovante-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% comprovante sintetico", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };

/** Um relatório de cada modelo e a forma do gráfico que o card dele desenha. */
const MODELOS: { modelo: ModeloDeRelatorio; titulo: string; grafico: string; filtros: Record<string, unknown> }[] = [
  { modelo: "categorias", titulo: "Entradas e saídas por categoria", grafico: "barras", filtros: { base: "vencimento" } },
  { modelo: "impostos", titulo: "Impostos por modalidade", grafico: "anel", filtros: {} },
  { modelo: "fornecedor", titulo: "Saídas por fornecedor", grafico: "ranking", filtros: { base: "vencimento" } },
  { modelo: "cliente", titulo: "Entradas por cliente", grafico: "ranking", filtros: { base: "vencimento" } },
  { modelo: "projeto", titulo: "Por projeto", grafico: "barras", filtros: { base: "vencimento" } },
  { modelo: "fluxo", titulo: "Fluxo de caixa realizado", grafico: "semanas", filtros: {} },
  { modelo: "abertas", titulo: "Contas em aberto e vencidas", grafico: "faixas", filtros: {} },
  { modelo: "comparativo", titulo: "Comparativo mês a mês", grafico: "meses", filtros: { base: "vencimento" } },
];
const nomeDe = (modelo: ModeloDeRelatorio) => `${modelo} ${chave()} (sintético)`;
const ids: Record<string, string> = {};
const dados = { clienteId: "" };

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const ok = async (resposta: Awaited<ReturnType<APIRequestContext["post"]>>, esperado: number | number[] = [200, 201]) => {
    expect([esperado].flat(), await resposta.text()).toContain(resposta.status());
    return resposta.json() as Promise<Record<string, unknown> & { id: string }>;
  };

  const cliente = await ok(await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: `Cliente ${chave()} (sintético)`, email: `rel-${sufixo.toLowerCase()}@teste.local` } }));
  dados.clienteId = (cliente as unknown as { client: { id: string } }).client.id;
  const opcoesDasObras = (await (await request.get("/api/engenharia/obras/opcoes")).json()) as { responsaveis: { id: string }[] };
  const obra = await ok(await request.post("/api/engenharia/obras", { headers: H, data: {
    empresa: "plugga", clienteId: dados.clienteId, nome: `Projeto ${chave()} (sintético)`, tipo: "obra_solar", potenciaKwp: "30", responsavelId: opcoesDasObras.responsaveis[0]?.id ?? null,
    inicioEm: dia(-30), entregaPrevistaEm: dia(120),
  } }));

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = (natureza: string, tipo: "receita" | "despesa") => opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === tipo && c.natureza === natureza && c.ativa);
  const receita = categoria("receita", "receita");
  const material = categoria("material", "despesa");
  const imposto = categoria("imposto", "despesa");
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa);
  const fornecedor = opcoes.fornecedores[0];
  expect(receita && material && imposto && conta && fornecedor, "categorias de receita, material e imposto, conta corrente e fornecedor da Plugga no seed").toBeTruthy();

  await ok(await request.post("/api/financeiro/cobrancas", { headers: H, data: {
    empresa: "plugga", clientId: dados.clienteId, competencia: hoje.slice(0, 7), categoriaId: receita!.id, descricao: `Entrada ${chave()} (sintético)`, valor: "12000.00", vencimento: dia(20), ucIds: [], projetoId: obra.id,
  } }));
  const conta_ = async (descricao: string, valor: string, categoriaId: string, vencimento: string, pagar: boolean) => {
    const c = (await ok(await request.post("/api/financeiro/lancamentos", { headers: H, data: {
      empresa: "plugga", fornecedorId: fornecedor!.id, categoriaId, contaCorrenteId: conta!.id, descricao: `${descricao} ${chave()} (sintético)`, valor, vencimento, forma: "pix", projetoId: obra.id,
    } }))) as unknown as Lancamento;
    if (!pagar) return;
    await ok(await request.post(`/api/financeiro/lancamentos/${c.id}/acoes`, { headers: H, data: { acao: "aprovar" } }));
    await ok(await request.post(`/api/financeiro/lancamentos/${c.id}/anexos`, { headers: H, multipart: { tipo: "comprovante", arquivo: PDF } }));
    await ok(await request.post(`/api/financeiro/lancamentos/${c.id}/acoes`, { headers: H, data: { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: conta!.id, pagoEm: hoje } }));
  };
  await conta_("Material pago", "8000.00", material!.id, dia(5), true);
  await conta_("Imposto pago", "1500.00", imposto!.id, dia(5), true);
  await conta_("Material aberto", "700.00", material!.id, dia(10), false);

  // Um relatório de cada modelo, no período que pega o vencimento e o pagamento de hoje.
  for (const { modelo, filtros } of MODELOS) {
    const criado = await ok(await request.post("/api/financeiro/relatorios/salvos", { headers: H, data: {
      especie: "relatorio", nome: nomeDe(modelo), modelo, filtros: { empresa: ["plugga"], ...filtros }, periodo: { de: dia(-60), ate: dia(60) },
    } }));
    ids[modelo] = criado.id;
  }
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

test.afterAll(async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const lista = await request.get("/api/financeiro/relatorios/salvos?especie=relatorio");
  if (lista.ok()) {
    for (const { relatorio } of listarRelatoriosSalvosRespostaSchema.parse(await lista.json()).itens) {
      if (relatorio.nome.includes(sufixo)) await request.delete(`/api/financeiro/relatorios/salvos/${relatorio.id}`, { headers: { origin } });
    }
  }
  if (dados.clienteId) await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin }, data: {} });
});

const enderecoDaExecucao = (extra = "") => `/financeiro/relatorios?busca=${encodeURIComponent(chave())}${extra}`;
const card = (page: Page, modelo: ModeloDeRelatorio) => page.getByRole("article", { name: new RegExp(`^${nomeDe(modelo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, `) });
const linha = (page: Page, modelo: ModeloDeRelatorio) => page.locator(`[role="row"][data-relatorio="${ids[modelo]}"]`);

async function abrir(page: Page, caminho: string, largura = 1440) {
  await page.setViewportSize({ width: largura, height: largura < 700 ? 844 : 900 });
  await bloquearTerceiros(page);
  await page.goto(caminho);
  await expectar(page.getByRole("heading", { name: "Relatórios", level: 1 })).toBeVisible();
}

test("cada modelo desenha o gráfico dele no card, com dados reais, e não o estado vazio", async ({ page }) => {
  await abrir(page, enderecoDaExecucao());
  await expectar(page.getByRole("heading", { name: "8 relatórios", level: 2 })).toBeVisible();
  // Seis cards na primeira página e dois na segunda (do mais recente ao mais antigo: os seis últimos criados e depois os dois primeiros).
  await expect(page.getByRole("article")).toHaveCount(6);
  await expectar(page.getByRole("status").filter({ hasText: "Mostrando 1–6 de 8" })).toBeVisible();
  const verificar = async (modelo: (typeof MODELOS)[number]) => {
    const c = card(page, modelo.modelo);
    await expectar(c).toBeVisible();
    await expectar(c.locator(`[data-grafico="${modelo.grafico}"]`)).toBeVisible();
    await expect(c.locator('[data-grafico="vazia"]')).toHaveCount(0);
    await expectar(c).toContainText(modelo.titulo);
    await expect(c.getByRole("img").first()).toHaveAccessibleName(/\S/);
  };
  for (const m of MODELOS.slice(2)) await verificar(m);
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(page.getByRole("article")).toHaveCount(2);
  for (const m of MODELOS.slice(0, 2)) await verificar(m);
  // Recarregar guarda a página no endereço.
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(2);
  await expectar(page.getByRole("status").filter({ hasText: "Mostrando 7–8 de 8" })).toBeVisible();
});

/** A classe de um CSS module: "…__nome" no servidor de desenvolvimento e "…_nome__hash" no build de produção. */
const daClasse = (nome: string, antes = "", depois = "") => `${antes}[class*="__${nome}"]${depois}, ${antes}[class*="_${nome}__"]${depois}`;

test("o total é o mesmo no card, no resumo da API e no detalhe, em todos os modelos", async ({ page, request }) => {
  test.setTimeout(180_000);
  const lista = listarRelatoriosSalvosRespostaSchema.parse(await (await request.get("/api/financeiro/relatorios/salvos?especie=relatorio")).json());
  const resumoDe = (modelo: ModeloDeRelatorio) => lista.itens.find((i) => i.relatorio.id === ids[modelo])!.resumo!;
  /** "− R$ 1.234,50" em centavos, com o sinal. */
  const centavosDoTexto = (texto: string) => {
    const m = /R\$\s*([\d.]+)(?:,(\d{2}))?/.exec(texto);
    if (!m) throw new Error(`sem valor em reais: ${texto}`);
    const valor = Number(m[1]!.replaceAll(".", "")) * 100 + Number(m[2] ?? 0);
    return /^\s*[−-]/.test(texto) ? -valor : valor;
  };
  const centavos = (decimal: string) => Math.round(Number(decimal) * 100);
  const emReaisInteiros = (valor: number) => Math.sign(valor) * Math.round(Math.abs(valor) / 100) * 100;
  /** O número grande que o card deve escrever, a partir do resumo. */
  const principalDoResumo = (modelo: ModeloDeRelatorio) => {
    const r = resumoDe(modelo);
    if (r.entradas && r.saidas) return modelo === "abertas" ? centavos(r.entradas.total) + centavos(r.saidas.total) : centavos(r.saldo!);
    return centavos((r.entradas ?? r.saidas)!.total);
  };

  // O card: o número grande e, nas barras, o total de cada lado são os do resumo (nunca a soma do que o gráfico desenha).
  await abrir(page, enderecoDaExecucao());
  for (const [pagina, modelos] of [[1, MODELOS.slice(2)], [2, MODELOS.slice(0, 2)]] as const) {
    if (pagina === 2) await page.getByRole("button", { name: "Próxima página" }).click();
    for (const { modelo, grafico } of modelos) {
      const c = card(page, modelo);
      await expectar(c).toBeVisible();
      expect(centavosDoTexto(await c.locator(daClasse("valor", "", " > strong")).innerText()), `card ${modelo}`).toBe(principalDoResumo(modelo));
      if (grafico !== "barras") continue;
      const r = resumoDe(modelo);
      const daBarra = (await c.locator('[data-grafico="barras"] strong').allInnerTexts()).map(centavosDoTexto);
      const doResumo = [r.entradas, r.saidas].filter((l) => l && Number(l.total) > 0).map((l) => centavos(l!.total));
      expect(daBarra, `barras ${modelo}`).toEqual(doResumo);
    }
  }

  // O detalhe de cada modelo: o número grande e os lados batem com o resumo.
  for (const { modelo } of MODELOS) {
    const r = resumoDe(modelo);
    await page.goto(`/financeiro/relatorios?relatorio=${ids[modelo]}`);
    const faixa = page.getByRole("dialog").locator(daClasse("resultado", "section")).first();
    await expectar(faixa).toBeVisible();
    const principal = centavosDoTexto((await faixa.locator("strong").first().getAttribute("title"))!);
    const doisLados = Boolean(r.entradas && r.saidas);
    expect(principal, `detalhe ${modelo}`).toBe(doisLados ? centavos(r.saldo!) : centavos((r.entradas ?? r.saidas)!.total));
    if (!doisLados) continue;
    const lados = (await faixa.locator("dd").allInnerTexts()).slice(0, 2).map(centavosDoTexto);
    expect(lados, `detalhe ${modelo}: lados`).toEqual([emReaisInteiros(centavos(r.entradas!.total)), emReaisInteiros(centavos(r.saidas!.total))]);
  }
});

test("o card traz o resultado, o período, a empresa e o autor; os números do gráfico são os do servidor", async ({ page, request }) => {
  /** O valor como a tela o escreve: sem centavos quando são zero ("R$ 6.000"), com sinal de menos tipográfico. */
  const reais = (decimal: string) => {
    const texto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Math.abs(Number(decimal))).replace(/\u00a0/g, " ").replace(/,00$/, "");
    return Number(decimal) < 0 ? `− ${texto}` : texto;
  };
  const lista = listarRelatoriosSalvosRespostaSchema.parse(await (await request.get("/api/financeiro/relatorios/salvos?especie=relatorio")).json());
  const resumoDe = (modelo: ModeloDeRelatorio) => lista.itens.find((i) => i.relatorio.id === ids[modelo])!.resumo!;
  const categorias = resumoDe("categorias");
  // O que a conta deste spec soma (12.000 a receber; 8.000 + 1.500 + 700 a pagar) está dentro do que a API devolve; o card mostra exatamente o que a API devolveu.
  expect(Number(categorias.entradas!.total)).toBeGreaterThanOrEqual(12_000);
  expect(Number(categorias.saidas!.total)).toBeGreaterThanOrEqual(10_200);

  // Do mais recente ao mais antigo: categorias e impostos são os dois da segunda página; contas em aberto, da primeira.
  await abrir(page, enderecoDaExecucao("&pagina=2"));
  const c = card(page, "categorias");
  await expectar(c).toContainText("Resultado");
  await expectar(c).toContainText(reais(categorias.saldo!));
  await expectar(c).toContainText("Plugga");
  await expectar(c).toContainText("Administração Local");
  await expectar(c).toContainText("Entradas e saídas por categoria");
  await expectar(c.locator('[data-grafico="barras"]')).toContainText(reais(categorias.entradas!.total));
  await expectar(c.locator('[data-grafico="barras"]')).toContainText(reais(categorias.saidas!.total));
  await expectar(c).toContainText(/\d{1,2}( [a-z]{3})? a \d{1,2} [a-z]{3}/);
  const impostos = resumoDe("impostos");
  await expectar(card(page, "impostos")).toContainText(reais(impostos.saidas!.total));
  await expectar(card(page, "impostos").locator('[data-grafico="anel"]')).toContainText(/\d+%/);

  await page.goto(enderecoDaExecucao());
  const abertas = resumoDe("abertas");
  await expectar(card(page, "abertas")).toContainText("A receber e a pagar");
  await expectar(card(page, "abertas")).toContainText(reais(String(Number(abertas.entradas!.total) + Number(abertas.saidas!.total))));
  await expectar(card(page, "abertas")).toContainText(/Até \d{1,2} [a-z]{3}/);
  await expectar(card(page, "abertas").locator('[data-grafico="faixas"]')).toContainText("A vencer");
});

test("a Lista mostra uma linha por relatório, com os riscos do resumo, e ordena pelo Total", async ({ page }) => {
  await abrir(page, enderecoDaExecucao("&visao=lista"));
  const tabela = page.getByRole("table", { name: "Relatórios" });
  await expectar(tabela).toBeVisible();
  await expect(tabela.getByRole("row")).toHaveCount(9);
  await expectar(page.getByRole("status").filter({ hasText: "Mostrando 8 de 8" })).toBeVisible();
  for (const m of MODELOS) {
    const l = tabela.getByRole("row", { name: new RegExp(`^${m.modelo} `) });
    await expect(l).toHaveCount(1);
    await expect(l.getByRole("img")).toHaveCount(1);
    await expectar(l).toContainText(m.titulo);
  }
  await tabela.getByRole("button", { name: /^Total: ordenar/ }).click();
  await expect(page).toHaveURL(/ordenar=total&direcao=asc/);
  const totais = async () => (await tabela.getByRole("row").allTextContents()).slice(1).map((t) => Number((/R\$\s([\d.]+)(?:,(\d{2}))?/.exec(t.split("Plugga")[1] ?? t) ?? [])[1]?.replace(/\./g, "") ?? NaN));
  const asc = await totais();
  expect(asc.length).toBe(8);
  await tabela.getByRole("button", { name: /^Total: ordenar/ }).click();
  await expect(page).toHaveURL(/direcao=desc/);
  const desc = await totais();
  expect(desc[0]).toBeGreaterThanOrEqual(desc.at(-1)!);
  await tabela.getByRole("button", { name: /^Relatório: ordenar/ }).click();
  await expect(page).toHaveURL(/ordenar=relatorio/);
});

test("a busca e a empresa vão no endereço e o filtro sem resultado tem estado vazio com Limpar filtros", async ({ page }) => {
  await abrir(page, "/financeiro/relatorios");
  const busca = page.getByRole("searchbox", { name: /Buscar relatório/ }).first();
  await busca.fill(nomeDe("fluxo"));
  await expect(page).toHaveURL(/busca=/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expectar(page.getByRole("heading", { name: "1 relatório", level: 2 })).toBeVisible();

  await busca.fill(chave());
  await expect(page.getByRole("heading", { name: "8 relatórios", level: 2 })).toBeVisible();
  // Os relatórios são só da Plugga: filtrar pela Waze esconde todos; pela Plugga, mostra.
  await page.getByRole("combobox", { name: "Empresa" }).click();
  await page.getByRole("option", { name: "Waze", exact: true }).click();
  await expect(page).toHaveURL(/empresa=waze/);
  await expectar(page.getByText("Nenhum relatório com esses filtros")).toBeVisible();
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page).not.toHaveURL(/empresa=|busca=/);
  await page.getByRole("searchbox", { name: /Buscar relatório/ }).first().fill(chave());
  await page.getByRole("combobox", { name: "Empresa" }).click();
  await page.getByRole("option", { name: "Plugga", exact: true }).click();
  await expect(page.getByRole("heading", { name: "8 relatórios", level: 2 })).toBeVisible();
});

test("seleciona na Lista e exporta em lote: vários viram um .zip; um só vira o arquivo dele", async ({ page }) => {
  await abrir(page, enderecoDaExecucao("&visao=lista"));
  await page.getByRole("button", { name: "Selecionar relatórios" }).click();
  await linha(page, "categorias").getByRole("checkbox").check();
  await linha(page, "fluxo").getByRole("checkbox").check();
  const barra = page.getByRole("region", { name: "Ações em lote" });
  await expectar(barra).toContainText("2 selecionados");
  await barra.getByRole("combobox", { name: "Formato do arquivo" }).click();
  await page.getByRole("option", { name: "CSV" }).click();
  const [zip] = await Promise.all([page.waitForEvent("download"), barra.getByRole("button", { name: "Aplicar" }).click()]);
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);
  const bytes = (await import("node:fs")).readFileSync(await zip.path());
  expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(bytes.toString("latin1").split("PK\u0003\u0004").length - 1).toBe(2);
  expect(bytes.toString("utf8")).toContain(".csv");
  await expectar(page.getByRole("status").filter({ hasText: "2 relatórios exportados em CSV." })).toBeVisible();

  // Um só relatório: o arquivo dele, sem zip.
  await linha(page, "fluxo").getByRole("checkbox").uncheck();
  await expectar(barra).toContainText("1 selecionado");
  const [csv] = await Promise.all([page.waitForEvent("download"), barra.getByRole("button", { name: "Aplicar" }).click()]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);

  // Limpar seleção sai do modo de seleção.
  await barra.getByRole("button", { name: /Limpar/ }).click();
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
});

test("seleciona nos Cards: a barra do lote conta os marcados e o card marcado fica destacado", async ({ page }) => {
  await abrir(page, enderecoDaExecucao("&pagina=2"));
  await page.getByRole("button", { name: "Selecionar relatórios" }).click();
  await card(page, "categorias").getByRole("checkbox").check();
  await card(page, "impostos").getByRole("checkbox").check();
  await expectar(page.getByRole("region", { name: "Ações em lote" })).toContainText("2 selecionados");
  await expect(card(page, "categorias")).toHaveAttribute("data-selecionado", "true");
  await page.getByRole("button", { name: "Sair da seleção" }).click();
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
});

test("o menu \"…\" oferece ver, editar, duplicar, exportar e excluir; duplicar cria a cópia e o relatório abre pelo endereço", async ({ page, request, baseURL }) => {
  await abrir(page, enderecoDaExecucao());
  await page.getByRole("button", { name: `Mais ações de ${nomeDe("fluxo")}` }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Ver relatório", "Editar", "Duplicar", "Exportar", "Excluir relatório"]);
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expectar(page.getByRole("status").filter({ hasText: `Relatório duplicado: ${nomeDe("fluxo")} (cópia).` })).toBeVisible();
  await expectar(page.getByRole("heading", { name: "9 relatórios", level: 2 })).toBeVisible();

  // A cópia é um relatório salvo de verdade, com a mesma definição.
  const lista = listarRelatoriosSalvosRespostaSchema.parse(await (await request.get("/api/financeiro/relatorios/salvos?especie=relatorio")).json());
  const copia = lista.itens.map((i) => i.relatorio).find((r) => r.nome === `${nomeDe("fluxo")} (cópia)`);
  expect(copia?.modelo).toBe("fluxo");
  expect(copia?.periodo).toEqual({ de: dia(-60), ate: dia(60) });

  // `?relatorio=<id>` abre o relatório por cima da lista; fechar tira o id do endereço.
  await page.goto(`${enderecoDaExecucao()}&relatorio=${ids.fluxo}`);
  await expectar(page.getByRole("dialog", { name: new RegExp(nomeDe("fluxo").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Fechar" }).first().click();
  await expect(page).not.toHaveURL(/relatorio=/);

  // O olho abre o mesmo relatório.
  await page.getByRole("button", { name: `Ver o relatório ${nomeDe("fluxo")}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`relatorio=${ids.fluxo}`));
  await page.keyboard.press("Escape");

  // Excluir a cópia pelo menu.
  await page.goto(enderecoDaExecucao());
  await page.getByRole("button", { name: `Mais ações de ${nomeDe("fluxo")} (cópia)` }).click();
  await page.getByRole("menuitem", { name: "Excluir relatório" }).click();
  await page.getByRole("dialog", { name: "Excluir este relatório?" }).getByRole("button", { name: "Excluir", exact: true }).click();
  await expectar(page.getByRole("heading", { name: "8 relatórios", level: 2 })).toBeVisible();
  const depois = listarRelatoriosSalvosRespostaSchema.parse(await (await request.get("/api/financeiro/relatorios/salvos?especie=relatorio")).json());
  expect(depois.itens.some((i) => i.relatorio.nome === `${nomeDe("fluxo")} (cópia)`)).toBe(false);
  void baseURL;
});

test("Editar abre a janela de edição já preenchida; Modelos leva à galeria; Novo relatório abre a janela", async ({ page }) => {
  await abrir(page, enderecoDaExecucao("&pagina=2"));
  await page.getByRole("button", { name: `Mais ações de ${nomeDe("categorias")}` }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const edicao = page.getByRole("dialog", { name: "Editar relatório" });
  await expectar(edicao).toBeVisible();
  await expectar(edicao.getByRole("textbox", { name: /Nome do relatório/ })).toHaveValue(nomeDe("categorias"));
  await edicao.getByRole("button", { name: "Fechar" }).first().click();

  await page.getByRole("button", { name: "Novo relatório" }).click();
  await expectar(page.getByRole("dialog", { name: "Novo relatório" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Modelos" }).click();
  await expect(page).toHaveURL(/\/financeiro\/relatorios\/modelos/);
});

test("no celular: uma coluna, busca que abre, lista em duas camadas e sem rolagem horizontal", async ({ page }) => {
  await abrir(page, enderecoDaExecucao(), 390);
  await expectar(card(page, "projeto")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(4);
  await expectar(page.getByRole("status").filter({ hasText: "Mostrando 1–4 de 8" })).toBeVisible();
  const caixas = await page.getByRole("article").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(caixas).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  await page.getByRole("button", { name: "Buscar relatórios" }).click();
  await expectar(page.getByRole("searchbox", { name: /Buscar relatório/ }).last()).toBeFocused();

  await page.goto(enderecoDaExecucao("&visao=lista"));
  await expectar(page.getByRole("table", { name: "Relatórios" })).toBeVisible();
  await expectar(page.getByRole("status").filter({ hasText: "Mostrando 1–6 de 8" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "Selecionar relatórios" }).click();
  await expectar(page.getByText("Selecionar todos")).toBeVisible();
  await page.getByRole("checkbox", { name: /Selecionar todos os relatórios da página/ }).first().check();
  await expectar(page.getByRole("region", { name: "Ações em lote" })).toContainText("6 selecionados");
});
