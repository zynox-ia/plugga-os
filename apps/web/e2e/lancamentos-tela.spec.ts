import { expect as expectPadrao, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Lançamentos (Figma 02A a 02C, 02O e 02P): as abas de Status, a ordenação, a paginação, o Quadro, os filtros avançados, a seleção com as
 * ações em lote (mudar responsável) e o atalho das Tarefas, que abre o mesmo recorte que o chip conta. O que o spec cria leva a marca da execução.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.242" }, contextOptions: { reducedMotion: "reduce" } });
const expect = expectPadrao.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

const origem = (baseURL: string) => ({ origin: new URL(baseURL).origin });
const diaEm = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

type Pessoa = { id: string; nome: string };
type Opcoes = { contasCorrentes: { id: string; empresa: string; ativa: boolean }[]; responsaveis?: Pessoa[] };

async function despesaDeTeste(page: Page, baseURL: string, descricao: string): Promise<{ id: string; codigo: string }> {
  const headers = origem(baseURL);
  const fornecedor = await page.request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${descricao}`, categoria: "servico" }, headers });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { id: fornecedorId } = (await fornecedor.json()) as { id: string };
  const opcoes = (await (await page.request.get("/api/financeiro/opcoes")).json()) as Opcoes;
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa)!;
  const criada = await page.request.post("/api/financeiro/lancamentos", { data: { empresa: "plugga", fornecedorId, contaCorrenteId: conta.id, descricao, valor: "321.00", vencimento: diaEm(5), forma: "pix" }, headers });
  expect(criada.status(), await criada.text()).toBe(201);
  return (await criada.json()) as { id: string; codigo: string };
}

test("a Lista pagina, ordena e troca de status; o Quadro tem as quatro colunas", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/lancamentos");
  await expect(page.getByRole("heading", { name: "Lançamentos", level: 1 })).toBeVisible();
  const total = page.getByRole("region", { name: "Lista de lançamentos" }).getByRole("heading", { level: 2 });
  await expect(total).toContainText("em aberto");

  // Status: Em atraso liga o filtro na URL e muda o total; Em aberto volta ao padrão (que não aparece na URL).
  await page.getByRole("tab", { name: "Em atraso" }).click();
  await expect(page).toHaveURL(/status=atraso/);
  await expect(total).toContainText("em atraso");
  await page.getByRole("tab", { name: "Em aberto" }).click();
  await expect(page).not.toHaveURL(/status=/);

  // Ordenar: o primeiro clique é crescente, o segundo decrescente, o terceiro volta à ordem de sempre.
  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).toHaveURL(/ordem=valor/);
  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).toHaveURL(/dir=desc/);
  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).not.toHaveURL(/ordem=/);

  // Paginação de 8 em 8.
  const mostrando = page.getByRole("navigation", { name: "Paginação dos lançamentos" }).getByRole("status");
  await expect(mostrando).toContainText(/Mostrando 1–8 de \d+/);
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(mostrando).toContainText(/Mostrando 9–\d+ de \d+/);

  // Quadro: as quatro colunas, e a Lista volta.
  await page.getByRole("tab", { name: "Quadro" }).click();
  await expect(page).toHaveURL(/visao=quadro/);
  for (const nome of ["Para aprovar", "Em aberto", "Pago", "Conciliado"]) await expect(page.getByRole("region", { name: nome, exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Lista" }).click();
  await expect(page.getByRole("region", { name: "Lista de lançamentos" })).toBeVisible();
});

test("os filtros avançados ligam no endereço e a lista só traz o que combina", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/lancamentos");
  await page.getByRole("button", { name: /Filtros avançados/ }).click();
  const janela = page.getByRole("dialog", { name: "Filtros avançados" });
  await janela.getByRole("combobox", { name: "Tipo" }).click();
  await page.getByRole("listbox").last().getByRole("option", { name: "Despesas" }).click();
  await janela.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).toHaveURL(/tipo=saida/);
  await expect(page.getByRole("button", { name: /Filtros avançados, 1 ligados/ })).toBeVisible();
  // Só despesas: todos os códigos são CP-.
  const codigos = await page.getByRole("row").locator("[class*=apoio]").allTextContents();
  expect(codigos.length).toBeGreaterThan(0);
  for (const c of codigos) expect(c).toMatch(/^CP-/);
  // Limpar filtros volta ao padrão.
  await page.getByRole("button", { name: /Filtros avançados/ }).click();
  await page.getByRole("dialog", { name: "Filtros avançados" }).getByRole("button", { name: "Limpar filtros" }).click();
  await page.getByRole("dialog", { name: "Filtros avançados" }).getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page).not.toHaveURL(/tipo=/);
});

test("selecionar e mudar o responsável de várias despesas de uma vez", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const marca = `${marcaDaExecucao()} ${Date.now().toString(36)}`;
  const a = await despesaDeTeste(page, baseURL!, `E2E Lote A ${marca} (sintético)`);
  const b = await despesaDeTeste(page, baseURL!, `E2E Lote B ${marca} (sintético)`);
  const opcoes = (await (await page.request.get("/api/financeiro/opcoes")).json()) as Opcoes;
  const pessoa = opcoes.responsaveis![0]!;

  await page.goto(`/financeiro/lancamentos?busca=${encodeURIComponent(`E2E Lote`)}`);
  await page.getByRole("button", { name: "Selecionar lançamentos" }).click();
  await page.getByRole("checkbox", { name: new RegExp(`Selecionar E2E Lote A ${marca}`) }).check({ force: true });
  await page.getByRole("checkbox", { name: new RegExp(`Selecionar E2E Lote B ${marca}`) }).check({ force: true });
  const barra = page.getByRole("region", { name: "Ações em lote" });
  await expect(barra).toContainText("2 selecionados");
  await barra.getByRole("combobox", { name: "Ação em lote" }).click();
  await page.getByRole("option", { name: "Mudar responsável" }).click();
  await barra.getByRole("combobox", { name: "Novo responsável" }).click();
  await page.getByRole("option", { name: pessoa.nome, exact: true }).click();
  await barra.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /2 lançamentos passaram para/ })).toBeVisible();
  for (const l of [a, b]) {
    const lido = (await (await page.request.get(`/api/financeiro/lancamentos/${l.id}`)).json()) as { responsavel: Pessoa | null };
    expect(lido.responsavel?.id).toBe(pessoa.id);
  }
});

test("o número do chip das Tarefas é o total da lista que o atalho abre", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const titulo = `E2E Chip ${marcaDaExecucao()} ${Date.now().toString(36)} (sintético)`;
  const pessoas = ((await (await page.request.get("/api/tarefas/financeiro/opcoes")).json()) as { pessoas: Pessoa[] }).pessoas;
  const hoje = ((await (await page.request.get("/api/tarefas/financeiro?periodo=hoje")).json()) as { hoje: string }).hoje;
  for (const empresa of ["plugga", "waze"] as const) {
    const r = await page.request.post("/api/tarefas/financeiro", { headers: origem(baseURL!), data: { tipo: "unica", data: hoje, titulo: `${titulo} ${empresa}`, horarioLimite: "23:59", empresa, responsavelId: pessoas[0]!.id, atalho: "lancamentos", instrucoes: [] } });
    expect(r.status(), await r.text()).toBe(201);
  }
  const itens = ((await (await page.request.get("/api/tarefas/financeiro?periodo=hoje")).json()) as { itens: { titulo: string; empresa: string; vinculo: { quantidade: number | null } | null }[] }).itens;
  for (const empresa of ["plugga", "waze"] as const) {
    const o = itens.find((i) => i.titulo === `${titulo} ${empresa}`)!;
    expect(o.vinculo?.quantidade, "o chip tem número").not.toBeNull();
    // O que o atalho abre: a lista em aberto da empresa. O total tem de ser o número do chip.
    const lista = (await (await page.request.get(`/api/financeiro/lancamentos?status=aberto&empresa=${empresa}&tamanho=1`)).json()) as { total: number };
    expect(lista.total).toBe(o.vinculo!.quantidade);
    await page.goto(`/financeiro/lancamentos?status=aberto&empresa=${empresa}`);
    await expect(page.getByRole("region", { name: "Lista de lançamentos" }).getByRole("heading", { level: 2 })).toContainText(`${o.vinculo!.quantidade!.toLocaleString("pt-BR")} em aberto`);
  }
});

test("a 390 px o Quadro mostra uma coluna por vez e a seleção ganha a barra de lote", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/financeiro/lancamentos?visao=quadro");
  await expect(page.getByRole("tab", { name: "Em aberto" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Em aberto", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Pago", exact: true })).toBeHidden();
  await page.getByRole("tab", { name: "Pago" }).click();
  await expect(page.getByRole("region", { name: "Pago", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Lista" }).click();
  await page.getByRole("button", { name: "Selecionar lançamentos" }).click();
  await expect(page.getByText("Selecionar todos", { exact: true })).toBeVisible();
});
