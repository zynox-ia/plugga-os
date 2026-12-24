import { expect, test, type Page } from "@playwright/test";

import { marcaDaExecucao } from "./support/execucao";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Tarefas do Financeiro, dentro da Visão geral (Figma 01E a 01L): chega pelo botão da Visão geral (o menu marca a Visão geral), Dia e Kanban,
 * o checklist salvo sem concluir (Em andamento), concluir, encerrar sem motivo, o chip ao vivo do atalho e a troca de responsável em lote.
 * O que o spec cria leva a marca da execução e sai no teardown.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.237" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ timeout: 120_000 });
const DEPOIS = { timeout: 20_000 };

type Pessoa = { id: string; nome: string };
type Ocorrencia = { id: string; titulo: string; responsavel: Pessoa };

async function criarTarefa(page: Page, baseURL: string, corpo: Record<string, unknown>): Promise<void> {
  const r = await page.request.post("/api/tarefas/financeiro", { data: corpo, headers: { origin: new URL(baseURL).origin } });
  expect(r.status(), await r.text()).toBe(201);
}
const pessoasDoFinanceiro = async (page: Page) => ((await (await page.request.get("/api/tarefas/financeiro/opcoes")).json()) as { pessoas: Pessoa[] }).pessoas;
const hojeDaTela = async (page: Page) => ((await (await page.request.get("/api/tarefas/financeiro?periodo=hoje")).json()) as { hoje: string }).hoje;
async function ocorrenciaDe(page: Page, titulo: string, periodo: "hoje" | "todas" = "hoje"): Promise<Ocorrencia> {
  const lista = (await (await page.request.get(`/api/tarefas/financeiro?periodo=${periodo}`)).json()) as { itens: Ocorrencia[] };
  const achada = lista.itens.find((o) => o.titulo === titulo);
  expect(achada, `a ocorrência "${titulo}" (${periodo})`).toBeTruthy();
  return achada!;
}
const novoTitulo = (nome: string) => `E2E ${nome} ${marcaDaExecucao()} ${Date.now().toString(36).toUpperCase()} (sintético)`;
const coluna = (page: Page, nome: string) => page.getByRole("region", { name: nome, exact: true });

