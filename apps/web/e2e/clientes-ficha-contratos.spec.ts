import { expect, test, type Page } from "@playwright/test";

// Telefone único por execução (a API aponta cadastros com o mesmo telefone).
const telefoneUnico = () => `(92) 9${String(Math.floor(Math.random() * 1e4)).padStart(4, "0")}-${String(Date.now()).slice(-4)}`;

const MUTATION_TIMEOUT_MS = 15_000;

const algarismo = () => Math.floor(Math.random() * 10);
function digitoVerificador(base: number[], pesos: number[]): number {
  const resto = base.reduce((soma, d, i) => soma + d * pesos[i]!, 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
}
function gerarCnpj(): string {
  const base = [9, 9, 9, 9, 9, ...Array.from({ length: 7 }, algarismo)];
  const d1 = digitoVerificador(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, digitoVerificador([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])].join("");
}

async function abrirContratosDeUmClienteNovo(page: Page, nome: string) {
  await page.goto("/clientes");
  await page.getByRole("button", { name: "+ Novo cliente" }).click();
  const cadastro = page.getByRole("dialog", { name: "Novo cliente" });
  await cadastro.getByLabel("Nome do cliente / Razão social").fill(nome);
  await cadastro.getByLabel("CNPJ", { exact: true }).fill(gerarCnpj());
  await cadastro.getByLabel("Telefone / WhatsApp", { exact: true }).fill(telefoneUnico());
  await cadastro.getByRole("button", { name: "Cadastrar cliente" }).click();
  const ficha = page.getByRole("dialog", { name: `Ficha de ${nome}` });
  await expect(ficha.getByRole("heading", { name: nome, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  await ficha.getByRole("tab", { name: "Contratos" }).click();
  return ficha;
}

test.describe("Ficha do cliente — aba Contratos", () => {
  test("estado vazio, novo contrato nos 3 passos do Figma, lista com dado real e exclusão de rascunho", async ({ page }) => {
    test.setTimeout(90_000); // o dev em modo watch fica lento com outros agentes editando
    const nome = `Cliente E2E Contratos ${Date.now()}`;
    const ficha = await abrirContratosDeUmClienteNovo(page, nome);

    // Vazio: ícone, título e texto; a ação "Novo contrato" fica no cabeçalho da ficha.
    await expect(ficha.getByRole("heading", { name: "Nenhum contrato ainda" })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await ficha.getByRole("button", { name: "Novo contrato" }).click();

    // Passo 1: nome, área de PDF e o selo "A IA lê o PDF…"; o botão é "Analisar com IA".
    const modal = page.getByRole("dialog", { name: "Novo contrato" });
    await expect(modal.getByRole("heading", { name: "Novo contrato" })).toBeVisible();
    await expect(modal.getByText("Arraste o contrato em PDF aqui")).toBeVisible();
    await expect(modal.getByText("A IA lê o PDF e preenche os dados do contrato")).toBeVisible();
    await modal.getByLabel("Nome do contrato").fill("Contrato E2E · 20 kWp");

    // Arquivo que não é PDF é recusado; PDF pequeno entra.
    await modal.getByLabel("Arquivo do contrato em PDF").setInputFiles({ name: "planilha.xlsx", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("x") });
    await expect(modal.getByRole("alert").getByText("Escolha um arquivo em PDF.")).toBeVisible();
    await modal.getByLabel("Arquivo do contrato em PDF").setInputFiles({ name: "contrato-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") });
    await expect(modal.getByText("contrato-e2e.pdf")).toBeVisible();

    // Passo 2: "Lendo o contrato…", progresso e "Dados encontrados". Só contam os dados que existem de verdade
    // (contratante e CNPJ do cadastro + o nome digitado): 3 de 6, 50%. O próximo dado fica "lendo" e o resto aguardando.
    await modal.getByRole("button", { name: "Analisar com IA" }).click();
    await expect(modal.getByRole("heading", { name: "Lendo o contrato…" })).toBeVisible();
    await expect(modal.getByText("Identificando partes, valores e prazos.")).toBeVisible();
    await expect(modal.getByRole("progressbar", { name: "Leitura do contrato" })).toHaveAttribute("aria-valuenow", "50");
    await expect(modal.getByText("50%", { exact: true })).toBeVisible();
    await expect(modal.getByText("3 de 6")).toBeVisible();
    const dados = modal.getByRole("list", { name: "Dados encontrados" });
    await expect(dados.getByText(nome)).toBeVisible();
    await expect(dados.getByRole("img", { name: "Encontrado" })).toHaveCount(3);
    await expect(dados.getByRole("img", { name: "Lendo" })).toHaveCount(1);
    await expect(dados.getByRole("img", { name: "Aguardando" })).toHaveCount(2);

    // Passo 3: banner, marcas "✦ IA", "Confira" em Assinar até; contratante e CNPJ vêm do cliente (somente leitura).
    await modal.getByRole("button", { name: "Revisar dados" }).click();
    await expect(modal.getByText("Análise concluída")).toBeVisible();
    await expect(modal.getByText("✦ IA")).toHaveCount(5);
    await expect(modal.getByText("Confira", { exact: true })).toBeVisible();
    await expect(modal.getByLabel("Nome do contrato")).toHaveValue("Contrato E2E · 20 kWp");
    await expect(modal.getByLabel("Contratante")).toHaveValue(nome);
    await expect(modal.getByLabel("Contratante")).toHaveJSProperty("readOnly", true);
    await expect(modal.getByLabel("CNPJ", { exact: true })).toHaveJSProperty("readOnly", true);
    await expect(modal.getByRole("combobox", { name: "Proposta de origem" })).toBeVisible();
    await modal.getByLabel("Valor (R$)").fill("5290000");
    await expect(modal.getByLabel("Valor (R$)")).toHaveValue("R$ 52.900,00");
    await modal.getByRole("button", { name: "Voltar" }).click();
    await expect(modal.getByRole("heading", { name: "Lendo o contrato…" })).toBeVisible();
    await expect(modal.getByText("4 de 6")).toBeVisible();
    await modal.getByRole("button", { name: "Revisar dados" }).click();
    await modal.getByLabel("Assinar até").fill("15/01/2027");
    await modal.getByRole("button", { name: "Criar contrato" }).click();

    // Volta para a lista com o contrato real: situação "Rascunho"; o que a API ainda não devolve sai como "—".
    await expect(modal).toBeHidden({ timeout: MUTATION_TIMEOUT_MS });
    const detalhe = ficha.getByRole("region", { name: "Detalhe do contrato" });
    await expect(detalhe.getByText("Rascunho")).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(detalhe.getByText("Valor do contrato")).toBeVisible();
    await expect(ficha.getByText("1 contrato", { exact: false })).toBeVisible();
    await expect(detalhe.getByRole("button", { name: "Reenviar lembrete" })).toHaveCount(0);

    // Excluir rascunho: o pop-up do Figma chama o DELETE da API e o contrato some da lista.
    await detalhe.getByRole("button", { name: "Excluir contrato" }).click();
    const popup = page.getByRole("dialog", { name: "Excluir contrato?" });
    await expect(popup.getByText("O envio pelo Autentic será cancelado.")).toBeVisible();
    await popup.getByRole("button", { name: "Cancelar" }).click();
    await expect(popup).toBeHidden();
    await expect(detalhe).toBeVisible();
    await detalhe.getByRole("button", { name: "Excluir contrato" }).click();
    await page.getByRole("dialog", { name: "Excluir contrato?" }).getByRole("button", { name: "Excluir", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Excluir contrato?" })).toBeHidden({ timeout: MUTATION_TIMEOUT_MS });
    await expect(ficha.getByRole("heading", { name: "Nenhum contrato ainda" })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  });

  test("no celular o novo contrato abre como folha de 358 px e o fechar volta à ficha", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const nome = `Cliente E2E Contratos Mobile ${Date.now()}`;
    const ficha = await abrirContratosDeUmClienteNovo(page, nome);
    await ficha.getByRole("button", { name: "Novo contrato" }).click();
    const modal = page.getByRole("dialog", { name: "Novo contrato" });
    await expect(modal).toBeVisible();
    await expect.poll(async () => Math.round((await modal.boundingBox())?.width ?? 0)).toBe(358);
    await modal.getByRole("button", { name: "Fechar" }).click();
    await expect(modal).toBeHidden();
    await expect(ficha.getByRole("heading", { name: "Nenhum contrato ainda" })).toBeVisible();
  });
});
