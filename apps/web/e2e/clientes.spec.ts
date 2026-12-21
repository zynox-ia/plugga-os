import { expect, test, type Locator, type Page } from "@playwright/test";

// Telefone único por execução (a API aponta cadastros com o mesmo telefone).
const telefoneUnico = () => `(92) 9${String(Math.floor(Math.random() * 1e4)).padStart(4, "0")}-${String(Date.now()).slice(-4)}`;

const MUTATION_TIMEOUT_MS = 15_000;

// Documentos da faixa sintética do projeto (scripts/dados-sinteticos.mjs: CNPJ 99999…, CPF 999999…),
// gerados a cada execução com dígito verificador válido.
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
function gerarCpf(): string {
  const base = [9, 9, 9, 9, 9, 9, ...Array.from({ length: 3 }, algarismo)];
  const d1 = digitoVerificador(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, digitoVerificador([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])].join("");
}

async function preencherCadastro(dialogo: Locator, dados: { tipo?: "Pessoa física"; nome: string; documento?: string; telefone?: string; email?: string }) {
  if (dados.tipo) {
    await dialogo.getByRole("combobox", { name: "Tipo de pessoa", exact: true }).click();
    await dialogo.page().getByRole("option", { name: "Pessoa Física (PF)", exact: true }).click();
  }
  await dialogo.getByLabel("Nome do cliente / Razão social").fill(dados.nome);
  if (dados.documento) await dialogo.getByLabel(dados.tipo ? "CPF" : "CNPJ", { exact: true }).fill(dados.documento);
  if (dados.telefone) await dialogo.getByLabel("Telefone / WhatsApp", { exact: true }).fill(dados.telefone);
  if (dados.email) await dialogo.getByLabel("E-mail", { exact: true }).fill(dados.email);
}