test("Tarefas abre pelo botão da Visão geral, com o menu marcado na Visão geral e a trilha de três níveis", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/visao-geral");
  await page.getByRole("main").getByRole("link", { name: "Tarefas" }).first().click();
  await expect(page).toHaveURL(/\/financeiro\/tarefas/, DEPOIS);
  await expect(page.getByRole("heading", { name: "Tarefas", level: 1 })).toBeVisible();
  await expect(page.getByText("O que o Financeiro precisa fazer.")).toBeVisible();
  await expect(page.locator(".topbar-context")).toContainText("Visão geral");
  await expect(page.locator(".topbar-context")).toContainText("Tarefas");
  await expect(page.getByRole("navigation").getByRole("button", { name: "Tarefas" })).toHaveCount(0);
  // Dia e Kanban.
  await expect(page.getByRole("region", { name: "Equipe hoje" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Linha do dia" })).toBeVisible();
  await page.getByRole("tab", { name: "Kanban" }).click();
  for (const nome of ["Atrasadas", "A fazer", "Em andamento", "Concluídas"]) await expect(coluna(page, nome)).toBeVisible();
  await page.getByRole("link", { name: "Visão geral" }).first().click();
  await expect(page).toHaveURL(/\/financeiro\/visao-geral/, DEPOIS);
});

test("o checklist salvo põe a tarefa em Em andamento e desmarcar tudo a devolve a A fazer; concluir leva a Concluídas", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const titulo = novoTitulo("Checklist");
  const [responsavel] = await pessoasDoFinanceiro(page);
  await criarTarefa(page, baseURL!, { tipo: "unica", data: await hojeDaTela(page), titulo, horarioLimite: "23:59", empresa: "plugga", responsavelId: responsavel!.id, exigeEvidencia: false, exigeResultado: true, instrucoes: ["Baixar o extrato", "Conferir os valores"] });
  const o = await ocorrenciaDe(page, titulo);

  await page.goto("/financeiro/tarefas?visao=kanban");
  await expect(coluna(page, "A fazer").getByRole("article", { name: titulo })).toBeVisible(DEPOIS);
  // Marca o primeiro item pela API (o mesmo que a tela faz): a tarefa passa a Em andamento.
  const marcar = await page.request.post(`/api/tarefas/financeiro/ocorrencias/${o.id}/checklist`, { data: { feitos: [0] }, headers: { origin: new URL(baseURL!).origin } });
  expect(marcar.status(), await marcar.text()).toBe(200);
  await page.reload();
  const andamento = coluna(page, "Em andamento").getByRole("article", { name: titulo });
  await expect(andamento).toBeVisible(DEPOIS);
  // Desmarca pela tela: volta para A fazer.
  await andamento.getByRole("button", { name: "Baixar o extrato" }).click();
  await expect(coluna(page, "A fazer").getByRole("article", { name: titulo })).toBeVisible(DEPOIS);

  // Concluir é um clique: pelo menu do card, sem janela, sem resultado nem evidência (a tarefa foi criada pedindo os dois, como as antigas).
  await coluna(page, "A fazer").getByRole("article", { name: titulo }).getByRole("button", { name: `Ações de ${titulo}` }).click();
  await page.getByRole("menuitem", { name: "Concluir tarefa" }).click();
  await expect(page.getByRole("dialog", { name: "Concluir tarefa" })).toHaveCount(0);
  const aviso = page.getByRole("status").filter({ hasText: "Tarefa concluída" });
  await expect(aviso).toBeVisible(DEPOIS);
  await expect(coluna(page, "Concluídas").getByRole("article", { name: titulo })).toBeVisible(DEPOIS);
  const concluida = await ocorrenciaDe(page, titulo) as Ocorrencia & { conclusao: { resultado: string | null; evidencias: unknown[] } };
  expect(concluida.conclusao).toMatchObject({ resultado: null, evidencias: [] });

  // Clique por engano: o Desfazer devolve a tarefa ao A fazer.
  await aviso.getByRole("button", { name: "Desfazer" }).click();
  await expect(coluna(page, "A fazer").getByRole("article", { name: titulo })).toBeVisible(DEPOIS);
  await expect(coluna(page, "Concluídas").getByRole("article", { name: titulo })).toHaveCount(0, DEPOIS);

  // Concluir de novo, agora pelos Detalhes: um clique no botão Concluir e a janela fecha.
  await coluna(page, "A fazer").getByRole("button", { name: titulo, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Concluir", exact: true }).click();
  await expect(coluna(page, "Concluídas").getByRole("article", { name: titulo })).toBeVisible(DEPOIS);
});

test("encerrar não pede motivo: o pop-up confirma e a tarefa sai da lista", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const titulo = novoTitulo("Encerrar");
  const [responsavel] = await pessoasDoFinanceiro(page);
  await criarTarefa(page, baseURL!, { tipo: "unica", data: await hojeDaTela(page), titulo, horarioLimite: "23:59", empresa: "plugga", responsavelId: responsavel!.id, exigeEvidencia: false, exigeResultado: true, instrucoes: [] });
  await page.goto("/financeiro/tarefas?visao=kanban");
  await coluna(page, "A fazer").getByRole("button", { name: titulo, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Encerrar", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Encerrar esta tarefa?" }).or(page.getByRole("alertdialog", { name: "Encerrar esta tarefa?" }));
  await expect(popup).toBeVisible();
  await expect(popup.getByLabel(/motivo/i)).toHaveCount(0);
  await popup.getByRole("button", { name: "Encerrar tarefa" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tarefa encerrada" })).toBeVisible(DEPOIS);
  await expect(page.getByRole("article", { name: titulo })).toHaveCount(0, DEPOIS);
});

test("o chip do card mostra, ao vivo, o que o atalho abre; sem atalho, sem chip", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const comAtalho = novoTitulo("Com atalho");
  const semAtalho = novoTitulo("Sem atalho");
  const [responsavel] = await pessoasDoFinanceiro(page);
  const hoje = await hojeDaTela(page);
  const base = { tipo: "unica", data: hoje, horarioLimite: "23:59", empresa: "ambas", responsavelId: responsavel!.id, exigeEvidencia: false, exigeResultado: true, instrucoes: [] };
  await criarTarefa(page, baseURL!, { ...base, titulo: comAtalho, atalho: "lancamentos" });
  await criarTarefa(page, baseURL!, { ...base, titulo: semAtalho });
  await page.goto("/financeiro/tarefas?visao=kanban");
  const cartao = page.getByRole("article", { name: comAtalho });
  await expect(cartao.getByRole("link", { name: /em aberto|Nada em aberto|Abrir os lançamentos/ })).toBeVisible(DEPOIS);
  await expect(cartao.getByRole("link")).toHaveAttribute("href", /\/financeiro\/lancamentos/);
  await expect(page.getByRole("article", { name: semAtalho }).getByRole("link")).toHaveCount(0);
});

test("a seleção do quadro troca o responsável das tarefas escolhidas", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const pessoas = await pessoasDoFinanceiro(page);
  test.skip(pessoas.length < 2, "precisa de duas pessoas do Financeiro no banco local");
  const [de, para] = pessoas as [Pessoa, Pessoa];
  const hoje = await hojeDaTela(page);
  const titulos = [novoTitulo("Lote A"), novoTitulo("Lote B")];
  for (const titulo of titulos) await criarTarefa(page, baseURL!, { tipo: "unica", data: hoje, titulo, horarioLimite: "23:59", empresa: "plugga", responsavelId: de.id, exigeEvidencia: false, exigeResultado: true, instrucoes: [] });

  await page.goto("/financeiro/tarefas?visao=kanban");
  await page.getByRole("button", { name: "Selecionar tarefas" }).click();
  for (const titulo of titulos) await page.getByRole("checkbox", { name: `Selecionar ${titulo}` }).check();
  const barra = page.getByRole("region", { name: "Ações da seleção" });
  await expect(barra.getByText("2 selecionadas")).toBeVisible();
  await barra.getByRole("combobox", { name: "Novo responsável" }).click();
  await page.getByRole("option", { name: para.nome }).click();
  await barra.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /passaram para/ })).toBeVisible(DEPOIS);
  for (const titulo of titulos) expect((await ocorrenciaDe(page, titulo)).responsavel.id).toBe(para.id);
});

