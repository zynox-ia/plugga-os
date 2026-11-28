import { expect as expectPadrao, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { CreateClientResponse, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { registrarNotaDoRun } from "./support/notas-do-run";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Notas fiscais do Financeiro (PLU-361), de ponta a ponta: registrar por PDF e por XML de NF-e sintético (o leitor do navegador
 * preenche o formulário), número repetido recusado, ficha com histórico, editar com motivo, cancelar, excluir, a saída, o "Registrar NF"
 * da ficha da cobrança (que avança a etapa) e as permissões (sem a tela Fiscal a página não abre; Contas a receber só lê as entradas; quem
 * não é da gerência não vê editar, cancelar nem excluir).
 *
 * Dados sintéticos. O cliente, o fornecedor e a cobrança levam a marca da execução no nome. As notas não têm nome: o spec registra o id de cada
 * uma que cria, SEMPRE o que a RESPOSTA da criação devolve (nunca um id deduzido pelo número, que outra pessoa também pode ter usado), em
 * e2e/support/notas-do-run.ts; o teardown (e2e/support/limpeza-e2e.sql) apaga SÓ essas, abortando se achar uma nota de fora do run num cliente,
 * fornecedor ou lançamento do run. Resposta que não se consegue ler = nota não registrada = a guarda aborta a limpeza (o comportamento seguro).
 * O cliente é desativado no afterAll. As contas de exemplo vêm do seed com SEED_SAMPLE_TEAM=true:
 * `financeiro.membro.e2e` (membro, todas as telas do Financeiro) e `financeiro.receber.e2e` (membro só com Contas a receber).
 * Os testes se apoiam uns nos outros (a mesma nota é registrada, editada e cancelada): rodam em série.
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.232" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expect = expectPadrao.configure({ timeout: 15_000 });
const DEPOIS_DA_ACAO = { timeout: 30_000 };

/** PDF mínimo, com cabeçalho e fim: a API confere o tipo pelo conteúdo. */
const PDF = { name: "nota-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% nota sintetica", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };
const SENHA = process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me";

const literal = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** O dia de hoje em Manaus (UTC−4), como a tela o calcula. */
const hoje = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);
const competencia = hoje.slice(0, 7);
const vencimento = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

/** Números de 8 algarismos, únicos na execução (a tela e a API só aceitam algarismos, até 9). */
let proximo = Number(Date.now().toString().slice(-7)) * 10;
const novoNumero = () => String(++proximo).padStart(8, "1");

/** Uma NF-e INVENTADA, só com a estrutura que o leitor lê (nada de nota real). */
function nfeSintetica(numero: string, emitente: string, destinatario: string, valor: string): string {
  const chave = `1326110000000000019155001${numero.padStart(9, "0")}1${numero.padStart(9, "0")}`;
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">`
    + `<ide><nNF>${numero}</nNF><serie>1</serie><dhEmi>${hoje}T09:00:00-04:00</dhEmi></ide>`
    + `<emit><CNPJ>00000000000191</CNPJ><xNome>${emitente}</xNome></emit><dest><CNPJ>11111111000191</CNPJ><xNome>${destinatario}</xNome></dest>`
    + `<total><ICMSTot><vNF>${valor}</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
}

const marca = () => marcaDaExecucao();
const sufixo = Date.now().toString(36).toUpperCase();
const nomeDoCliente = () => `Cliente ${marca()} NF ${sufixo} (sintético)`;
const nomeDoFornecedor = () => `Fornecedor ${marca()} NF ${sufixo} (sintético)`;

const dados: { clienteId: string; cobranca: { id: string; codigo: string }; numeroPdf: string; numeroXml: string; numeroSaida: string; numeroCobranca: string; numeroMembro: string } = {
  clienteId: "", cobranca: { id: "", codigo: "" }, numeroPdf: novoNumero(), numeroXml: novoNumero(), numeroSaida: novoNumero(), numeroCobranca: novoNumero(), numeroMembro: novoNumero(),
};

const linha = (page: Page, numero: string) => page.locator("tbody tr").filter({ hasText: `Nº ${numero}` });
const abrirAdicionar = async (page: Page) => {
  await page.getByRole("button", { name: "Adicionar nota fiscal" }).first().click();
  return page.getByRole("dialog", { name: "Adicionar nota fiscal" });
};
const abrirMenuDaNota = async (page: Page, numero: string, item: string) => {
  await linha(page, numero).getByRole("button", { name: `Mais ações da nota nº ${numero}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
async function escolherEmpresa(page: Page, dialogo: Locator, empresa: "Plugga" | "Waze Energia") {
  await dialogo.getByRole("combobox", { name: /^Empresa/ }).click();
  await page.getByRole("option", { name: empresa, exact: true }).click();
}
/** Cliente (entrada) ou fornecedor (saída): a busca é no servidor, pelo nome inteiro, que é único da execução. */
async function escolherContraparte(page: Page, dialogo: Locator, rotulo: "Cliente" | "Fornecedor", nome: string) {
  await dialogo.getByRole("combobox", { name: new RegExp(`^${rotulo}`) }).click();
  await page.getByRole("searchbox", { name: `Buscar em ${rotulo}` }).fill(nome);
  await page.getByRole("option", { name: new RegExp(literal(nome)) }).click();
}
const abrirFicha = async (page: Page, numero: string) => {
  await linha(page, numero).getByRole("button", { name: `Ver nota nº ${numero}` }).click();
  const ficha = page.getByRole("dialog", { name: `Nota fiscal nº ${numero}` });
  await expect(ficha).toBeVisible();
  return ficha;
};

async function comoUsuario(browser: import("@playwright/test").Browser, baseURL: string, email: string, ip: string) {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": ip } });
  const pagina = await contexto.newPage();
  await bloquearTerceiros(pagina);
  const entrou = await pagina.request.post("/api/auth/login", { headers: { origin: new URL(baseURL).origin }, data: { email, password: SENHA } });
  expect(entrou.ok(), `login de ${email} (precisa de SEED_SAMPLE_TEAM=true no seed)`).toBeTruthy();
  return { contexto, pagina };
}

/** Ausência de botão não prova a recusa: a mutação de gerência vai direto à rota da web e a API tem de responder 403 (a nota não muda). */
async function recusaAsMutacoesDeGerencia(pagina: Page, baseURL: string, id: string) {
  const H = { origin: new URL(baseURL).origin };
  const antes = (await (await pagina.request.get(`/api/financeiro/notas-fiscais/${id}`)).json()) as { valor: string; estado: string };
  const corrigir = await pagina.request.patch(`/api/financeiro/notas-fiscais/${id}`, { headers: H, multipart: { dados: JSON.stringify({ valor: "1.00", motivo: "tentativa sem gerência" }) } });
  expect(corrigir.status(), await corrigir.text()).toBe(403);
  const cancelar = await pagina.request.post(`/api/financeiro/notas-fiscais/${id}/cancelar`, { headers: H, data: { motivo: "tentativa sem gerência" } });
  expect(cancelar.status(), await cancelar.text()).toBe(403);
  const excluir = await pagina.request.post(`/api/financeiro/notas-fiscais/${id}/excluir`, { headers: H, data: { motivo: "tentativa sem gerência" } });
  expect(excluir.status(), await excluir.text()).toBe(403);
  const depois = (await (await pagina.request.get(`/api/financeiro/notas-fiscais/${id}`)).json()) as { valor: string; estado: string };
  expect(depois).toMatchObject({ valor: antes.valor, estado: "viva" });
}

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente(), email: `nf-${sufixo.toLowerCase()}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBe(true);
  dados.clienteId = ((await cliente.json()) as CreateClientResponse).client.id;

  const fornecedor = await request.post("/api/suprimentos/fornecedores", { headers: H, data: { nome: nomeDoFornecedor(), categoria: "servico" } });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.ativa);
  expect(categoria, "uma categoria de receita da Plugga no seed").toBeTruthy();
  const cobranca = await request.post("/api/financeiro/cobrancas", { headers: H, data: {
    empresa: "plugga", clientId: dados.clienteId, competencia, categoriaId: categoria!.id, descricao: `Gestão ${marca()} NF ${sufixo} (sintético)`, valor: "1500.00", vencimento,
  } });
  expect(cobranca.status(), await cobranca.text()).toBe(201);
  const criada = (await cobranca.json()) as Lancamento;
  dados.cobranca = { id: criada.id, codigo: criada.codigo };
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

/**
 * Envia o formulário e registra o id que a RESPOSTA do POST de criação devolve. A espera pela resposta nasce antes do clique, para não perdê-la.
 * Só uma criação (201) é registrada; um erro (número repetido, 409) não criou nada.
 */
async function enviarERegistrar(page: Page, enviar: () => Promise<void>): Promise<string> {
  const resposta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/financeiro/notas-fiscais", DEPOIS_DA_ACAO);
  await enviar();
  const r = await resposta;
  expect(r.status(), await r.text()).toBe(201);
  const { id } = (await r.json()) as { id: string };
  registrarNotaDoRun(id);
  return id;
}

/**
 * A nota que o "Registrar NF" da ficha criou: o id que a resposta da ação traz em `nf.notaId` ou, se não vier, a nota VIVA vinculada à cobrança
 * deste run, lida pela API (nunca uma nota achada só pelo número).
 */
async function registrarNotaDaCobranca(page: Page, resposta: import("@playwright/test").Response): Promise<string> {
  expect(resposta.status(), await resposta.text()).toBe(200);
  const doLancamento = (await resposta.json()) as { id: string; nf?: { notaId: string | null } | null };
  expect(doLancamento.id).toBe(dados.cobranca.id);
  let id = doLancamento.nf?.notaId ?? null;
  if (!id) {
    const lista = await page.request.get(`/api/financeiro/notas-fiscais?lado=entrada&busca=${dados.numeroCobranca}`);
    const nota = ((await lista.json()) as { itens: { id: string; estado: string; lancamento: { id: string } | null }[] }).itens.find((n) => n.estado === "viva" && n.lancamento?.id === dados.cobranca.id);
    id = nota?.id ?? null;
  }
  expect(id, "o id da nota que a ficha da cobrança criou").toBeTruthy();
  registrarNotaDoRun(id!);
  return id!;
}

test.afterAll(async ({ request, baseURL }) => {
  if (!dados.clienteId) return;
  const resposta = await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  expect(resposta.ok()).toBe(true);
});

test("registra uma nota de entrada com o PDF", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  await expect(page.getByRole("heading", { name: "Notas fiscais", level: 1 })).toBeVisible();

  const dialogo = await abrirAdicionar(page);
  await dialogo.locator("input[type=file]").setInputFiles(PDF);
  await expect(dialogo.getByText("nota-e2e.pdf")).toBeVisible();
  await escolherEmpresa(page, dialogo, "Plugga");
  await escolherContraparte(page, dialogo, "Cliente", nomeDoCliente());
  await dialogo.getByLabel(/^Número/).fill(dados.numeroPdf);
  await dialogo.getByLabel(/^Valor/).fill("2.500,00");
  await enviarERegistrar(page, () => dialogo.getByRole("button", { name: "Adicionar nota", exact: true }).click());

  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal adicionada.", DEPOIS_DA_ACAO);
  const nova = linha(page, dados.numeroPdf);
  await expect(nova).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nova).toContainText(nomeDoCliente());
  await expect(nova).toContainText(/R\$\s*2\.500,00/);
  await expect(nova).toContainText("PDF");
});

test("registra pelo XML de uma NF-e sintética: o leitor preenche o formulário", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  const dialogo = await abrirAdicionar(page);
  const xml = nfeSintetica(dados.numeroXml, "Plugga Teste Sintetico", nomeDoCliente(), "1234.50");
  await dialogo.locator("input[type=file]").setInputFiles({ name: "nfe-e2e.xml", mimeType: "application/xml", buffer: Buffer.from(xml) });

  // O número, a empresa (pelo nome do emitente), o valor e o cliente (pelo nome exato, achado no servidor) vêm do arquivo.
  await expect(dialogo.getByText("Dados lidos do XML; confira antes de salvar.")).toBeVisible();
  await expect(dialogo.getByLabel(/^Número/)).toHaveValue(dados.numeroXml);
  await expect(dialogo.getByRole("combobox", { name: /^Empresa/ })).toContainText("Plugga");
  await expect(dialogo.getByLabel(/^Valor/)).toHaveValue(/1\.234,50/);
  await expect(dialogo.getByRole("combobox", { name: /^Cliente/ })).toContainText(nomeDoCliente(), DEPOIS_DA_ACAO);
  await enviarERegistrar(page, () => dialogo.getByRole("button", { name: "Adicionar nota", exact: true }).click());

  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal adicionada.", DEPOIS_DA_ACAO);
  const nova = linha(page, dados.numeroXml);
  await expect(nova).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nova).toContainText("XML");
  await expect(nova).toContainText(/R\$\s*1\.234,50/);
});

test("número repetido é recusado no campo, e o formulário segue aberto", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  const dialogo = await abrirAdicionar(page);
  await dialogo.locator("input[type=file]").setInputFiles(PDF);
  await escolherEmpresa(page, dialogo, "Plugga");
  await escolherContraparte(page, dialogo, "Cliente", nomeDoCliente());
  await dialogo.getByLabel(/^Número/).fill(dados.numeroPdf);
  await dialogo.getByLabel(/^Valor/).fill("10,00");
  await dialogo.getByRole("button", { name: "Adicionar nota", exact: true }).click();

  await expect(dialogo.getByText(new RegExp(`já tem a nota de entrada nº ${dados.numeroPdf}`))).toBeVisible(DEPOIS_DA_ACAO);
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  // Nada foi gravado: continua uma nota só com esse número.
  await expect(linha(page, dados.numeroPdf)).toHaveCount(1);
});

test("a ficha mostra a nota, o arquivo e o histórico", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  const ficha = await abrirFicha(page, dados.numeroPdf);
  await expect(ficha.getByText(nomeDoCliente()).first()).toBeVisible();
  await expect(ficha.getByText("nota-e2e.pdf")).toBeVisible();
  await expect(ficha.getByRole("button", { name: /^Baixar/ })).toBeVisible();
  await expect(ficha.locator("ol li").filter({ hasText: "Nota registrada" })).toBeVisible(DEPOIS_DA_ACAO);
  await page.keyboard.press("Escape");
  await expect(ficha).toHaveCount(0);
});

test("edita a nota com o motivo da correção, que fica no histórico com o antes e o depois", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  await abrirMenuDaNota(page, dados.numeroPdf, "Editar");
  const dialogo = page.getByRole("dialog", { name: "Editar nota fiscal" });
  await dialogo.getByLabel(/^Valor/).fill("3.000,00");

  // Sem o motivo, não salva.
  await dialogo.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(dialogo.getByText("Erro: Informe o motivo da correção.")).toBeVisible();
  await dialogo.getByLabel(/^Motivo da correção/).fill("Valor digitado errado (sintético)");
  await dialogo.getByRole("button", { name: "Salvar alterações" }).click();

  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal atualizada.", DEPOIS_DA_ACAO);
  await expect(linha(page, dados.numeroPdf)).toContainText(/R\$\s*3\.000,00/, DEPOIS_DA_ACAO);
  const ficha = await abrirFicha(page, dados.numeroPdf);
  const corrigida = ficha.locator("ol li").filter({ hasText: "Nota corrigida" });
  await expect(corrigida).toBeVisible(DEPOIS_DA_ACAO);
  await expect(corrigida).toContainText(/Valor: R\$\s*2\.500,00 → R\$\s*3\.000,00/);
  await expect(corrigida).toContainText("Motivo: Valor digitado errado (sintético)");
  await page.keyboard.press("Escape");
});

test("cancela a nota com o motivo: ela fica na lista, marcada", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  await abrirMenuDaNota(page, dados.numeroXml, "Cancelar nota");
  const dialogo = page.getByRole("dialog", { name: `Cancelar a nota nº ${dados.numeroXml}` });
  await dialogo.getByRole("button", { name: "Cancelar nota" }).click();
  await expect(dialogo.getByText("Erro: Informe o motivo do cancelamento.")).toBeVisible();
  await dialogo.getByLabel(/^Motivo/).fill("Emitida em duplicidade (sintético)");
  await dialogo.getByRole("button", { name: "Cancelar nota" }).click();

  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal cancelada.", DEPOIS_DA_ACAO);
  await expect(linha(page, dados.numeroXml)).toContainText("Cancelada", DEPOIS_DA_ACAO);
  const ficha = await abrirFicha(page, dados.numeroXml);
  await expect(ficha.getByText("Emitida em duplicidade (sintético)")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("exclui uma nota registrada por engano: ela some da lista", async ({ page, request, baseURL }) => {
  await bloquearTerceiros(page);
  // A nota do engano nasce pela API (o upload multipart passa pelo proxy da web, com o arquivo).
  const numero = novoNumero();
  const criada = await request.post("/api/financeiro/notas-fiscais", { headers: { origin: new URL(baseURL!).origin }, multipart: {
    dados: JSON.stringify({ tipo: "entrada", empresa: "plugga", modelo: "nfse", numero, emitidaEm: hoje, valor: "10.00", contraparteId: dados.clienteId }),
    arquivo: PDF,
  } });
  expect(criada.status(), await criada.text()).toBe(201);
  registrarNotaDoRun(((await criada.json()) as { id: string }).id);

  await page.goto("/financeiro/notas-fiscais");
  await expect(linha(page, numero)).toBeVisible(DEPOIS_DA_ACAO);
  await abrirMenuDaNota(page, numero, "Excluir");
  const dialogo = page.getByRole("dialog", { name: "Excluir nota fiscal" });
  await dialogo.getByRole("button", { name: "Excluir nota" }).click();
  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal excluída.", DEPOIS_DA_ACAO);
  await expect(linha(page, numero)).toHaveCount(0);
});

test("registra uma nota de saída de um fornecedor, no lado das Saídas", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais?lado=saidas");
  const dialogo = await abrirAdicionar(page);
  await dialogo.locator("input[type=file]").setInputFiles(PDF);
  await escolherEmpresa(page, dialogo, "Waze Energia");
  await escolherContraparte(page, dialogo, "Fornecedor", nomeDoFornecedor());
  await dialogo.getByLabel(/^Número/).fill(dados.numeroSaida);
  await dialogo.getByLabel(/^Valor/).fill("800,00");
  await enviarERegistrar(page, () => dialogo.getByRole("button", { name: "Adicionar nota", exact: true }).click());

  await expect(page.locator(".aviso--sucesso")).toContainText("Nota fiscal adicionada.", DEPOIS_DA_ACAO);
  const nova = linha(page, dados.numeroSaida);
  await expect(nova).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nova).toContainText(nomeDoFornecedor());
  await expect(page.getByRole("tab", { name: /^Saídas/ })).toHaveAttribute("aria-selected", "true");
});

test("Registrar NF pela ficha da cobrança cria a nota, vincula e avança a etapa", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/lancamentos?lancamento=${dados.cobranca.id}`);
  const ficha = page.locator("dialog[open]").first();
  await expect(ficha.getByText("Gerada").first()).toBeVisible(DEPOIS_DA_ACAO);
  await ficha.getByRole("button", { name: /Registrar NF/ }).first().click();

  const dialogo = page.getByRole("dialog", { name: `Registrar a NF de ${dados.cobranca.codigo}` });
  await dialogo.getByLabel(/^Número da NF/).fill(dados.numeroCobranca);
  await dialogo.locator("input[type=file]").setInputFiles(PDF);
  const resposta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/financeiro/lancamentos/${dados.cobranca.id}/acoes`, DEPOIS_DA_ACAO);
  await dialogo.getByRole("button", { name: "Registrar NF" }).click();
  await registrarNotaDaCobranca(page, await resposta);

  // A etapa avança e a ficha passa a mostrar a nota.
  await expect(ficha.getByText("NF emitida").first()).toBeVisible(DEPOIS_DA_ACAO);
  await expect(ficha.getByText(`NF nº ${dados.numeroCobranca}`)).toBeVisible();

  // A nota está no cadastro de Notas fiscais, vinculada à cobrança, com o arquivo.
  await page.goto("/financeiro/notas-fiscais");
  const nota = linha(page, dados.numeroCobranca);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nota).toContainText(dados.cobranca.codigo);
  await expect(nota).toContainText("PDF");
});

test("quem não é da tela Fiscal não abre a página, e Contas a receber só lê as entradas", async ({ browser, baseURL }) => {
  const { contexto, pagina } = await comoUsuario(browser, baseURL!, "financeiro.receber.e2e@plugga.local", "203.0.113.233");
  try {
    // Sem a tela Fiscal, a página não existe para a pessoa: o menu a leva ao início.
    await pagina.goto("/financeiro/notas-fiscais");
    await expect(pagina).not.toHaveURL(/notas-fiscais/, DEPOIS_DA_ACAO);
    await expect(pagina.getByRole("heading", { name: "Notas fiscais", level: 1 })).toHaveCount(0);

    // A API recorta por lado: as entradas, lidas; as saídas, recusadas. E nada de gerência.
    const entradas = await pagina.request.get("/api/financeiro/notas-fiscais?lado=entrada&limite=200");
    expect(entradas.status(), await entradas.text()).toBe(200);
    const lista = (await entradas.json()) as { itens: { id: string; numero: string; tipo: string; pode: { corrigir: boolean; cancelar: boolean; excluir: boolean } }[]; resumo: { saidas: unknown } };
    const nossa = lista.itens.find((n) => n.numero === String(Number(dados.numeroPdf)));
    expect(nossa, "a nota de entrada registrada pelo admin é lida por Contas a receber").toBeTruthy();
    expect(lista.itens.every((n) => n.tipo === "entrada")).toBe(true);
    expect(nossa!.pode).toEqual({ corrigir: false, cancelar: false, excluir: false });
    expect(lista.resumo.saidas).toBeNull();
    await recusaAsMutacoesDeGerencia(pagina, baseURL!, nossa!.id);
    const saidas = await pagina.request.get("/api/financeiro/notas-fiscais?lado=saida");
    expect(saidas.status()).toBe(403);
  } finally {
    await contexto.close();
  }
});

test("quem tem a tela Fiscal mas não é da gerência registra uma nota, e a API recusa editar, cancelar e excluir", async ({ browser, baseURL }) => {
  const { contexto, pagina } = await comoUsuario(browser, baseURL!, "financeiro.membro.e2e@plugga.local", "203.0.113.234");
  try {
    await pagina.goto("/financeiro/notas-fiscais");
    await expect(pagina.getByRole("heading", { name: "Notas fiscais", level: 1 })).toBeVisible(DEPOIS_DA_ACAO);

    // Registra de verdade (o id da resposta da criação entra no registro do run).
    const dialogo = await abrirAdicionar(pagina);
    await dialogo.locator("input[type=file]").setInputFiles(PDF);
    await escolherEmpresa(pagina, dialogo, "Plugga");
    await escolherContraparte(pagina, dialogo, "Cliente", nomeDoCliente());
    await dialogo.getByLabel(/^Número/).fill(dados.numeroMembro);
    await dialogo.getByLabel(/^Valor/).fill("700,00");
    const idDoMembro = await enviarERegistrar(pagina, () => dialogo.getByRole("button", { name: "Adicionar nota", exact: true }).click());
    await expect(pagina.locator(".aviso--sucesso")).toContainText("Nota fiscal adicionada.", DEPOIS_DA_ACAO);
    await expect(linha(pagina, dados.numeroMembro)).toBeVisible(DEPOIS_DA_ACAO);

    // A tela não oferece editar, cancelar nem excluir...
    await linha(pagina, dados.numeroMembro).getByRole("button", { name: `Mais ações da nota nº ${dados.numeroMembro}` }).click();
    await expect(pagina.getByRole("menuitem", { name: "Ver detalhes" })).toBeVisible();
    for (const item of ["Editar", "Cancelar nota", "Excluir"]) await expect(pagina.getByRole("menuitem", { name: item })).toHaveCount(0);
    await pagina.keyboard.press("Escape");

    // ...e a API recusa de fato quem tenta direto pela rota da web.
    await recusaAsMutacoesDeGerencia(pagina, baseURL!, idDoMembro);
  } finally {
    await contexto.close();
  }
});
