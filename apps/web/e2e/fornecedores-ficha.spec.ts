import { expect as expectPadrao, test } from "@playwright/test";

import { bloquearTerceiros } from "./support/sem-terceiros";
import { marcaDaExecucao } from "./support/execucao";

/**
 * Fornecedores (PLU-326 e PLU-334) na tela do Figma: detalhes com números,
 * contato e empresa, histórico de cotações, pagamento mascarado e auditado,
 * cadastro em dois passos e inativação com confirmação. Dados sintéticos.
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.231" } });
const expect = expectPadrao.configure({ timeout: 15_000 });

test("detalhes do fornecedor mostram números, endereço e pagamento mascarado", async ({ page, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const sufixo = Date.now().toString(36);
  // A marca da execução: o globalTeardown apaga ao final o que este spec criou.
  const nome = `Ficha ${marcaDaExecucao()} ${sufixo} (sintético)`;
  const criado = await page.request.post("/api/suprimentos/fornecedores", {
    headers: { origin },
    data: {
      nome, categoria: "material_eletrico", telefone: "92999990001", email: "ficha@exemplo.invalid",
      cep: "69005000", logradouro: "Av. Exemplo", numero: "100", bairro: "Centro", cidade: "Manaus", uf: "AM",
      formasDePagamento: ["pix"], chavePix: `chave-e2e-${sufixo}-7788`,
    },
  });
  expect(criado.status(), await criado.text()).toBe(201);
  const { id } = (await criado.json()) as { id: string };

  const pedidos: unknown[] = [];
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/dados-de-pagamento/revelar")) pedidos.push(r.postDataJSON()); });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.goto(`/suprimentos/fornecedores?fornecedor=${id}`);
  const ficha = page.getByRole("dialog", { name: `Fornecedor ${nome}` });
  await expect(ficha.getByRole("heading", { name: nome })).toBeVisible();

  // Visão geral: sem compra nem cotação, nada de zero inventado; contato, WhatsApp e endereço.
  await expect(ficha.getByText(/Nenhuma compra concluída em \d{4}\./)).toBeVisible();
  await expect(ficha.getByRole("region", { name: "Vitórias" })).toContainText("Nenhuma cotação enviada ainda.");
  await expect(ficha.getByRole("region", { name: "Entrega" })).toContainText("Sem prazo informado");
  await expect(ficha.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/5592999990001");
  await expect(ficha.getByRole("region", { name: "Contato" })).toContainText("(92) 99999-0001");
  await expect(ficha.getByRole("region", { name: "Empresa" })).toContainText("Av. Exemplo, 100 · Centro · Manaus, AM · 69005-000");

  // Cotações: sem nenhuma ainda.
  await ficha.getByRole("tab", { name: "Cotações" }).click();
  await expect(ficha.getByText("Nenhuma cotação com este fornecedor ainda.")).toBeVisible();

  // Pagamento: escondido por padrão, Mostrar revela e Ocultar volta.
  await ficha.getByRole("tab", { name: "Pagamento" }).click();
  await expect(ficha.getByText("•••• 7788")).toBeVisible();
  // A máscara é de verdade: a chave completa não chega ao navegador antes de Mostrar.
  expect(await page.content()).not.toContain(`chave-e2e-${sufixo}`);
  await expect(ficha.getByText(`chave-e2e-${sufixo}-7788`)).toHaveCount(0);
  await ficha.getByRole("button", { name: "Mostrar Chave PIX" }).click();
  await expect(ficha.getByText(`chave-e2e-${sufixo}-7788`)).toBeVisible();
  await ficha.getByRole("button", { name: "Ocultar Chave PIX" }).click();
  await expect(ficha.getByText("•••• 7788")).toBeVisible();
  // Nada fica guardado: mostrar de novo e copiar voltam à API, e cada pedido é auditado.
  await ficha.getByRole("button", { name: "Mostrar Chave PIX" }).click();
  await expect(ficha.getByText(`chave-e2e-${sufixo}-7788`)).toBeVisible();
  await ficha.getByRole("button", { name: "Copiar Chave PIX" }).click();
  await expect.poll(() => pedidos.length).toBe(3);
  expect(pedidos).toEqual([{ motivo: "mostrar", campo: "pix" }, { motivo: "mostrar", campo: "pix" }, { motivo: "copiar", campo: "pix" }]);

  // Editar abre o formulário com o endereço e, auditado, o pagamento completo.
  await ficha.getByRole("button", { name: "Editar fornecedor" }).click();
  const form = page.getByRole("dialog", { name: "Editar fornecedor" });
  await form.getByRole("tab", { name: "Pagamento e endereço" }).click();
  await expect(form.getByLabel("CEP")).toHaveValue("69005-000");
  await expect(form.getByLabel("Endereço", { exact: true })).toHaveValue("Av. Exemplo");
  await expect(form.getByLabel("Número")).toHaveValue("100");
  await expect(form.getByRole("textbox", { name: "Chave PIX" })).toHaveValue(`chave-e2e-${sufixo}-7788`);
  expect(pedidos.at(-1)).toEqual({ motivo: "editar" });
});

test("cadastra em dois passos, inativa com confirmação e reativa", async ({ page }) => {
  await bloquearTerceiros(page);
  const nome = `Novo ${marcaDaExecucao()} ${Date.now().toString(36)} (sintético)`;
  await page.goto("/suprimentos/fornecedores");
  await page.getByRole("button", { name: "Novo fornecedor" }).click();
  const form = page.getByRole("dialog", { name: "Novo fornecedor" });
  // O primeiro passo não segue sem nome e categoria.
  await form.getByRole("button", { name: "Continuar" }).click();
  await expect(form.getByText("Informe a razão social ou o nome.")).toBeVisible();
  await expect(form.getByText("Escolha a categoria.")).toBeVisible();
  await form.getByLabel("Razão social").fill(nome);
  await form.getByRole("combobox", { name: "Categoria" }).click();
  await page.getByRole("option", { name: "Serviço" }).click();
  await form.getByRole("button", { name: "Continuar" }).click();
  await form.getByText("PIX", { exact: true }).click();
  await form.getByRole("button", { name: "Cadastrar fornecedor" }).click();

  // Depois de cadastrar, os detalhes abrem sozinhos.
  const ficha = page.getByRole("dialog", { name: `Fornecedor ${nome}` });
  await expect(ficha.getByRole("heading", { name: nome })).toBeVisible();
  await ficha.getByRole("button", { name: "Fechar" }).click();
  await expect(ficha).toHaveCount(0);

  await page.getByRole("searchbox").fill(nome);
  const card = page.getByRole("article", { name: `Fornecedor ${nome}` });
  await expect(page.getByRole("article")).toHaveCount(1);
  await card.getByRole("button", { name: `Mais ações de ${nome}` }).click();
  await page.getByRole("menuitem", { name: "Inativar fornecedor" }).click();
  const confirmacao = page.getByRole("dialog", { name: "Inativar este fornecedor?" });
  await confirmacao.getByRole("button", { name: "Inativar" }).click();
  await expect(card.getByText("Inativo", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: `Mais ações de ${nome}` }).click();
  await page.getByRole("menuitem", { name: "Reativar fornecedor" }).click();
  await expect(card.getByText("Inativo", { exact: true })).toHaveCount(0);
});
