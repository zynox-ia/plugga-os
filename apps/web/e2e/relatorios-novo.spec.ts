import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { listarRelatoriosSalvosRespostaSchema, type RelatorioSalvo } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Criar relatório e modelos dos Relatórios do Financeiro (Figma 07G, 07H, 07L, 07M e 07N), de ponta a ponta, pela galeria de Modelos
 * (`/financeiro/relatorios/modelos`): cria, edita e exclui um modelo da equipe; usa o modelo; abre o Novo relatório pelos tipos do
 * Financeiro (passo 2 direto, e Voltar ao passo 1) e salva também como modelo. As opções dos filtros vêm da API: o de Fornecedor só
 * lista quem tem lançamento, então o `beforeAll` cria um.
 *
 * Dados sintéticos: tudo leva a marca da execução no nome; o `afterAll` apaga pela API o que o spec criou, e a limpeza geral
 * (e2e/support/limpeza-e2e.sql) apaga o que tem a marca.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.247" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expectar = expect.configure({ timeout: 20_000 });
const sufixo = Date.now().toString(36).toUpperCase();
const marca = () => marcaDaExecucao();
const nomeDoModelo = () => `Modelo ${marca()} D ${sufixo} (sintético)`;
const nomeEditado = () => `Modelo editado ${marca()} D ${sufixo} (sintético)`;
const nomeDoRelatorio = () => `Relatório ${marca()} D ${sufixo} (sintético)`;
const nomeDoComparativo = () => `Comparativo ${marca()} D ${sufixo} (sintético)`;

async function salvos(request: APIRequestContext, especie: "relatorio" | "modelo"): Promise<RelatorioSalvo[]> {
  const resposta = await request.get(`/api/financeiro/relatorios/salvos?especie=${especie}`);
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return listarRelatoriosSalvosRespostaSchema.parse(await resposta.json()).itens.map((item) => item.relatorio);
}

/** Uma conta a pagar com fornecedor próprio: sem ela, o filtro Fornecedor fica vazio num banco recém-semeado. */
test.beforeAll(async ({ request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  const descricao = `Despesa ${marca()} D ${sufixo} (sintético)`;
  const fornecedor = await request.post("/api/suprimentos/fornecedores", { data: { nome: `Fornecedor ${marca()} D ${sufixo} (sintético)`, categoria: "servico" }, headers });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  const { id: fornecedorId } = (await fornecedor.json()) as { id: string };
  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as { contasCorrentes: { id: string; empresa: string; ativa: boolean }[] };
  const conta = opcoes.contasCorrentes.find((c) => c.empresa === "plugga" && c.ativa)!;
  const vencimento = new Date(Date.now() + 10 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Manaus" });
  const criada = await request.post("/api/financeiro/lancamentos", { data: { empresa: "plugga", fornecedorId, contaCorrenteId: conta.id, descricao, valor: "100.00", vencimento, forma: "pix" }, headers });
  expect(criada.status(), await criada.text()).toBe(201);
});

test.afterAll(async ({ request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  for (const especie of ["relatorio", "modelo"] as const) {
    for (const item of await salvos(request, especie)) {
      if (item.nome.includes(sufixo)) await request.delete(`/api/financeiro/relatorios/salvos/${item.id}`, { headers: { origin } });
    }
  }
});

async function abrirGaleria(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bloquearTerceiros(page);
  await page.goto("/financeiro/relatorios/modelos");
  await expectar(page.getByRole("heading", { name: "Modelos", level: 1 })).toBeVisible();
}

const cartaoDoModelo = (page: Page, nome: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: nome, level: 3 }) });

