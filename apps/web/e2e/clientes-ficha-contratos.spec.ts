import { expect, test, type Page } from "@playwright/test";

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
  await cadastro.getByLabel("Telefone / WhatsApp", { exact: true }).fill("(92) 99999-0002");
  await cadastro.getByRole("button", { name: "Cadastrar cliente" }).click();
  const ficha = page.getByRole("dialog", { name: `Ficha de ${nome}` });
  await expect(ficha.getByRole("heading", { name: nome, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  await ficha.getByRole("tab", { name: "Contratos" }).click();
  return ficha;
}

test.describe("Ficha do cliente — aba Contratos", () => {
  test("estado vazio, novo contrato em 3 passos, lista com dado real e exclusão indisponível", async ({ page }) => {
    const nome = `Cliente E2E Contratos ${Date.now()}`;
    const ficha = await abrirContratosDeUmClienteNovo(page, nome);

    // Vazio: ícone, título e texto; a ação "Novo contrato" fica no cabeçalho da ficha.
    await expect(ficha.getByRole("heading", { name: "Nenhum contrato ainda" })).toBeVisible();
    await ficha.getByRole("button", { name: "Novo contrato" }).click();

    const modal = page.getByRole("dialog", { name: "Novo contrato" });
    await expect(modal.getByRole("heading", { name: "Novo contrato" })).toBeVisible();
    await expect(modal.getByText("Arraste o contrato em PDF aqui")).toBeVisible();

    // Arquivo que não é PDF é recusado; PDF pequeno entra.
    await modal.getByLabel("Arquivo do contrato em PDF").setInputFiles({ name: "planilha.xlsx", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("x") });
    await expect(modal.getByRole("alert").getByText("Escolha um arquivo em PDF.")).toBeVisible();
    await modal.getByLabel("Arquivo do contrato em PDF").setInputFiles({ name: "contrato-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") });
    await expect(modal.getByText("contrato-e2e.pdf")).toBeVisible();

    // Passo 2: sem serviço de IA, a tela diz isso e não simula progresso nem dados.
    await modal.getByRole("button", { name: "Continuar" }).click();
    await expect(modal.getByRole("heading", { name: "Análise indisponível" })).toBeVisible();
    await expect(modal.getByText(/\d+%/)).toHaveCount(0);

    // Passo 3: contratante e CNPJ vêm do cliente (somente leitura); "Assinar até" é gravado.
    await modal.getByRole("button", { name: "Revisar dados" }).click();
    await expect(modal.getByLabel("Contratante")).toHaveValue(nome);
    await expect(modal.getByLabel("Contratante")).toHaveJSProperty("readOnly", true);
    await expect(modal.getByLabel("CNPJ", { exact: true })).toHaveJSProperty("readOnly", true);
    await modal.getByRole("button", { name: "Voltar" }).click();
    await expect(modal.getByRole("heading", { name: "Análise indisponível" })).toBeVisible();
    await modal.getByRole("button", { name: "Revisar dados" }).click();
    await modal.getByLabel("Assinar até").fill("2027-01-15");
    await modal.getByRole("button", { name: "Criar contrato" }).click();

    // Volta para a lista com o contrato real: situação "Rascunho" e a data prevista da próxima ação.
    await expect(modal).toBeHidden({ timeout: MUTATION_TIMEOUT_MS });
    const detalhe = ficha.getByRole("region", { name: "Detalhe do contrato" });
    await expect(detalhe.getByText("Rascunho")).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(detalhe.getByText("Prevista para 15/01/2027")).toBeVisible();
    await expect(ficha.getByText("1 contrato", { exact: true })).toBeVisible();

    // Sem PDF na API, o download fica desabilitado; excluir abre o pop-up, mas a ação segue desabilitada.
    await expect(detalhe.getByRole("button", { name: "Baixar PDF" })).toBeDisabled();
    // Rascunho não tem documento a baixar nem lembrete a reenviar: o botão do rodapé do detalhe não aparece.
    await expect(detalhe.getByRole("button", { name: "Reenviar lembrete" })).toHaveCount(0);
    await detalhe.getByRole("button", { name: "Excluir contrato" }).click();
    const popup = page.getByRole("dialog", { name: "Excluir contrato?" });
    await expect(popup.getByRole("button", { name: "Excluir" })).toBeDisabled();
    await popup.getByRole("button", { name: "Cancelar" }).click();
    await expect(popup).toBeHidden();
    await expect(detalhe).toBeVisible();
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
