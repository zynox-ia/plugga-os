import { expect, test, type Page } from "@playwright/test";

// Telefone único por execução (a API aponta cadastros com o mesmo telefone).
const telefoneUnico = () => `(92) 9${String(Math.floor(Math.random() * 1e4)).padStart(4, "0")}-${String(Date.now()).slice(-4)}`;

const MUTATION_TIMEOUT_MS = 30_000;

const algarismo = () => Math.floor(Math.random() * 10);
function digitoVerificador(base: number[], pesos: number[]): number {
  const resto = base.reduce((soma, d, i) => soma + d * pesos[i]!, 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
}
function gerarCnpj(): string {
  const base = [9, 9, 9, 9, 8, ...Array.from({ length: 7 }, algarismo)];
  const d1 = digitoVerificador(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, digitoVerificador([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])].join("");
}

/** Cadastra um cliente sintético (sem negócio) e devolve a ficha aberta. */
async function abrirFichaDeUmClienteNovo(page: Page, nome: string) {
  await page.goto("/clientes");
  await page.getByRole("button", { name: "+ Novo cliente" }).click();
  const cadastro = page.getByRole("dialog", { name: "Novo cliente" });
  await cadastro.getByLabel("Nome do cliente / Razão social").fill(nome);
  await cadastro.getByLabel("CNPJ", { exact: true }).fill(gerarCnpj());
  await cadastro.getByLabel("Telefone / WhatsApp", { exact: true }).fill(telefoneUnico());
  await cadastro.getByRole("button", { name: "Cadastrar cliente" }).click();
  const ficha = page.getByRole("dialog", { name: `Ficha de ${nome}` });
  await expect(ficha.getByRole("heading", { name: nome, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  return ficha;
}

test.describe("Ficha do cliente — abas Projetos e Propostas (cliente sem negócio)", () => {
  test.beforeEach(() => { test.setTimeout(120_000); });

  test("Projetos desenha o resumo e o gráfico do Figma, com — onde a API não traz dado, e o Novo projeto valida as 2 etapas", async ({ page }) => {
    const nome = `Cliente E2E Projetos ${Date.now()}`;
    const ficha = await abrirFichaDeUmClienteNovo(page, nome);
    await ficha.getByRole("tab", { name: "Projetos" }).click();

    // Resumo "Geração estimada": o dado ainda não existe na API, então aparece "—", nunca um número inventado.
    const resumo = ficha.getByRole("region", { name: "Geração estimada" });
    await expect(resumo.getByRole("heading", { name: "Geração estimada", exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(resumo.getByText("kWh/mês")).toBeVisible();
    await expect(resumo.getByText("— kWp instalados · 0 projetos")).toBeVisible();
    await expect(resumo.getByText("— kWp em proposta")).toBeVisible();
    await expect(resumo.getByRole("heading", { name: /^Geração mensal estimada · \d{4}$/ })).toBeVisible();
    await expect(resumo.getByRole("img", { name: /^Geração mensal estimada\. .* · — kWh$/ })).toBeVisible();

    // Lista vazia: ícone, título e texto, sem botão (a ação está no cabeçalho).
    await expect(ficha.getByRole("heading", { name: "Projetos do cliente" })).toBeVisible();
    await expect(ficha.getByText("Nenhum projeto ainda")).toBeVisible();

    // O botão do cabeçalho existe e está habilitado, como no Figma.
    const novo = ficha.getByRole("button", { name: "Novo projeto" });
    await expect(novo).toBeEnabled();
    await novo.click();
    const modal = page.getByRole("dialog", { name: "Novo projeto" });
    await expect(modal.getByText("Cadastre um projeto solar para este cliente.")).toBeVisible();

    // Etapa 1: continuar vazio acusa os campos obrigatórios e não avança.
    await modal.getByRole("button", { name: "Continuar" }).click();
    await expect(modal.getByRole("button", { name: /^02\s*Unidades e contas$/ })).not.toHaveAttribute("aria-current", "step");
    await expect(modal.getByRole("alert").first()).toBeVisible();

    await modal.locator("#projeto-instalacao").click();
    await page.getByRole("option", { name: "Comercial", exact: true }).click();
    await modal.locator("#projeto-telhado").click();
    await page.getByRole("option", { name: "Laje", exact: true }).click();
    await modal.getByLabel(/Consumo médio \(kWh\)/).fill("8400");
    await modal.getByLabel(/Área disponível \(m²\)/).fill("420");
    await modal.getByLabel(/Potência estimada \(kWp\)/).fill("62");
    await modal.getByLabel(/Investimento estimado \(R\$\)/).fill("312000");
    await modal.getByRole("button", { name: "Continuar" }).click();

    // Etapa 2: UC principal e beneficiárias, contas de energia.
    await expect(modal.getByText("Informe a UC principal e, se houver, as beneficiárias.")).toBeVisible();
    await modal.getByRole("button", { name: "Adicionar UC beneficiária" }).click();
    await expect(modal.getByLabel("UC beneficiária 1")).toBeVisible();
    await modal.getByRole("button", { name: "Remover unidade 1" }).click();
    await expect(modal.getByLabel("UC beneficiária 1")).toHaveCount(0);

    // Sem negócio Solar em aberto não há onde gravar o projeto: o modal explica, não finge que criou.
    await modal.getByLabel("UC principal").fill("1234567-8");
    await modal.getByRole("button", { name: "Criar projeto" }).click();
    await expect(modal.getByRole("alert").getByText("Este cliente não tem negócio em aberto do processo Solar.")).toBeVisible();
    await modal.getByRole("button", { name: "Voltar" }).click();
    await expect(modal.getByLabel(/Consumo médio \(kWh\)/)).toHaveValue("8400");
    await modal.getByRole("button", { name: "Cancelar" }).click();
    await expect(modal).toBeHidden();
    await expect(ficha.getByText("Nenhum projeto ainda")).toBeVisible();
  });

  test("Propostas mostra o estado vazio e a ação Nova proposta habilitada, que leva ao Pipelines quando não há negócio", async ({ page }) => {
    const nome = `Cliente E2E Propostas ${Date.now()}`;
    const ficha = await abrirFichaDeUmClienteNovo(page, nome);
    await ficha.getByRole("tab", { name: "Propostas" }).click();

    await expect(ficha.getByRole("heading", { name: "Propostas enviadas" })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(ficha.getByText("Nenhuma proposta ainda")).toBeVisible();
    // Sem propostas não há resumo nem gráfico para desenhar (nada é inventado).
    await expect(ficha.getByRole("region", { name: "Valor proposto" })).toHaveCount(0);

    const nova = ficha.getByRole("button", { name: "Nova proposta" });
    await expect(nova).toBeEnabled();
    await nova.click();
    await expect(page).toHaveURL(/\/comercial\/pipelines/, { timeout: 60_000 });
  });
});