test("cria um modelo da equipe com tipo, período padrão e filtro, e ele aparece na galeria", async ({ page, request }) => {
  await abrirGaleria(page);
  await page.getByRole("button", { name: "Novo modelo" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo modelo" });
  await expectar(dialogo).toBeVisible();
  await expectar(dialogo.getByText("A equipe usa para criar relatórios")).toBeVisible();

  // Nome vazio: o aviso fica no campo, nada é gravado.
  await dialogo.getByRole("textbox", { name: "Nome do modelo" }).fill("");
  await dialogo.getByRole("button", { name: "Criar modelo" }).click();
  await expectar(dialogo.getByRole("alert").filter({ hasText: "Informe o nome." })).toBeVisible();

  await dialogo.getByRole("textbox", { name: "Nome do modelo" }).fill(nomeDoModelo());
  await dialogo.getByRole("combobox", { name: "Tipo de relatório" }).click();
  await page.getByRole("option", { name: "Saídas por fornecedor" }).click();
  // O lado é do tipo: "O que analisar" fica fixo em "Só saídas" e o chip de Cliente não existe.
  await expectar(dialogo.getByRole("combobox", { name: "O que analisar" })).toBeDisabled();
  await expectar(dialogo.getByRole("combobox", { name: "O que analisar" })).toContainText("Só saídas");
  await expectar(dialogo.getByRole("button", { name: "Cliente" })).toHaveCount(0);

  await dialogo.getByRole("radio", { name: "Trimestre" }).click();
  await expectar(dialogo.getByRole("radio", { name: "Trimestre" })).toHaveAttribute("aria-checked", "true");

  // Filtro Fornecedor: a lista vem do cadastro (API); marcar a primeira opção vira o chip com a contagem.
  await dialogo.getByRole("button", { name: "Fornecedor" }).click();
  const opcoes = page.getByRole("checkbox");
  await expectar(opcoes.first()).toBeVisible();
  const primeiro = (await opcoes.first().innerText()).trim();
  await opcoes.first().click();
  await page.keyboard.press("Escape");
  await expectar(dialogo.getByRole("button", { name: `Editar o filtro Fornecedor: ${primeiro}` })).toBeVisible();

  await dialogo.getByRole("button", { name: "Criar modelo" }).click();
  await expectar(page.getByRole("status").filter({ hasText: `Modelo “${nomeDoModelo()}” criado.` })).toBeVisible();

  const cartao = cartaoDoModelo(page, nomeDoModelo());
  await expectar(cartao).toBeVisible();
  await expectar(cartao).toContainText("Saídas por fornecedor");
  await expectar(cartao).toContainText("Trimestre");

  const modelo = (await salvos(request, "modelo")).find((item) => item.nome === nomeDoModelo());
  expect(modelo?.modelo).toBe("fornecedor");
  expect(modelo?.periodo).toEqual({ atalho: "trimestre" });
  expect(modelo?.filtros.fornecedor).toHaveLength(1);
});

test("usa o modelo: gera um relatório com o nome, o período e a empresa escolhidos", async ({ page, request }) => {
  await abrirGaleria(page);
  await cartaoDoModelo(page, nomeDoModelo()).getByRole("button", { name: `Usar o modelo ${nomeDoModelo()}` }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo relatório" });
  await expectar(dialogo.getByText("A partir de um modelo da equipe")).toBeVisible();
  await expectar(dialogo.getByText(nomeDoModelo(), { exact: true })).toBeVisible();
  // O nome sugerido parte do modelo e acompanha o período até a pessoa digitar o dela.
  await expectar(dialogo.getByRole("textbox", { name: "Nome do relatório" })).toHaveValue(new RegExp(`^${nomeDoModelo().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `));
  await expectar(dialogo.getByRole("radio", { name: "Trimestre" })).toHaveAttribute("aria-checked", "true");
  await expectar(dialogo.getByText("Agrupado por fornecedor")).toBeVisible();

  await dialogo.getByRole("textbox", { name: "Nome do relatório" }).fill(nomeDoRelatorio());
  await dialogo.getByRole("radio", { name: "Mês passado" }).click();
  await dialogo.getByRole("combobox", { name: "Empresa" }).click();
  await page.getByRole("option", { name: "Plugga", exact: true }).click();
  await dialogo.getByRole("button", { name: "Gerar relatório" }).click();

  // Abre os detalhes do relatório gerado, na lista.
  await expectar(page).toHaveURL(/\/financeiro\/relatorios\?relatorio=[0-9a-f-]{36}$/);
  await expectar(page.getByRole("dialog", { name: nomeDoRelatorio() })).toBeVisible();

  const relatorio = (await salvos(request, "relatorio")).find((item) => item.nome === nomeDoRelatorio());
  expect(relatorio?.especie).toBe("relatorio");
  expect(relatorio?.modelo).toBe("fornecedor");
  expect(relatorio?.periodo).toEqual({ atalho: "anterior" });
  expect(relatorio?.filtros.empresa).toEqual(["plugga"]);
  expect(relatorio?.filtros.fornecedor).toHaveLength(1);
});

test("edita o modelo da equipe: a janela vem preenchida e o card muda", async ({ page, request }) => {
  await abrirGaleria(page);
  await cartaoDoModelo(page, nomeDoModelo()).getByRole("button", { name: `Mais ações do modelo ${nomeDoModelo()}` }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar modelo" });
  await expectar(dialogo.getByRole("textbox", { name: "Nome do modelo" })).toHaveValue(nomeDoModelo());
  await expectar(dialogo.getByRole("combobox", { name: "Tipo de relatório" })).toContainText("Saídas por fornecedor");
  await expectar(dialogo.getByRole("radio", { name: "Trimestre" })).toHaveAttribute("aria-checked", "true");
  await expectar(dialogo.getByRole("button", { name: /^Editar o filtro Fornecedor/ })).toBeVisible();

  await dialogo.getByRole("textbox", { name: "Nome do modelo" }).fill(nomeEditado());
  await dialogo.getByRole("radio", { name: "Ano" }).click();
  await dialogo.getByRole("button", { name: "Salvar" }).click();
  await expectar(page.getByRole("status").filter({ hasText: `Modelo “${nomeEditado()}” salvo.` })).toBeVisible();
  const cartao = cartaoDoModelo(page, nomeEditado());
  await expectar(cartao).toBeVisible();
  await expectar(cartao).toContainText("Ano");
  await expectar(cartaoDoModelo(page, nomeDoModelo())).toHaveCount(0);

  const modelo = (await salvos(request, "modelo")).find((item) => item.nome === nomeEditado());
  expect(modelo?.periodo).toEqual({ atalho: "ano" });
});

test("o tipo do Financeiro abre o Novo relatório no passo 2; Voltar leva ao passo 1; salva também como modelo", async ({ page, request }) => {
  await abrirGaleria(page);
  await page.getByRole("button", { name: /^Impostos/ }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo relatório" });
  await expectar(dialogo.getByText("Impostos, ISS, ICMS e outros")).toBeVisible();
  await expectar(dialogo.getByRole("combobox", { name: "O que analisar" })).toBeDisabled();
  await expectar(dialogo.getByRole("button", { name: "Cliente" })).toHaveCount(0);

  await dialogo.getByRole("button", { name: "Voltar" }).click();
  await expectar(dialogo.getByText("Escolha o que você quer ver")).toBeVisible();
  await expectar(dialogo.getByRole("radio", { name: /^Impostos/ })).toHaveAttribute("aria-checked", "true");
  await dialogo.getByRole("radio", { name: /^Comparativo/ }).click();
  await dialogo.getByRole("button", { name: "Continuar" }).click();

  // O comparativo parte do mês passado até o fim do atual: "Escolher", com as duas datas.
  await expectar(dialogo.getByText("Comparativo, mês a mês")).toBeVisible();
  await expectar(dialogo.getByRole("radio", { name: "Escolher" })).toHaveAttribute("aria-checked", "true");
  await expectar(dialogo.getByRole("textbox", { name: /Início do período|^De$/ }).first()).toHaveValue(/^01\/\d{2}\/\d{4}$/);
  // Agrupar por período pede a frequência.
  await expectar(dialogo.getByRole("combobox", { name: "Frequência" })).toBeVisible();

  await dialogo.getByRole("textbox", { name: "Nome do relatório" }).fill(nomeDoComparativo());
  await dialogo.getByRole("switch", { name: "Salvar também como modelo da equipe" }).click();
  await dialogo.getByRole("button", { name: "Gerar relatório" }).click();
  await expectar(page.getByRole("dialog", { name: nomeDoComparativo() })).toBeVisible();

  const relatorio = (await salvos(request, "relatorio")).find((item) => item.nome === nomeDoComparativo());
  const modelo = (await salvos(request, "modelo")).find((item) => item.nome === nomeDoComparativo());
  expect(relatorio?.modelo).toBe("comparativo");
  expect(modelo?.modelo).toBe("comparativo");
  expect(modelo?.periodo).toEqual(relatorio?.periodo);
  // O comparativo guardado leva as datas, não um atalho.
  expect(relatorio?.periodo).toHaveProperty("de");
});

test("exclui o modelo da equipe sem pedir motivo", async ({ page, request }) => {
  await abrirGaleria(page);
  await cartaoDoModelo(page, nomeEditado()).getByRole("button", { name: `Mais ações do modelo ${nomeEditado()}` }).click();
  await page.getByRole("menuitem", { name: "Excluir modelo" }).click();
  const popup = page.getByRole("dialog", { name: "Excluir modelo?" });
  await expectar(popup).toBeVisible();
  await expectar(popup.getByRole("textbox")).toHaveCount(0);
  await popup.getByRole("button", { name: "Excluir modelo" }).click();
  await expectar(page.getByRole("status").filter({ hasText: `Modelo “${nomeEditado()}” excluído.` })).toBeVisible();
  await expectar(cartaoDoModelo(page, nomeEditado())).toHaveCount(0);
  expect((await salvos(request, "modelo")).some((item) => item.nome === nomeEditado())).toBe(false);
});

test("no celular, o Novo relatório e o Novo modelo cabem na folha sem rolagem de lado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await bloquearTerceiros(page);
  await page.goto("/financeiro/relatorios/modelos");
  await expectar(page.getByRole("heading", { name: "Modelos", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Novo modelo" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo modelo" });
  await expectar(dialogo.getByRole("button", { name: "Criar modelo" })).toBeVisible();
  const folga = await dialogo.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(folga).toBeLessThanOrEqual(1);
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expectar(dialogo).toHaveCount(0);
});