test("Nova tarefa não pede resultado nem evidência, e a categoria nasce no próprio campo", async ({ page }) => {
  await bloquearTerceiros(page);
  const titulo = novoTitulo("Nova pela janela");
  const categoria = `E2E Categoria ${Date.now().toString(36).toUpperCase()}`;
  await page.goto("/financeiro/tarefas");
  await page.getByRole("button", { name: "Nova tarefa" }).click();
  const janela = page.getByRole("dialog", { name: "Nova tarefa" });
  await expect(janela).toBeVisible();
  await expect(janela.getByText("Para concluir, pedir")).toHaveCount(0);
  await expect(janela.getByRole("switch")).toHaveCount(0);
  await janela.getByLabel("Nome da tarefa").fill(titulo);
  await janela.getByRole("combobox", { name: "Responsável" }).click();
  await page.getByRole("option").first().click();
  // O alvo é guardado antes de abrir o seletor: aberto, ele esconde o resto da janela da árvore de acessibilidade.
  const campo = janela.getByRole("combobox", { name: "Categoria" });
  const alvo = await campo.elementHandle();
  await janela.getByRole("combobox", { name: "Empresa" }).click();
  // Escolhe a Empresa e vai para a Categoria no mesmo instante, antes de o seletor terminar de fechar: ele não pode puxar o
  // foco de volta de quem já está digitando. Dois passos do Playwright dariam tempo de o seletor fechar e nada testariam.
  await page.getByRole("option", { name: "Plugga", exact: true }).evaluate(async (opcao, alvo) => {
    (opcao as HTMLElement).click();
    // Uma microtarefa: a lista já saiu (e a armadilha de foco dela), mas a devolução do foco (um setTimeout) ainda não rodou.
    await new Promise<void>((pronto) => queueMicrotask(pronto));
    (alvo as HTMLElement).focus();
  }, alvo);
  // A categoria nova: digita o nome e escolhe "Criar categoria".
  await page.keyboard.type(categoria, { delay: 20 });
  await expect(campo).toBeFocused();
  await page.getByRole("option", { name: `Criar categoria “${categoria}”` }).click();
  await expect(campo).toHaveValue(categoria);
  await janela.getByRole("button", { name: "Criar tarefa" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tarefa criada" })).toBeVisible(DEPOIS);
  // Depois do último horário do menu a tarefa nasce para amanhã (prazoInicial, em lib/tarefas.ts): procura em todas, e não só em hoje.
  const o = (await ocorrenciaDe(page, titulo, "todas")) as Ocorrencia & { categoria: string | null; exigeResultado: boolean; exigeEvidencia: boolean };
  expect(o).toMatchObject({ categoria, exigeResultado: false, exigeEvidencia: false });
  // A categoria nova passa a ser oferecida como já usada.
  await page.reload();
  await page.getByRole("button", { name: "Nova tarefa" }).click();
  await page.getByRole("dialog", { name: "Nova tarefa" }).getByRole("combobox", { name: "Categoria" }).click();
  await expect(page.getByRole("option", { name: categoria, exact: true })).toBeVisible();
});
