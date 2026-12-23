import { expect, test, type APIRequestContext } from "@playwright/test";
import type { Deal, ListActivitiesResponse } from "@plugga/shared";

import { criarPipelineProprio } from "./support/pipeline-proprio";

// IP sintético próprio: as mutações deste spec têm o seu balde no limite da API.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.147" } });

const MUTATION_TIMEOUT_MS = 15_000;

async function atividadesDoNegocio(request: APIRequestContext, negocioId: string) {
  const resposta = await request.get(`/api/atividades?scope=target&dealId=${negocioId}&limit=50`);
  expect(resposta.ok(), await resposta.text()).toBe(true);
  return ((await resposta.json()) as ListActivitiesResponse).activities;
}

test.describe("Ações do negócio: duplicidade, registrar contato e mover etapa", () => {
  test("avisa a duplicidade ao criar, registra o contato como atividade concluída e move de etapa pelo pop-up", async ({ page, request, baseURL }) => {
    const marca = Date.now();
    const nome = `Ações E2E ${marca}`;
    const lead = `Lead ações ${marca}`;
    const email = `acoes-${marca}@example.com`;
    const { pipeline, arquivar } = await criarPipelineProprio(request, baseURL!, nome);
    try {
      await page.goto("/comercial/pipelines");
      await page.getByRole("combobox", { name: "Selecionar pipeline" }).selectOption(pipeline.id);
      await expect(page.getByRole("region", { name: `Negócios do pipeline ${nome}` })).toBeVisible();

      // Cria o primeiro lead.
      await page.getByRole("button", { name: "Novo lead em Entrada" }).click();
      const novo = page.getByRole("dialog", { name: "Novo lead", exact: true });
      await novo.getByLabel(/^Nome do lead \/ Razão Social( \*| \(obrigatório\))$/).fill(lead);
      await novo.getByLabel("E-mail", { exact: true }).fill(email);
      const cadastro = page.waitForResponse((resposta) => new URL(resposta.url()).pathname === "/api/leads" && resposta.request().method() === "POST");
      await novo.getByRole("button", { name: "Cadastrar lead" }).click();
      const respostaCadastro = await cadastro;
      expect(respostaCadastro.status()).toBe(201);
      const negocio = (await respostaCadastro.json()) as Deal;
      const card = page.getByRole("article", { name: `Lead ${lead}`, exact: true });
      await expect(card).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

      // Segundo lead com o mesmo e-mail: o aviso aparece, "Voltar" devolve ao formulário, "Abrir existente" abre a ficha.
      await page.getByRole("button", { name: "Novo lead em Entrada" }).click();
      const outro = page.getByRole("dialog", { name: "Novo lead", exact: true });
      await outro.getByLabel(/^Nome do lead \/ Razão Social( \*| \(obrigatório\))$/).fill(`Outro ${marca}`);
      await outro.getByLabel("E-mail", { exact: true }).fill(email);
      await outro.getByRole("button", { name: "Cadastrar lead" }).click();
      const duplicidade = page.getByRole("dialog", { name: "Possível duplicidade" });
      await expect(duplicidade).toContainText(`Já existe um lead com o e-mail ${email}`);
      // Duas linhas, como no Figma 245:100736: o lead e o negócio dele, ambos com o nome.
      await expect(duplicidade.getByText(lead, { exact: true })).toHaveCount(2);
      await duplicidade.getByRole("button", { name: "Voltar" }).click();
      await expect(duplicidade).toHaveCount(0);
      await outro.getByRole("button", { name: "Cadastrar lead" }).click();
      await expect(duplicidade).toHaveCount(0);
      await expect(page.getByRole("article", { name: `Lead Outro ${marca}`, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

      // Registrar contato grava uma atividade concluída do negócio.
      await card.getByRole("button", { name: `Ações de ${lead}` }).click();
      await page.getByRole("menuitem", { name: "Registrar contato" }).click();
      const contato = page.getByRole("dialog", { name: "Registrar contato" });
      await contato.getByRole("combobox", { name: "Resultado" }).click();
      await page.getByRole("option", { name: "Cliente interessado" }).click();
      await contato.getByLabel("Resumo", { exact: true }).fill("Pediu proposta por e-mail");
      const conclusao = page.waitForResponse((resposta) => /^\/api\/atividades\/[^/]+\/conclusao$/.test(new URL(resposta.url()).pathname) && resposta.request().method() === "POST");
      await contato.getByRole("button", { name: "Salvar contato" }).click();
      expect((await conclusao).status()).toBe(200);
      await expect(contato).toHaveCount(0);
      const atividades = await atividadesDoNegocio(request, negocio.id);
      expect(atividades).toHaveLength(1);
      expect(atividades[0]).toMatchObject({ type: "call", currentRound: { status: "done", outcome: { summary: "Cliente interessado: Pediu proposta por e-mail" } } });

      // Mover negócio: etapa atual → destino, pelo pop-up.
      await card.getByRole("button", { name: `Ações de ${lead}` }).click();
      await page.getByRole("menuitem", { name: "Mover negócio" }).click();
      const mover = page.getByRole("dialog", { name: "Mover negócio" });
      await expect(mover.getByLabel("Etapa atual", { exact: true })).toHaveValue("Entrada");
      await expect(mover.getByRole("combobox", { name: "Destino" })).toContainText("Proposta");
      await expect(mover.getByText("Contato · Telefone", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
      const etapa = page.waitForResponse((resposta) => new URL(resposta.url()).pathname === `/api/leads/${negocio.id}/etapa` && resposta.request().method() === "POST");
      await mover.getByRole("button", { name: "Confirmar mudança" }).click();
      expect((await etapa).status()).toBe(200);
      await expect(page.getByRole("region", { name: "Negócios em Proposta", exact: true }).getByRole("article", { name: `Lead ${lead}`, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    } finally {
      await arquivar();
    }
  });
});
