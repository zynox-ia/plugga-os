import { expect, test } from "@playwright/test";
import { pipelineParaEdicao, type DealDetail, type Pipeline, type PipelinePeopleResponse } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { criarPipelineProprio } from "./support/pipeline-proprio";

test("ação da barra acompanha a aba selecionada", async ({ page, request, baseURL }) => {
  // Um funil próprio: sem pipeline ativo a tela mostra "Crie o primeiro pipeline", sem a configuração.
  const { pipeline, arquivar } = await criarPipelineProprio(request, baseURL!, `Barra E2E ${marcaDaExecucao()}`);
  try {
  await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
  await page.getByRole("button", { name: "Configurar pipelines", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Configurar pipelines" });
  await expect(modal.getByRole("navigation", { name: "Pipelines que você configura" }).getByRole("button", { name: "Novo pipeline" })).toBeVisible();
  // Figma 02A: todo texto do modal é Syne; nenhum título herda a fonte legada (General Sans) do globals.
  const foraDaSyne = await modal.evaluate((dialogo) => {
    const textos: string[] = [];
    const caminho = document.createTreeWalker(dialogo, NodeFilter.SHOW_TEXT);
    for (let no = caminho.nextNode(); no; no = caminho.nextNode()) {
      const elemento = no.parentElement;
      if (!no.textContent?.trim() || !elemento || elemento.getClientRects().length === 0) continue;
      if (!/^"?syne/i.test(getComputedStyle(elemento).fontFamily)) textos.push(`${no.textContent.trim()}: ${getComputedStyle(elemento).fontFamily}`);
    }
    return textos;
  });
  expect(foraDaSyne).toEqual([]);
  const busca = modal.getByLabel("Buscar pipeline");
  await busca.fill("não existe esse pipeline");
  await expect(modal.getByText("Nenhum pipeline encontrado.")).toBeVisible();
  await busca.fill(pipeline.name.toUpperCase());
  await expect(modal.getByRole("button", { name: new RegExp(pipeline.name) })).toBeVisible();
  await busca.clear();
  await modal.getByRole("tab", { name: "Etapas" }).click();
  await expect(modal.getByRole("button", { name: "Adicionar etapa" })).toBeVisible();
  const etapas = modal.locator('input[aria-label^="Nome da etapa "]');
  const quantidade = await etapas.count();
  await modal.getByRole("button", { name: "Adicionar etapa" }).click();
  await expect(etapas).toHaveCount(quantidade + 1);
  await modal.getByRole("tab", { name: "Etiquetas" }).click();
  await expect(modal.getByRole("button", { name: "Adicionar etapa" })).toHaveCount(0);
  const etiquetas = modal.locator('input[aria-label^="Nome da etiqueta "]');
  const total = await etiquetas.count();
  await modal.getByRole("button", { name: "Nova etiqueta" }).click();
  await expect(etiquetas).toHaveCount(total + 1);
  await modal.getByRole("button", { name: "Financiamento", exact: true }).click();
  await expect(etiquetas).toHaveCount(total + 2);
  await expect(etiquetas.last()).toHaveValue("Financiamento");
  // Figma 02C: excluir fica no menu "Mais ações" do cartão da etiqueta.
  await modal.getByRole("button", { name: "Ações da etiqueta Financiamento", exact: true }).click();
  await modal.getByRole("button", { name: "Excluir etiqueta Financiamento", exact: true }).click();
  await expect(etiquetas).toHaveCount(total + 1);
  await modal.getByRole("tab", { name: "Campos" }).click();
  await modal.getByRole("button", { name: "Número", exact: true }).click();
  const novoCampo = modal.getByRole("region", { name: "Campo 1: sem nome" });
  await expect(novoCampo.getByLabel("Nome do campo", { exact: false })).toBeVisible();
  await expect(novoCampo).toContainText("Número");
  } finally {
    await arquivar();
  }
});

test("configuração valida as abas e persiste criação e edição após recarregar", async ({ page }) => {
  test.setTimeout(90_000);
  const nome = `Configuração E2E ${Date.now()}`;
  const modal = page.getByRole("dialog", { name: "Configurar pipelines" });
  let pipeline: Pipeline | undefined;

  const salvar = async (criando = false) => {
    const resposta = page.waitForResponse((r) => r.url().includes("/api/pipelines") && r.request().method() === (criando ? "POST" : "PUT"));
    await modal.getByRole("button", { name: criando ? "Criar pipeline" : "Salvar alterações", exact: true }).click();
    return resposta;
  };
  const reabrir = async () => {
    await modal.getByRole("button", { name: "Fechar diálogo" }).click();
    await page.goto(`/comercial/pipelines?pipeline=${pipeline!.id}`);
    await page.getByRole("button", { name: "Configurar pipelines", exact: true }).click();
    await expect(modal.getByLabel("Nome do pipeline", { exact: false })).toHaveValue(pipeline!.name);
  };

  try {
    await page.goto("/comercial/pipelines");
    const primeiro = page.getByRole("button", { name: "Criar pipeline", exact: true });
    if (await primeiro.isVisible()) await primeiro.click();
    else {
      await page.getByRole("button", { name: "Configurar pipelines", exact: true }).click();
      await modal.getByRole("button", { name: "Novo pipeline" }).click();
    }

    expect((await salvar(true)).status()).toBe(400);
    await expect(modal.getByLabel("Nome do pipeline", { exact: false })).toHaveAttribute("aria-invalid", "true");
    await modal.getByLabel("Nome do pipeline", { exact: false }).fill(nome);
    await modal.getByLabel("Nome do campo de valor", { exact: false }).fill("");
    expect((await salvar(true)).status()).toBe(400);
    await expect(modal.getByLabel("Nome do campo de valor", { exact: false })).toHaveAttribute("aria-invalid", "true");
    await modal.getByLabel("Nome do campo de valor", { exact: false }).fill("Receita prevista");
    await modal.getByLabel("Descrição", { exact: true }).fill("Dados sintéticos para validar persistência.");
    await modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Verde degradê", exact: true }).click();
    await expect(modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Verde degradê", exact: true })).toHaveAttribute("aria-checked", "true");
    await modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Violeta", exact: true }).click();

    await modal.getByRole("tab", { name: "Etapas", exact: true }).click();
    await modal.getByLabel("Nome da etapa 1", { exact: true }).fill("Triagem");
    await modal.getByLabel("Nome da etapa 2", { exact: true }).fill("Triagem");
    expect((await salvar(true)).status()).toBe(400);
    await expect(modal.getByRole("alert").filter({ hasText: "já existe uma etapa" })).toBeVisible();
    await modal.getByLabel("Nome da etapa 2", { exact: true }).fill("Proposta auditada");
    await modal.getByLabel("Dias para alertar parado em Triagem", { exact: true }).fill("366");
    expect((await salvar(true)).status()).toBe(400);
    await modal.getByLabel("Dias para alertar parado em Triagem", { exact: true }).fill("9");
    const linhaTriagem = modal.getByLabel("Dias para alertar parado em Triagem", { exact: true }).locator("xpath=ancestor::li[1]");
    await expect(linhaTriagem.getByRole("switch", { name: "Pergunta sobre conversão em cliente" })).not.toBeChecked();
    await linhaTriagem.getByRole("switch", { name: "Pergunta sobre conversão em cliente" }).click();
    await expect(linhaTriagem.getByRole("switch", { name: "Pergunta sobre conversão em cliente" })).toBeChecked();
    // Figma 02B: subir/descer ficam no menu "Mais ações" da etapa (renderizado dentro do diálogo).
    await linhaTriagem.getByRole("button", { name: "Ações de Triagem", exact: true }).click();
    await modal.getByRole("button", { name: "Descer Triagem", exact: true }).click();

    await modal.getByRole("tab", { name: "Etiquetas", exact: true }).click();
    await modal.getByRole("button", { name: "Nova etiqueta" }).click();
    await modal.getByLabel("Nome da etiqueta 1", { exact: true }).fill("Auditoria");
    await modal.getByRole("button", { name: "Nova etiqueta" }).click();
    await modal.getByLabel("Nome da etiqueta 2", { exact: true }).fill("auditoria");
    expect((await salvar(true)).status()).toBe(400);
    await expect(modal.getByRole("alert").filter({ hasText: "já existe uma etiqueta" })).toBeVisible();
    await modal.getByLabel("Nome da etiqueta 2", { exact: true }).fill("Revisar");

    await expect(modal.getByRole("tab", { name: "Equipe", exact: true })).toHaveCount(0);
    const criada = await salvar(true);
    expect(criada.status()).toBe(201);
    pipeline = await criada.json() as Pipeline;
    await expect(modal.getByRole("status")).toContainText("Alterações salvas.");
    await reabrir();

    await expect(modal.getByLabel("Nome do campo de valor", { exact: false })).toHaveValue("Receita prevista");
    await expect(modal.getByLabel("Descrição", { exact: true })).toHaveValue("Dados sintéticos para validar persistência.");
    await expect(modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Violeta", exact: true })).toHaveAttribute("aria-checked", "true");
    await modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Verde degradê", exact: true }).click();
    await modal.getByRole("tab", { name: "Etapas", exact: true }).click();
    await expect(modal.getByLabel("Nome da etapa 1", { exact: true })).toHaveValue("Proposta auditada");
    await expect(modal.getByLabel("Dias para alertar parado em Triagem", { exact: true })).toHaveValue("9");
    const linhaTriagemReaberta = modal.getByLabel("Dias para alertar parado em Triagem", { exact: true }).locator("xpath=ancestor::li[1]");
    await expect(linhaTriagemReaberta.getByRole("switch", { name: "Pergunta sobre conversão em cliente" })).toBeChecked();
    await modal.getByRole("tab", { name: "Etiquetas", exact: true }).click();
    await expect(modal.getByLabel("Nome da etiqueta 1", { exact: true })).toHaveValue("Auditoria");
    await expect(modal.getByLabel("Nome da etiqueta 2", { exact: true })).toHaveValue("Revisar");
    await modal.getByLabel("Nome da etiqueta 1", { exact: true }).fill("Auditado");
    const versaoAnterior = pipelineParaEdicao(pipeline);
    const editada = await salvar();
    expect(editada.status()).toBe(200);
    pipeline = await editada.json() as Pipeline;
    await expect(modal.getByRole("status")).toContainText("Alterações salvas.");
    await reabrir();
    await expect(modal.getByRole("radiogroup", { name: "Cor do pipeline" }).getByRole("radio", { name: "Verde degradê", exact: true })).toHaveAttribute("aria-checked", "true");
    await modal.getByRole("tab", { name: "Etiquetas", exact: true }).click();
    await expect(modal.getByLabel("Nome da etiqueta 1", { exact: true })).toHaveValue("Auditado");
    await expect(modal.getByRole("tab", { name: "Equipe", exact: true })).toHaveCount(0);

    const headers = { origin: new URL(page.url()).origin };
    const conflito = await page.request.put(`/api/pipelines/${pipeline.id}`, { headers, data: versaoAnterior });
    expect(conflito.status()).toBe(409);
    const equipeInvalida = await page.request.put(`/api/pipelines/${pipeline.id}`, {
      headers,
      data: { ...pipelineParaEdicao(pipeline), members: [{ userId: "00000000-0000-4000-8000-000000000099", role: "gestor" }] },
    });
    expect(equipeInvalida.status()).toBe(400);

    for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => modal.evaluate((dialogo) => {
        const botao = dialogo.querySelector('.config-rodape-acoes button:last-child')!;
        return dialogo.getBoundingClientRect().bottom - botao.getBoundingClientRect().bottom;
      })).toBeGreaterThanOrEqual(24);
    }
  } finally {
    if (pipeline) {
      const resposta = await page.request.post(`/api/pipelines/${pipeline.id}/arquivar`, { headers: { origin: new URL(page.url()).origin } });
      expect(resposta.ok()).toBe(true);
    }
  }
});

test("trocar a empresa de um pipeline com negócios pede confirmação e migra os negócios", async ({ page, request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  const { pipeline, arquivar } = await criarPipelineProprio(request, baseURL!, `Empresa E2E ${marcaDaExecucao()}`);
  try {
    const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
    const lead = await request.post("/api/leads", { headers, data: {
      pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, ownerId: pessoas.people[0]!.id, title: "Negócio sintético da troca", value: "726000.00",
      lead: { personType: "pj", name: "Lead sintético da troca", email: `troca-${crypto.randomUUID()}@teste.local` },
    } });
    expect(lead.ok(), await lead.text()).toBe(true);
    const negocio = (await lead.json()) as DealDetail;

    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
    await page.getByRole("button", { name: "Configurar pipelines", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Configurar pipelines" });
    await expect(modal.getByLabel("Nome do pipeline", { exact: false })).toHaveValue(pipeline.name);
    // Figma 02A: o cabeçalho soma o valor dos negócios abertos.
    await expect(modal.getByText("1 negócio · R$ 726 mil em aberto")).toBeVisible();
    const popup = page.getByRole("dialog", { name: "Trocar a empresa do pipeline?" });

    // Voltar não troca nada.
    await modal.getByRole("radio", { name: /^Waze Energia/ }).click();
    await expect(popup).toContainText("O negócio deste pipeline passa da Plugga para a Waze Energia ao salvar.");
    await popup.getByRole("button", { name: "Voltar", exact: true }).click();
    await expect(popup).toHaveCount(0);
    await expect(modal.getByRole("radio", { name: /^Plugga/ })).toBeChecked();

    // Confirmar troca no rascunho; salvar migra o pipeline e o negócio junto.
    await modal.getByRole("radio", { name: /^Waze Energia/ }).click();
    await popup.getByRole("button", { name: "Trocar empresa", exact: true }).click();
    await expect(modal.getByRole("radio", { name: /^Waze Energia/ })).toBeChecked();
    const gravacao = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith(`/api/pipelines/${pipeline.id}`));
    await modal.getByRole("button", { name: "Salvar alterações", exact: true }).click();
    expect((await gravacao).status()).toBe(200);
    const migrado: DealDetail = await (await request.get(`/api/leads/${negocio.id}`)).json();
    expect(migrado.companyId).toBe("waze");
    expect(migrado.pipelineId).toBe(pipeline.id);
  } finally {
    await arquivar();
  }
});

test("a API recusa trocar a empresa de um pipeline com negócios sem a confirmação", async ({ request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  const { pipeline, arquivar } = await criarPipelineProprio(request, baseURL!, `Empresa sem confirmação E2E ${marcaDaExecucao()}`);
  try {
    const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
    const lead = await request.post("/api/leads", { headers, data: {
      pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, ownerId: pessoas.people[0]!.id, title: "Negócio sintético sem confirmação",
      lead: { personType: "pj", name: "Lead sintético sem confirmação", email: `sem-confirmacao-${crypto.randomUUID()}@teste.local` },
    } });
    expect(lead.ok(), await lead.text()).toBe(true);
    const atual: Pipeline = (await (await request.get(`/api/pipelines?pipelineId=${pipeline.id}`)).json()).pipelines[0];
    const recusa = await request.put(`/api/pipelines/${pipeline.id}`, { headers, data: { ...pipelineParaEdicao(atual), companyId: "waze" } });
    expect(recusa.status()).toBe(400);
    expect(await recusa.text()).toContain("Confirme que eles passam para a outra empresa");
  } finally {
    await arquivar();
  }
});

test("excluir etapa com negócios pede o destino no pop-up e move os negócios ao salvar", async ({ page, request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin };
  const { pipeline, arquivar } = await criarPipelineProprio(request, baseURL!, `Etapas E2E ${marcaDaExecucao()}`);
  try {
    const [entrada, proposta] = pipeline.stages;
    const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
    const lead = await request.post("/api/leads", { headers, data: {
      pipelineId: pipeline.id, stageId: proposta!.id, ownerId: pessoas.people[0]!.id, title: "Negócio sintético da etapa",
      lead: { personType: "pj", name: "Lead sintético da etapa", email: `etapa-${crypto.randomUUID()}@teste.local` },
    } });
    expect(lead.ok(), await lead.text()).toBe(true);
    const negocio = (await lead.json()) as DealDetail;

    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}`);
    await page.getByRole("button", { name: "Configurar pipelines", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Configurar pipelines" });
    await modal.getByRole("tab", { name: "Etapas", exact: true }).click();
    await expect(modal.getByText("2 etapas", { exact: true })).toBeVisible();
    await modal.getByRole("button", { name: "Ações de Proposta", exact: true }).click();
    await modal.getByRole("button", { name: "Excluir Proposta", exact: true }).click();
    const exclusao = page.getByRole("dialog", { name: "Excluir Proposta" });
    await expect(exclusao).toContainText("O negócio desta etapa vai para a etapa escolhida ao salvar.");
    await exclusao.getByLabel("Etapa de destino").selectOption({ label: "Entrada" });
    await exclusao.getByRole("button", { name: "Excluir e mover", exact: true }).click();
    await expect(modal.locator('input[aria-label^="Nome da etapa "]')).toHaveCount(1);

    const gravacao = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().endsWith(`/api/pipelines/${pipeline.id}`));
    await modal.getByRole("button", { name: "Salvar alterações", exact: true }).click();
    expect((await gravacao).status()).toBe(200);
    const movido: DealDetail = await (await request.get(`/api/leads/${negocio.id}`)).json();
    expect(movido.stageId).toBe(entrada!.id);
  } finally {
    await arquivar();
  }
});