async function cadastrar(page: Page, dados: { tipo?: "Pessoa física"; nome: string; documento?: string; telefone?: string; email?: string }) {
  await page.goto("/clientes");
  await page.getByRole("button", { name: "+ Novo cliente" }).click();
  const dialogo = page.getByRole("dialog", { name: "Novo cliente" });
  await preencherCadastro(dialogo, dados);
  await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();
  const ficha = page.getByRole("dialog", { name: `Ficha de ${dados.nome}` });
  await expect(ficha.getByRole("heading", { name: dados.nome, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  return ficha;
}

test.describe("Clientes — cadastro único (PLU-268)", () => {
  test("busca sem correspondência mostra o estado vazio, não dado simulado", async ({ page }) => {
    await page.goto("/clientes?q=zzz-sem-correspondencia-zzz");
    await expect(page.getByText("Nenhum cliente encontrado para a busca.")).toBeVisible();
  });

  test("exige telefone ou e-mail e cadastra prospect PJ sem documento", async ({ page }) => {
    const nome = `Cliente E2E ${Date.now()}`;
    await page.goto("/clientes");
    await page.getByRole("button", { name: "+ Novo cliente" }).click();
    const dialogo = page.getByRole("dialog", { name: "Novo cliente" });
    await dialogo.getByLabel("Nome do cliente / Razão social").fill(nome);
    await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();
    await expect(dialogo.getByRole("alert").getByText("Informe pelo menos um telefone ou e-mail.", { exact: true })).toBeVisible();

    await dialogo.getByLabel("Telefone / WhatsApp", { exact: true }).fill(telefoneUnico());
    await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();

    const ficha = page.getByRole("dialog", { name: `Ficha de ${nome}` });
    await expect(ficha.getByRole("heading", { name: nome, exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(page).toHaveURL(/[?&]cliente=/);

    // O mesmo endereço reabre a mesma ficha (link compartilhável).
    await page.goto(page.url());
    await expect(page.getByRole("dialog", { name: `Ficha de ${nome}` }).getByRole("heading", { name: nome, exact: true })).toBeVisible();
  });

  test("adiciona contatos a um cliente PJ e troca o principal", async ({ page }) => {
    const ficha = await cadastrar(page, { nome: `Cliente E2E Contatos ${Date.now()}`, email: `e2e-${Date.now()}@teste.local` });

    await ficha.getByRole("tab", { name: "Perfil" }).click();
    await ficha.getByRole("button", { name: "Novo contato" }).click();
    const novo = page.getByRole("dialog", { name: "Adicionar contato" });
    await novo.getByLabel("Nome completo").fill("Juliana Prado");
    await novo.getByLabel("Setor").fill("Decisor");
    await novo.getByRole("button", { name: "Adicionar contato" }).click();
    const juliana = ficha.getByRole("listitem", { name: "Contato Juliana Prado" });
    await expect(juliana.getByText("Principal", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

    await ficha.getByRole("button", { name: "Novo contato" }).click();
    await page.getByRole("dialog", { name: "Adicionar contato" }).getByLabel("Nome completo").fill("Rodrigo Lima");
    await page.getByRole("dialog", { name: "Adicionar contato" }).getByRole("button", { name: "Adicionar contato" }).click();
    const rodrigo = ficha.getByRole("listitem", { name: "Contato Rodrigo Lima" });
    await expect(rodrigo).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    // O Figma troca o contato principal pelo interruptor do modal Editar contato (não há "Tornar principal" no menu).
    await rodrigo.getByRole("button", { name: "Ações do contato Rodrigo Lima" }).click();
    await expect(page.getByRole("menuitem", { name: "Tornar principal" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Editar contato" }).click();
    const principal = page.getByRole("dialog", { name: "Editar contato" });
    await principal.getByText("Contato principal", { exact: true }).click();
    await principal.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(rodrigo.getByText("Principal", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(juliana.getByText("Principal", { exact: true })).toHaveCount(0);

    // Editar e remover pelo menu do contato.
    await rodrigo.getByRole("button", { name: "Ações do contato Rodrigo Lima" }).click();
    await page.getByRole("menuitem", { name: "Editar contato" }).click();
    const edicao = page.getByRole("dialog", { name: "Editar contato" });
    await edicao.getByLabel("Cargo / função").fill("Engenheiro");
    await edicao.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(rodrigo.getByText(/Engenheiro/)).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

    await juliana.getByRole("button", { name: "Ações do contato Juliana Prado" }).click();
    await page.getByRole("menuitem", { name: "Remover contato" }).click();
    await page.getByRole("dialog", { name: "Remover Juliana Prado?" }).getByRole("button", { name: "Remover", exact: true }).click();
    await expect(juliana).toHaveCount(0, { timeout: MUTATION_TIMEOUT_MS });
  });

  test("preenche o endereço pelo CEP e salva o complemento informado", async ({ page }) => {
    const nome = `Cliente E2E CEP ${Date.now()}`;
    await page.route("**/api/cep/69000000", (route) => route.fulfill({ json: {
      logradouro: "Rua Sintética",
      bairro: "Bairro de Teste",
      cidade: "Manaus",
      uf: "AM",
      complemento: "Complemento da consulta",
    } }));
    const ficha = await cadastrar(page, { nome, email: `e2e-cep-${Date.now()}@teste.local` });
    await ficha.getByRole("button", { name: "Editar", exact: true }).click();
    await ficha.getByLabel("Complemento", { exact: true }).fill("Sala sintética 2");
    await ficha.getByLabel("CEP", { exact: true }).fill("69000000");
    await expect(ficha.getByLabel("CEP", { exact: true })).toHaveValue("69000-000");
    await expect(ficha.getByLabel("Rua e número")).toHaveValue("Rua Sintética");
    await expect(ficha.getByLabel("Bairro", { exact: true })).toHaveValue("Bairro de Teste");
    await expect(ficha.getByLabel("Cidade", { exact: true })).toHaveValue("Manaus");
    await expect(ficha.getByRole("combobox", { name: "Estado", exact: true })).toHaveText("AM");
    await expect(ficha.getByLabel("Complemento", { exact: true })).toHaveValue("Sala sintética 2");
    const edicao = page.waitForResponse((resposta) => resposta.request().method() === "PATCH"
      && /\/api\/clientes\/[^/]+$/.test(new URL(resposta.url()).pathname));
    await ficha.getByRole("button", { name: "Salvar alterações" }).click();
    const resposta = await edicao;
    expect(resposta.ok()).toBe(true);
    expect(resposta.request().postDataJSON()).toMatchObject({
      postalCode: "69000000", street: "Rua Sintética", district: "Bairro de Teste",
      city: "Manaus", state: "AM", addressComplement: "Sala sintética 2",
    });
    await expect(ficha.getByText("Rua Sintética", { exact: false })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  });

  test("bloqueia CNPJ repetido com o pop-up Cadastro encontrado e abre a ficha existente", async ({ page }) => {
    const cnpj = gerarCnpj();
    const nome = `Cliente E2E CNPJ ${Date.now()}`;
    await cadastrar(page, { nome, documento: cnpj, email: `e2e-cnpj-${Date.now()}@teste.local` });

    await page.goto("/clientes");
    await page.getByRole("button", { name: "+ Novo cliente" }).click();
    const dialogo = page.getByRole("dialog", { name: "Novo cliente" });
    await preencherCadastro(dialogo, { nome: `${nome} repetido`, documento: cnpj, email: `e2e-cnpj-2-${Date.now()}@teste.local` });
    await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();
    const aviso = page.getByRole("dialog", { name: "Cadastro encontrado" });
    await expect(aviso).toContainText("Já existe um cliente com o CNPJ");
    await expect(aviso).toContainText(nome);
    await aviso.getByRole("button", { name: "Voltar", exact: true }).click();
    await expect(aviso).toHaveCount(0);
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();
    await page.getByRole("dialog", { name: "Cadastro encontrado" }).getByRole("button", { name: "Ver cadastro", exact: true }).click();
    await expect(page.getByRole("dialog", { name: `Ficha de ${nome}` })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  });

  test("valida CNPJ inválido no cadastro antes de enviar", async ({ page }) => {
    await page.goto("/clientes");
    await page.getByRole("button", { name: "+ Novo cliente" }).click();
    const dialogo = page.getByRole("dialog", { name: "Novo cliente" });
    await preencherCadastro(dialogo, { nome: `Cliente E2E inválido ${Date.now()}`, documento: "11222333000182", email: "invalido@teste.local" });
    await dialogo.getByRole("button", { name: "Cadastrar cliente" }).click();
    await expect(dialogo.getByRole("alert").getByText("CNPJ inválido.", { exact: true })).toBeVisible();
  });

  test("pessoa física não tem contatos na ficha e aparece com CPF mascarado na lista", async ({ page }) => {
    const nome = `Cliente E2E PF ${Date.now()}`;
    const ficha = await cadastrar(page, { tipo: "Pessoa física", nome, documento: gerarCpf(), email: `e2e-pf-${Date.now()}@teste.local` });
    await expect(ficha.getByRole("heading", { name: nome, exact: true })).toBeVisible();
    await ficha.getByRole("tab", { name: "Perfil" }).click();
    await expect(ficha.getByRole("heading", { name: "Dados cadastrais" })).toBeVisible();
    await expect(ficha.getByRole("button", { name: "Novo contato" })).toHaveCount(0);

    await page.goto(`/clientes?q=${encodeURIComponent(nome)}`);
    await page.getByRole("tab", { name: "Lista", exact: true }).click();
    const linha = page.getByRole("table", { name: "Clientes cadastrados" }).getByRole("row").filter({ hasText: nome });
    await expect(linha).toContainText(/CPF •••\.\d{3}\.\d{3}-••/);
  });

  test("inativa e reativa um cliente pela ficha", async ({ page }) => {
    const ficha = await cadastrar(page, { nome: `Cliente E2E Status ${Date.now()}`, telefone: telefoneUnico() });

    await ficha.getByRole("button", { name: "Mais ações do cliente" }).click();
    await page.getByRole("menuitem", { name: "Inativar cliente" }).click();
    await page.getByRole("dialog", { name: /^Inativar / }).getByRole("button", { name: "Inativar", exact: true }).click();
    await expect(ficha.getByText("Inativo", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

    await ficha.getByRole("button", { name: "Mais ações do cliente" }).click();
    await page.getByRole("menuitem", { name: "Reativar cliente" }).click();
    await expect(ficha.getByText("Ativo", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
  });

  test("registra anotação na Visão geral e a mostra com o histórico no Perfil", async ({ page }) => {
    const ficha = await cadastrar(page, { nome: `Cliente E2E Anotação ${Date.now()}`, telefone: telefoneUnico() });

    const campo = ficha.getByRole("textbox", { name: "Adicionar anotação" });
    await campo.fill("Prefere contato pelo WhatsApp");
    await ficha.getByRole("button", { name: "Adicionar", exact: true }).click();
    await expect(ficha.getByText("Prefere contato pelo WhatsApp", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });
    await expect(campo).toHaveValue("");

    // A anotação é registro próprio: sobrevive a reabrir a ficha.
    await page.reload();
    await expect(page.getByRole("dialog", { name: /^Ficha de / }).getByText("Prefere contato pelo WhatsApp", { exact: true })).toBeVisible({ timeout: MUTATION_TIMEOUT_MS });

    await page.getByRole("dialog", { name: /^Ficha de / }).getByRole("tab", { name: "Perfil" }).click();
    await expect(page.getByRole("heading", { name: "Histórico do cliente" })).toBeVisible();
  });

  test("exporta os dados do cliente em Excel (.xlsx) com as três abas do Figma", async ({ page }) => {
    const ficha = await cadastrar(page, { nome: `Cliente E2E Exportar ${Date.now()}`, telefone: telefoneUnico() });

    await ficha.getByRole("button", { name: "Mais ações do cliente" }).click();
    await page.getByRole("menuitem", { name: "Exportar dados" }).click();
    const popup = page.getByRole("dialog", { name: "Exportar dados do cliente" });
    await expect(popup.getByRole("combobox", { name: "Formato" })).toContainText("Excel (.xlsx)");
    await expect(popup.getByRole("button", { name: "Exportar", exact: true })).toBeEnabled({ timeout: 30_000 });
    const [arquivo] = await Promise.all([page.waitForEvent("download"), popup.getByRole("button", { name: "Exportar", exact: true }).click()]);
    expect(arquivo.suggestedFilename()).toMatch(/^cliente-.+\.xlsx$/);
    const caminho = await arquivo.path();
    const { readFile } = await import("node:fs/promises");
    const bytes = await readFile(caminho);
    expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
    const texto = bytes.toString("utf8");
    for (const aba of ["Dados cadastrais", "Projetos e propostas", "Contratos e financeiro"]) expect(texto).toContain(`<sheet name="${aba}"`);
  });

  test("o Editar perfil mostra só os campos do Figma", async ({ page }) => {
    const ficha = await cadastrar(page, { nome: `Cliente E2E Perfil ${Date.now()}`, telefone: telefoneUnico() });

    await ficha.getByRole("button", { name: "Editar", exact: true }).click();
    const formulario = ficha.getByRole("form", { name: "Editar perfil" });
    for (const rotulo of ["Razão social", "CNPJ", "Telefone", "E-mail", "CEP", "Rua e número", "Complemento", "Bairro", "Cidade"]) await expect(formulario.getByLabel(rotulo, { exact: true })).toBeVisible();
    await expect(formulario.getByRole("combobox", { name: "Tipo de pessoa" })).toBeVisible();
    await expect(formulario.getByRole("combobox", { name: "Estado" })).toBeVisible();
    for (const fora of ["Nome do cliente", "Observações", "Origem"]) await expect(formulario.getByLabel(fora)).toHaveCount(0);
  });
});
