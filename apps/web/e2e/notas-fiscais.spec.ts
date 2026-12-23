import { expect as expectPadrao, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import type { CreateClientResponse, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";
import { registrarNotaDoRun } from "./support/notas-do-run";
import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * Notas fiscais do Financeiro (PLU-361), a página nova (Figma 05A a 05C), de ponta a ponta: os cartões Emitidas e Recebidas, a Lista e os Cards, a busca, a
 * situação, a ordem, a paginação, a seleção com o download em lote (.zip), "Anexar" e "Vincular", a nota cancelada esmaecida e as permissões (sem a tela
 * Fiscal a página não abre; Contas a receber só lê as emitidas; quem não é da gerência não vê anexar, vincular, editar, cancelar nem excluir).
 *
 * As notas nascem pela API (a página lê, não registra): as janelas Adicionar nota, Detalhes, Vincular, Cancelar e Excluir são do pacote C, e os casos que dependem
 * delas ficam para quando ele entregar (registrar por PDF e por XML, número repetido recusado, ficha com histórico, editar com motivo, cancelar e excluir pela tela,
 * registrar uma saída pela tela, vincular pela janela).
 *
 * Dados sintéticos. O cliente, o fornecedor e a cobrança levam a marca da execução no nome. As notas não têm nome: o spec registra o id de cada uma que cria, SEMPRE o
 * que a RESPOSTA da criação devolve (nunca um id deduzido pelo número, que outra pessoa também pode ter usado), em e2e/support/notas-do-run.ts; o teardown
 * (e2e/support/limpeza-e2e.sql) apaga SÓ essas, abortando se achar uma nota de fora do run num cliente, fornecedor ou lançamento do run. O cliente é desativado
 * no afterAll. As contas de exemplo vêm do seed com SEED_SAMPLE_TEAM=true: `financeiro.membro.e2e` (membro, todas as telas do Financeiro) e
 * `financeiro.receber.e2e` (membro só com Contas a receber).
 * Os testes se apoiam uns nos outros (a mesma nota é vista, selecionada, anexada): rodam em série.
 */

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.232" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const expect = expectPadrao.configure({ timeout: 15_000 });
const DEPOIS_DA_ACAO = { timeout: 30_000 };

/** PDF mínimo, com cabeçalho e fim: a API confere o tipo pelo conteúdo. */
const PDF = { name: "nota-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from(["%PDF-1.4", "% nota sintetica", "1 0 obj << >> endobj", "trailer << >>", "%%EOF", ""].join("\n")) };
const SENHA = process.env.E2E_SAMPLE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "local_only_change_me";

/** O dia de hoje em Manaus (UTC−4), como a tela o calcula. */
const hoje = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10);
const competencia = hoje.slice(0, 7);
const competenciaAnterior = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
const vencimento = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const diaCurto = (dia: string) => `${Number(dia.slice(8, 10))} ${MESES[Number(dia.slice(5, 7)) - 1]}`;

/** Números de 8 algarismos, únicos na execução (a tela e a API só aceitam algarismos, até 9). */
let proximo = Number(Date.now().toString().slice(-7)) * 10;
const novoNumero = () => String(++proximo).padStart(8, "1");

const marca = () => marcaDaExecucao();
const sufixo = Date.now().toString(36).toUpperCase();
const nomeDoCliente = () => `Cliente ${marca()} NF ${sufixo} (sintético)`;
const nomeDoFornecedor = () => `Fornecedor ${marca()} NF ${sufixo} (sintético)`;

const dados = {
  clienteId: "", fornecedorId: "", cobranca: { id: "", codigo: "" }, cobrancaDaFicha: { id: "", codigo: "" },
  pdf: { id: "", numero: novoNumero() }, xml: { id: "", numero: novoNumero() }, semArquivo: { id: "", numero: novoNumero() }, vinculada: { id: "", numero: novoNumero() },
  cancelada: { id: "", numero: novoNumero() }, saida: { id: "", numero: novoNumero() }, membro: { id: "", numero: novoNumero() }, numeroDaFicha: novoNumero(),
  extras: [] as string[],
};

/** As notas de uma busca só do run: o nome do cliente é único na execução. */
const aListaSemOrdem = (busca: string, extra = "") => `/financeiro/notas-fiscais?busca=${encodeURIComponent(busca)}${extra}`;
/** Todas do mesmo dia: pelo número, de baixo para cima, as sete primeiras são as deste spec (as extras vêm depois), na primeira página. */
const aLista = (busca: string, extra = "") => aListaSemOrdem(busca, `&ordem=numero&dir=asc${extra}`);
const linhas = (page: Page) => page.locator("[role=row][data-nota]");
const linha = (page: Page, numero: string) => linhas(page).filter({ hasText: `nº ${numero}` });
const reais = (texto: string) => Number(texto.replace(/[^\d,]/g, "").replace(",", "."));
const dinheiro = (valor: string) => new RegExp(`R\\$\\s*${valor.replace(/[.,]/g, (c) => `\\${c}`)}`);

async function comoUsuario(browser: Browser, baseURL: string, email: string, ip: string) {
  const contexto = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": ip }, reducedMotion: "reduce" });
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
  const trocarArquivo = await pagina.request.post(`/api/financeiro/notas-fiscais/${id}/arquivo`, { headers: H, multipart: { arquivo: PDF } });
  expect(trocarArquivo.status(), await trocarArquivo.text()).toBe(403);
  const cancelar = await pagina.request.post(`/api/financeiro/notas-fiscais/${id}/cancelar`, { headers: H, data: { motivo: "tentativa sem gerência" } });
  expect(cancelar.status(), await cancelar.text()).toBe(403);
  const excluir = await pagina.request.post(`/api/financeiro/notas-fiscais/${id}/excluir`, { headers: H, data: { motivo: "tentativa sem gerência" } });
  expect(excluir.status(), await excluir.text()).toBe(403);
  const depois = (await (await pagina.request.get(`/api/financeiro/notas-fiscais/${id}`)).json()) as { valor: string; estado: string };
  expect(depois).toMatchObject({ valor: antes.valor, estado: "viva" });
}

type NovaNota = { tipo?: "entrada" | "saida"; empresa?: "plugga" | "waze"; numero: string; valor: string; contraparteId: string; modelo?: "nfse" | "nfe"; arquivo?: { name: string; mimeType: string; buffer: Buffer } | null; lancamentoId?: string };

/** Registra pela API (multipart) e guarda o id que a RESPOSTA da criação devolve; só uma criação (201) entra no registro do run. */
async function criarNota(request: APIRequestContext, origin: string, n: NovaNota): Promise<string> {
  const corpo = { tipo: n.tipo ?? "entrada", empresa: n.empresa ?? "plugga", modelo: n.modelo ?? (n.tipo === "saida" ? "nfe" : "nfse"), numero: n.numero, emitidaEm: hoje, valor: n.valor, contraparteId: n.contraparteId, ...(n.lancamentoId ? { lancamentoId: n.lancamentoId } : {}) };
  const resposta = await request.post("/api/financeiro/notas-fiscais", { headers: { origin }, multipart: { dados: JSON.stringify(corpo), ...(n.arquivo === null ? {} : { arquivo: n.arquivo ?? PDF }) } });
  expect(resposta.status(), await resposta.text()).toBe(201);
  const { id } = (await resposta.json()) as { id: string };
  registrarNotaDoRun(id);
  return id;
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const origin = new URL(baseURL!).origin;
  const H = { origin };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente(), email: `nf-${sufixo.toLowerCase()}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBe(true);
  dados.clienteId = ((await cliente.json()) as CreateClientResponse).client.id;

  const fornecedor = await request.post("/api/suprimentos/fornecedores", { headers: H, data: { nome: nomeDoFornecedor(), categoria: "servico" } });
  expect(fornecedor.status(), await fornecedor.text()).toBe(201);
  dados.fornecedorId = ((await fornecedor.json()) as { id: string }).id;

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.ativa);
  expect(categoria, "uma categoria de receita da Plugga no seed").toBeTruthy();
  const novaCobranca = async (descricao: string, competenciaDela: string) => {
    const cobranca = await request.post("/api/financeiro/cobrancas", { headers: H, data: {
      empresa: "plugga", clientId: dados.clienteId, competencia: competenciaDela, categoriaId: categoria!.id, descricao: `${descricao} ${marca()} NF ${sufixo} (sintético)`, valor: "1500.00", vencimento,
    } });
    expect(cobranca.status(), await cobranca.text()).toBe(201);
    const criada = (await cobranca.json()) as Lancamento;
    return { id: criada.id, codigo: criada.codigo };
  };
  // Um lançamento só tem uma nota (e há uma cobrança por cliente e competência): a nota "vinculada" fica com a cobrança do mês e a janela da cobrança (Registrar nota) usa a do mês anterior.
  dados.cobranca = await novaCobranca("Gestão", competencia);
  dados.cobrancaDaFicha = await novaCobranca("Gestão da ficha", competenciaAnterior);

  const c = dados.clienteId;
  dados.pdf.id = await criarNota(request, origin, { numero: dados.pdf.numero, valor: "2500.00", contraparteId: c });
  dados.xml.id = await criarNota(request, origin, { numero: dados.xml.numero, valor: "1234.50", contraparteId: c, modelo: "nfe", arquivo: { name: "nfe-e2e.xml", mimeType: "application/xml", buffer: Buffer.from(nfeSintetica(dados.xml.numero)) } });
  dados.semArquivo.id = await criarNota(request, origin, { numero: dados.semArquivo.numero, valor: "100.00", contraparteId: c, arquivo: null });
  dados.vinculada.id = await criarNota(request, origin, { numero: dados.vinculada.numero, valor: "1500.00", contraparteId: c, lancamentoId: dados.cobranca.id });
  dados.cancelada.id = await criarNota(request, origin, { numero: dados.cancelada.numero, valor: "777.00", contraparteId: c });
  const cancelou = await request.post(`/api/financeiro/notas-fiscais/${dados.cancelada.id}/cancelar`, { headers: H, data: { motivo: "Emitida em duplicidade (sintético)" } });
  expect(cancelou.status(), await cancelou.text()).toBeLessThan(300);
  dados.saida.id = await criarNota(request, origin, { tipo: "saida", empresa: "waze", numero: dados.saida.numero, valor: "800.00", contraparteId: dados.fornecedorId });
  // Notas a mais para a segunda página (8 por página na Lista, 6 nos Cards): com as 4 vivas e a cancelada de cima, são 13 emitidas deste cliente.
  for (let i = 0; i < 8; i++) dados.extras.push(await criarNota(request, origin, { numero: novoNumero(), valor: `${10 + i}.00`, contraparteId: c }));
});

/** Uma NF-e INVENTADA, só com a estrutura que o leitor lê (nada de nota real). */
function nfeSintetica(numero: string): string {
  const chave = `1326119999900100015955001${numero.padStart(9, "0")}1${numero.padStart(9, "0")}`;
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${chave}" versao="4.00">`
    + `<ide><nNF>${numero}</nNF><serie>1</serie><dhEmi>${hoje}T09:00:00-04:00</dhEmi></ide>`
    + `<emit><CNPJ>99999001000159</CNPJ><xNome>Plugga Teste Sintetico</xNome></emit><dest><CNPJ>99999002000101</CNPJ><xNome>${nomeDoCliente()}</xNome></dest>`
    + `<total><ICMSTot><vNF>1234.50</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
}

test.afterAll(async ({ request, baseURL }) => {
  if (!dados.clienteId) return;
  const resposta = await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  expect(resposta.ok()).toBe(true);
});

test("a página abre com os cartões Emitidas e Recebidas, o resumo de cada lado e a Lista do mês", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  await expect(page.getByRole("heading", { name: "Notas fiscais", level: 1 })).toBeVisible();
  const emitidas = page.getByRole("radio", { name: /Emitidas/ });
  const recebidas = page.getByRole("radio", { name: /Recebidas/ });
  await expect(emitidas).toHaveAttribute("aria-checked", "true");
  await expect(recebidas).toHaveAttribute("aria-checked", "false");
  await expect(emitidas).toContainText("Para clientes");
  await expect(emitidas).toContainText(/R\$\s*[\d.]+,\d{2}/);
  await expect(emitidas).toContainText(/\d+ (nota válida|notas válidas) · \d+ sem lançamento · \d+ sem arquivo/);
  await expect(recebidas).toContainText("De fornecedores");
  await expect(page.getByRole("heading", { level: 2 }).first()).toContainText(/emitidas?/);
  await expect(page.getByRole("combobox", { name: "Mês de emissão" })).toContainText(/\w+ de \d{4}/);
  await expect(page.getByRole("tab", { name: "Lista" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Adicionar nota" })).toBeVisible();
});

test("a Lista mostra a nota com cliente, número, empresa, emissão, lançamento, arquivo e valor", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  const pdf = linha(page, dados.pdf.numero);
  await expect(pdf).toBeVisible(DEPOIS_DA_ACAO);
  await expect(pdf).toContainText(nomeDoCliente());
  await expect(pdf).toContainText(`NFS-e nº ${dados.pdf.numero}`);
  await expect(pdf).toContainText("Plugga");
  await expect(pdf).toContainText(diaCurto(hoje));
  await expect(pdf).toContainText("PDF");
  await expect(pdf).toContainText(dinheiro("2.500,00"));
  await expect(linha(page, dados.xml.numero)).toContainText("NF-e nº");
  await expect(linha(page, dados.xml.numero)).toContainText("XML");
  await expect(linha(page, dados.xml.numero)).toContainText(dinheiro("1.234,50"));
  // A nota vinculada mostra o código do lançamento no lugar do "Vincular".
  await expect(linha(page, dados.vinculada.numero)).toContainText(dados.cobranca.codigo);
  await expect(linha(page, dados.vinculada.numero).getByRole("button", { name: /^Vincular/ })).toHaveCount(0);
});

test("a nota sem lançamento (emitida) oferece Vincular, e a sem arquivo oferece Anexar", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  const sem = linha(page, dados.semArquivo.numero);
  await expect(sem).toBeVisible(DEPOIS_DA_ACAO);
  await expect(sem.getByRole("button", { name: `Vincular a nota nº ${dados.semArquivo.numero} a um lançamento` })).toBeVisible();
  await expect(sem.getByRole("button", { name: `Anexar arquivo à nota nº ${dados.semArquivo.numero}` })).toBeVisible();
  // A nota com arquivo e sem lançamento só oferece o Vincular.
  await expect(linha(page, dados.pdf.numero).getByRole("button", { name: /^Anexar/ })).toHaveCount(0);
  await expect(linha(page, dados.pdf.numero).getByRole("button", { name: /^Vincular/ })).toBeVisible();
});

test("a nota cancelada fica na lista, esmaecida e com o selo Cancelada; sem o botão Vincular", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  const cancelada = linha(page, dados.cancelada.numero);
  await expect(cancelada).toBeVisible(DEPOIS_DA_ACAO);
  await expect(cancelada).toHaveAttribute("data-cancelada", "true");
  await expect(cancelada).toContainText("Cancelada");
  await expect(cancelada.getByRole("button", { name: /^Vincular/ })).toHaveCount(0);
  // Ela segue com o olho e o menu, mas sem editar nem cancelar de novo.
  await cancelada.getByRole("button", { name: /^Mais ações/ }).click();
  await expect(page.getByRole("menuitem", { name: "Ver detalhes" })).toBeVisible();
  for (const item of ["Editar", "Cancelar nota"]) await expect(page.getByRole("menuitem", { name: item })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("a busca acha pelo número e pelo nome, e sem resultado mostra o vazio com Limpar filtros", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto("/financeiro/notas-fiscais");
  const busca = page.getByRole("searchbox", { name: /Buscar por número/ });
  await busca.fill(dados.xml.numero);
  await expect(page).toHaveURL(new RegExp(`busca=${dados.xml.numero}`), DEPOIS_DA_ACAO);
  await expect(linhas(page)).toHaveCount(1, DEPOIS_DA_ACAO);
  await expect(linha(page, dados.xml.numero)).toBeVisible();

  await busca.fill(`${nomeDoCliente()} inexistente`);
  await expect(page.getByText("Nenhuma nota com esses filtros")).toBeVisible(DEPOIS_DA_ACAO);
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page).not.toHaveURL(/busca=/, DEPOIS_DA_ACAO);
  await expect(busca).toHaveValue("");
});

test("a situação filtra: Sem lançamento, Sem arquivo e Canceladas", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  await expect(linha(page, dados.vinculada.numero)).toBeVisible(DEPOIS_DA_ACAO);

  await page.getByRole("tab", { name: "Sem lançamento" }).click();
  await expect(page).toHaveURL(/situacao=sem_lancamento/, DEPOIS_DA_ACAO);
  await expect(linha(page, dados.pdf.numero)).toBeVisible(DEPOIS_DA_ACAO);
  await expect(linha(page, dados.vinculada.numero)).toHaveCount(0);

  await page.getByRole("tab", { name: "Sem arquivo" }).click();
  await expect(page).toHaveURL(/situacao=sem_arquivo/, DEPOIS_DA_ACAO);
  await expect(linha(page, dados.semArquivo.numero)).toBeVisible(DEPOIS_DA_ACAO);
  await expect(linha(page, dados.pdf.numero)).toHaveCount(0);

  await page.getByRole("tab", { name: "Canceladas" }).click();
  await expect(page).toHaveURL(/situacao=canceladas/, DEPOIS_DA_ACAO);
  await expect(linhas(page)).toHaveCount(1, DEPOIS_DA_ACAO);
  await expect(linha(page, dados.cancelada.numero)).toBeVisible();

  await page.getByRole("tab", { name: "Todas" }).click();
  await expect(page).not.toHaveURL(/situacao=/, DEPOIS_DA_ACAO);
});

test("clicar em Valor ordena: do menor ao maior, depois do maior ao menor, depois a ordem de sempre", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aListaSemOrdem(nomeDoCliente()));
  const valores = async () => (await linhas(page).locator("[role=cell]:nth-child(6)").allInnerTexts()).map(reais);
  await expect(linhas(page).first()).toBeVisible(DEPOIS_DA_ACAO);

  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).toHaveURL(/ordem=valor&dir=asc/, DEPOIS_DA_ACAO);
  await expect.poll(async () => { const v = await valores(); return v.length > 1 && v.every((x, i) => i === 0 || x >= v[i - 1]!); }).toBe(true);

  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).toHaveURL(/ordem=valor&dir=desc/, DEPOIS_DA_ACAO);
  await expect.poll(async () => { const v = await valores(); return v.length > 1 && v.every((x, i) => i === 0 || x <= v[i - 1]!); }).toBe(true);
  await expect(linhas(page).first()).toContainText(dinheiro("2.500,00"));

  await page.getByRole("button", { name: /^Valor: ordenar/ }).click();
  await expect(page).not.toHaveURL(/ordem=/, DEPOIS_DA_ACAO);
});

test("a paginação traz 8 por página na Lista e a segunda página continua de onde parou", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aListaSemOrdem(nomeDoCliente()));
  // 4 vivas, 1 cancelada e 8 extras: 13 emitidas do cliente.
  await expect(page.getByRole("status").filter({ hasText: /^Mostrando/ })).toHaveText("Mostrando 1–8 de 13", DEPOIS_DA_ACAO);
  await expect(linhas(page)).toHaveCount(8);
  await expect(page.getByRole("button", { name: "Página anterior" })).toBeDisabled();
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page).toHaveURL(/pagina=2/, DEPOIS_DA_ACAO);
  await expect(page.getByRole("status").filter({ hasText: /^Mostrando/ })).toHaveText("Mostrando 9–13 de 13", DEPOIS_DA_ACAO);
  await expect(linhas(page)).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Próxima página" })).toBeDisabled();
  await expect(page.getByText("2 de 2")).toBeVisible();
  // Uma página além da última (link velho) cai na última.
  await page.goto(aListaSemOrdem(nomeDoCliente(), "&pagina=9"));
  await expect(page).toHaveURL(/pagina=2/, DEPOIS_DA_ACAO);
});

test("os Cards mostram o papel de cada nota, 6 por página, com a mesma busca", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aListaSemOrdem(nomeDoCliente(), "&visao=cards"));
  await expect(page.getByRole("tab", { name: "Cards" })).toHaveAttribute("aria-selected", "true");
  const cartas = page.locator("[role=listitem][data-nota]");
  await expect(cartas).toHaveCount(6, DEPOIS_DA_ACAO);
  await expect(page.getByRole("status").filter({ hasText: /^Mostrando/ })).toHaveText("Mostrando 1–6 de 13");
  // A mesma nota, no card: modelo e número, cliente, emissão com o ano e o valor.
  await page.goto(aListaSemOrdem(dados.pdf.numero, "&visao=cards"));
  const carta = page.locator("[role=listitem][data-nota]").first();
  await expect(carta).toContainText("NFS-e");
  await expect(carta).toContainText(`Nº ${dados.pdf.numero}`);
  await expect(carta).toContainText(nomeDoCliente());
  await expect(carta).toContainText(`Emitida em ${diaCurto(hoje)} ${hoje.slice(0, 4)}`);
  await expect(carta).toContainText(dinheiro("2.500,00"));
  await expect(carta).toContainText("PDF");
  // De volta à Lista, o resto do estado segue no endereço.
  await page.getByRole("tab", { name: "Lista" }).click();
  await expect(page).not.toHaveURL(/visao=/, DEPOIS_DA_ACAO);
  await expect(page).toHaveURL(new RegExp(`busca=${dados.pdf.numero}`));
});

test("Recebidas mostra as notas de fornecedores, sem Vincular, e o endereço guarda o lado", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoFornecedor(), "&lado=recebidas"));
  await expect(page.getByRole("radio", { name: /Recebidas/ })).toHaveAttribute("aria-checked", "true");
  const saida = linha(page, dados.saida.numero);
  await expect(saida).toBeVisible(DEPOIS_DA_ACAO);
  await expect(saida).toContainText(nomeDoFornecedor());
  await expect(saida).toContainText("NF-e nº");
  await expect(saida).toContainText("Waze");
  await expect(saida).toContainText("Sem lançamento");
  await expect(saida.getByRole("button", { name: /^Vincular/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2 }).first()).toContainText(/recebidas?/);

  // Trocar de lado pelo cartão leva o lado ao endereço e volta à página 1.
  await page.getByRole("radio", { name: /Emitidas/ }).click();
  await expect(page).not.toHaveURL(/lado=/, DEPOIS_DA_ACAO);
  await expect(page.getByRole("radio", { name: /Emitidas/ })).toHaveAttribute("aria-checked", "true");
});

test("a empresa e o mês entram no endereço e na consulta", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  await expect(linha(page, dados.pdf.numero)).toBeVisible(DEPOIS_DA_ACAO);
  await page.getByRole("combobox", { name: "Empresa" }).click();
  await page.getByRole("option", { name: "Waze", exact: true }).click();
  await expect(page).toHaveURL(/empresa=waze/, DEPOIS_DA_ACAO);
  // As notas deste cliente são da Plugga: com a Waze, a lista fica vazia.
  await expect(page.getByText("Nenhuma nota com esses filtros")).toBeVisible(DEPOIS_DA_ACAO);
  await page.getByRole("combobox", { name: "Empresa" }).click();
  await page.getByRole("option", { name: /^Todas as empresas/ }).click();
  await expect(page).not.toHaveURL(/empresa=/, DEPOIS_DA_ACAO);
  await expect(linha(page, dados.pdf.numero)).toBeVisible(DEPOIS_DA_ACAO);

  // Todo o período inclui tudo, e o mês de hoje é o padrão (não aparece no endereço).
  await page.getByRole("combobox", { name: "Mês de emissão" }).click();
  await page.getByRole("option", { name: "Todo o período" }).click();
  await expect(page).toHaveURL(/mes=todos/, DEPOIS_DA_ACAO);
  await expect(page.getByRole("heading", { level: 2 }).first().locator("xpath=following-sibling::span")).toHaveText("em todo o período");
  await page.getByRole("combobox", { name: "Mês de emissão" }).click();
  await page.getByRole("option", { name: new RegExp(`de ${hoje.slice(0, 4)}$`) }).first().click();
  await expect(page).not.toHaveURL(/mes=/, DEPOIS_DA_ACAO);
});

test("selecionar notas soma o valor sem a cancelada e baixa os arquivos num .zip, com o formato escolhido", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  await expect(linha(page, dados.pdf.numero)).toBeVisible(DEPOIS_DA_ACAO);
  await page.getByRole("button", { name: "Selecionar notas" }).click();
  for (const n of [dados.pdf.numero, dados.xml.numero, dados.cancelada.numero]) await linha(page, n).getByRole("checkbox").check();

  // A cancelada (R$ 777,00) conta na seleção, mas não entra no total: 2.500,00 + 1.234,50.
  const barra = page.getByRole("region", { name: "Ações em lote" });
  await expect(barra).toContainText("3 selecionadas");
  await expect(barra).toContainText("R$ 3.734,50");
  await expect(linha(page, dados.pdf.numero)).toHaveAttribute("data-selecionada", "true");

  // O padrão é PDF e XML: os três têm arquivo.
  const [zip] = await Promise.all([page.waitForEvent("download", DEPOIS_DA_ACAO), barra.getByRole("button", { name: "Aplicar" }).click()]);
  expect(zip.suggestedFilename()).toBe("notas-fiscais.zip");
  await expect(page.getByText("3 arquivos baixados.")).toBeVisible(DEPOIS_DA_ACAO);

  // Só XML: o PDF das outras duas fica de fora, e a tela diz quantas notas ficaram.
  await barra.getByRole("combobox", { name: "Formato dos arquivos" }).click();
  await page.getByRole("option", { name: "Só XML" }).click();
  await Promise.all([page.waitForEvent("download", DEPOIS_DA_ACAO), barra.getByRole("button", { name: "Aplicar" }).click()]);
  await expect(page.getByText("1 arquivo baixado. 2 notas ficaram de fora por estarem sem arquivo XML.")).toBeVisible(DEPOIS_DA_ACAO);

  // Marcar só a nota sem arquivo: a API recusa (404) e a tela mostra o motivo, sem baixar nada.
  await barra.getByRole("button", { name: /Limpar/ }).click();
  await expect(barra).toHaveCount(0);
  await page.getByRole("button", { name: "Selecionar notas" }).click();
  await linha(page, dados.semArquivo.numero).getByRole("checkbox").check();
  await barra.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nenhuma das notas escolhidas tem arquivo para baixar." })).toBeVisible(DEPOIS_DA_ACAO);

  // "Marcar todas" marca só a página, e sair da seleção desmarca tudo.
  await barra.getByRole("button", { name: /Limpar/ }).click();
  await page.getByRole("button", { name: "Selecionar notas" }).click();
  await page.getByRole("checkbox", { name: "Selecionar todas as notas da página" }).check();
  await expect(page.getByRole("region", { name: "Ações em lote" })).toContainText("8 selecionadas");
  await page.getByRole("button", { name: "Sair da seleção" }).click();
  await expect(page.getByRole("region", { name: "Ações em lote" })).toHaveCount(0);
});

test("Anexar põe o arquivo na nota: o selo PDF aparece, e um arquivo que não é PDF nem XML é recusado antes de enviar", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(nomeDoCliente()));
  const nota = linha(page, dados.semArquivo.numero);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);

  const [ruim] = await Promise.all([page.waitForEvent("filechooser"), nota.getByRole("button", { name: /^Anexar/ }).click()]);
  await ruim.setFiles({ name: "texto.txt", mimeType: "text/plain", buffer: Buffer.from("nada de nota") });
  await expect(page.getByRole("alert").filter({ hasText: "Este arquivo não é nenhum dos dois." })).toBeVisible();
  await expect(nota.getByRole("button", { name: /^Anexar/ })).toBeVisible();

  const [bom] = await Promise.all([page.waitForEvent("filechooser"), nota.getByRole("button", { name: /^Anexar/ }).click()]);
  await bom.setFiles(PDF);
  await expect(page.getByText(`Arquivo anexado à nota nº ${dados.semArquivo.numero}.`)).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nota).toContainText("PDF", DEPOIS_DA_ACAO);
  await expect(nota.getByRole("button", { name: /^Anexar/ })).toHaveCount(0);
  // Agora a nota tem arquivo: sai da situação "Sem arquivo".
  await page.goto(aLista(nomeDoCliente(), "&situacao=sem_arquivo"));
  await expect(page.getByText("Nenhuma nota com esses filtros")).toBeVisible(DEPOIS_DA_ACAO);
});

test("o menu da nota mostra o que a gerência pode fazer, e o olho abre os detalhes", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(aLista(dados.pdf.numero));
  const nota = linha(page, dados.pdf.numero);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);
  await nota.getByRole("button", { name: /^Mais ações/ }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Ver detalhes", "Baixar arquivo", "Vincular lançamento", "Editar", "Cancelar nota", "Excluir nota"]);
  await page.keyboard.press("Escape");
  await nota.getByRole("button", { name: `Ver a nota nº ${dados.pdf.numero}` }).click();
  await expect(page.locator("dialog[open], [role=dialog]").first()).toBeVisible(DEPOIS_DA_ACAO);
});

test("Registrar nota pela janela da cobrança cria a nota, vincula e avança a etapa, e a nota aparece na lista", async ({ page }) => {
  await bloquearTerceiros(page);
  await page.goto(`/financeiro/lancamentos?lancamento=${dados.cobrancaDaFicha.id}`);
  const ficha = page.locator("dialog[open]").first();
  await expect(ficha.getByText("Pendente").first()).toBeVisible(DEPOIS_DA_ACAO);
  await ficha.getByRole("button", { name: "Registrar nota" }).first().click();

  const dialogo = page.getByRole("dialog", { name: "Registrar nota" });
  await dialogo.getByLabel(/^Número da nota/).fill(dados.numeroDaFicha);
  await dialogo.locator("input[type=file]").setInputFiles(PDF);
  const resposta = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/financeiro/lancamentos/${dados.cobrancaDaFicha.id}/acoes`, DEPOIS_DA_ACAO);
  await dialogo.getByRole("button", { name: "Registrar nota" }).click();
  const r = await resposta;
  expect(r.status(), await r.text()).toBe(200);
  // O id da nota criada vem SÓ do `notaFiscalCriada.id` da resposta da ação (o id que o INSERT da transação devolveu); sem ele, a guarda da limpeza aborta (o seguro).
  const corpo = (await r.json()) as { id: string; notaFiscalCriada?: { id: string } };
  expect(corpo.id).toBe(dados.cobrancaDaFicha.id);
  expect(corpo.notaFiscalCriada?.id, "a resposta da ação registrar_nf traz a nota criada").toBeTruthy();
  registrarNotaDoRun(corpo.notaFiscalCriada!.id);

  // A etapa avança e a janela passa a mostrar a nota; o botão principal vira o boleto.
  await expect(ficha.getByText(`Nº ${dados.numeroDaFicha}`)).toBeVisible(DEPOIS_DA_ACAO);
  await expect(ficha.getByRole("button", { name: "Anexar boleto" })).toBeVisible();

  // A nota está em Notas fiscais, com o arquivo; o lançamento dela é a cobrança (o código aparece na linha).
  await page.goto(aLista(dados.numeroDaFicha));
  const nota = linha(page, dados.numeroDaFicha);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nota).toContainText(dados.cobrancaDaFicha.codigo);
  await expect(nota).toContainText("PDF");
});

test("Adicionar nota pela janela: o PDF e os campos criam a nota; Editar pede o motivo da correção", async ({ page }) => {
  await bloquearTerceiros(page);
  const numero = novoNumero();
  await page.goto(aListaSemOrdem(nomeDoCliente()));
  await page.getByRole("button", { name: "Adicionar nota" }).first().click();
  const janela = page.getByRole("dialog", { name: "Adicionar nota" });
  await janela.locator('input[type="file"]').setInputFiles(PDF);
  await janela.getByRole("combobox", { name: /Empresa/ }).click();
  await page.getByRole("option", { name: /Plugga/ }).first().click();
  // Ao fechar, o seletor da Empresa devolve o foco a si: só depois disso o Cliente recebe a busca.
  await expect(janela.getByRole("combobox", { name: /Empresa/ })).toBeFocused();
  const cliente = janela.getByRole("combobox", { name: /Cliente/ });
  await cliente.fill(nomeDoCliente().slice(0, 24));
  await page.getByRole("option", { name: new RegExp(sufixo) }).first().click();
  await janela.getByLabel("Número da nota").fill(numero);
  await janela.getByLabel("Valor da nota").fill("321,00");
  await janela.getByRole("button", { name: "Adicionar nota" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: /Nota .*registrada|adicionada/i }).first()).toBeVisible(DEPOIS_DA_ACAO);
  await page.goto(aLista(numero));
  const nota = linha(page, numero);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);
  await expect(nota.getByText("R$ 321,00")).toBeVisible();
  await expect(nota.getByText("PDF")).toBeVisible();
  // O id que a RESPOSTA devolveu: a nota registrada pela janela entra no registro do run para o teardown.
  const lista = await page.request.get(`/api/financeiro/notas-fiscais?lado=entrada&busca=${numero}`);
  const { itens } = (await lista.json()) as { itens: { id: string; numero: string }[] };
  const criada = itens.find((n) => n.numero === numero);
  expect(criada).toBeTruthy();
  registrarNotaDoRun(criada!.id);

  // Editar: sem o motivo a API recusa; com ele a nota muda.
  await nota.getByRole("button", { name: /^Mais ações/ }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const edicao = page.getByRole("dialog", { name: /Editar nota|Adicionar nota/ });
  await edicao.getByLabel("Valor da nota").fill("322,00");
  await edicao.getByRole("button", { name: "Salvar" }).click();
  await expect(edicao.getByText(/motivo/i).first()).toBeVisible();
  await edicao.getByLabel("Motivo da correção").fill("Valor corrigido (sintético)");
  await edicao.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, DEPOIS_DA_ACAO);
  await expect(linha(page, numero).getByText("R$ 322,00")).toBeVisible(DEPOIS_DA_ACAO);
});

test("Vincular lançamento: a janela oferece o lançamento do cliente sem nota e a nota passa a mostrar o código", async ({ page, request, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const numero = novoNumero();
  const id = await criarNota(request, origin, { numero, valor: "1500.00", contraparteId: dados.clienteId });
  expect(id).toBeTruthy();
  // Um lançamento do mesmo cliente, sem nota: a cobrança do mês retrasado.
  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const categoria = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.ativa)!;
  const retrasado = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 3, 1)).toISOString().slice(0, 7);
  const cobranca = await request.post("/api/financeiro/cobrancas", { headers: { origin }, data: {
    empresa: "plugga", clientId: dados.clienteId, competencia: retrasado, categoriaId: categoria.id, descricao: `Vínculo ${marca()} NF ${sufixo} (sintético)`, valor: "1500.00", vencimento,
  } });
  expect(cobranca.status(), await cobranca.text()).toBe(201);
  const { codigo } = (await cobranca.json()) as Lancamento;

  await page.goto(aLista(numero));
  const nota = linha(page, numero);
  await expect(nota).toBeVisible(DEPOIS_DA_ACAO);
  await nota.getByRole("button", { name: "Vincular" }).click();
  const janela = page.getByRole("dialog", { name: "Vincular lançamento" });
  await expect(janela.getByText(codigo).first()).toBeVisible(DEPOIS_DA_ACAO);
  await janela.getByText(codigo).first().click();
  await janela.getByRole("button", { name: "Vincular", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, DEPOIS_DA_ACAO);
  await expect(linha(page, numero).getByText(codigo, { exact: true })).toBeVisible(DEPOIS_DA_ACAO);
});

test("Cancelar pede o motivo (criado no campo) e a nota fica esmaecida; Excluir não pede motivo e a nota some", async ({ page, request, baseURL }) => {
  await bloquearTerceiros(page);
  const origin = new URL(baseURL!).origin;
  const paraCancelar = novoNumero();
  const paraExcluir = novoNumero();
  await criarNota(request, origin, { numero: paraCancelar, valor: "55.00", contraparteId: dados.clienteId });
  await criarNota(request, origin, { numero: paraExcluir, valor: "56.00", contraparteId: dados.clienteId });
  const motivo = `Emitida em duplicidade ${sufixo} (sintético)`;

  await page.goto(aLista(paraCancelar));
  await linha(page, paraCancelar).getByRole("button", { name: /^Mais ações/ }).click();
  await page.getByRole("menuitem", { name: "Cancelar nota" }).click();
  const popup = page.getByRole("dialog", { name: "Cancelar esta nota?" });
  await popup.getByRole("button", { name: "Cancelar nota" }).click();
  await expect(popup).toBeVisible();
  await popup.getByRole("combobox", { name: "Motivo" }).fill(motivo);
  await page.getByRole("option", { name: /Criar motivo/ }).click();
  await popup.getByRole("button", { name: "Cancelar nota" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, DEPOIS_DA_ACAO);
  await expect(linha(page, paraCancelar).getByText("Cancelada").first()).toBeVisible(DEPOIS_DA_ACAO);

  // O motivo criado passa a ser oferecido na lista.
  const opcoes = (await (await page.request.get("/api/financeiro/notas-fiscais/opcoes?tipo=entrada")).json()) as { motivosDeCancelamento: string[] };
  expect(opcoes.motivosDeCancelamento).toContain(motivo);

  await page.goto(aLista(paraExcluir));
  await linha(page, paraExcluir).getByRole("button", { name: /^Mais ações/ }).click();
  await page.getByRole("menuitem", { name: "Excluir nota" }).click();
  const exclusao = page.getByRole("dialog", { name: "Excluir esta nota?" });
  await expect(exclusao.getByLabel("Motivo")).toHaveCount(0);
  await exclusao.getByRole("button", { name: "Excluir nota" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0, DEPOIS_DA_ACAO);
  await expect(linha(page, paraExcluir)).toHaveCount(0);
});

test("quem não é da tela Fiscal não abre a página, e Contas a receber só lê as emitidas", async ({ browser, baseURL }) => {
  const { contexto, pagina } = await comoUsuario(browser, baseURL!, "financeiro.receber.e2e@plugga.local", "203.0.113.233");
  try {
    // Sem a tela Fiscal, a página não existe para a pessoa: o menu a leva ao início.
    await pagina.goto("/financeiro/notas-fiscais");
    await expect(pagina).not.toHaveURL(/notas-fiscais/, DEPOIS_DA_ACAO);
    await expect(pagina.getByRole("heading", { name: "Notas fiscais", level: 1 })).toHaveCount(0);

    // A API recorta por lado: as emitidas, lidas; as recebidas, recusadas. E nada de gerência.
    const entradas = await pagina.request.get(`/api/financeiro/notas-fiscais?lado=entrada&busca=${Number(dados.pdf.numero)}&limite=200`);
    expect(entradas.status(), await entradas.text()).toBe(200);
    const lista = (await entradas.json()) as { itens: { id: string; numero: string; tipo: string; pode: { corrigir: boolean; cancelar: boolean; excluir: boolean } }[]; resumo: { saidas: unknown } };
    const nossa = lista.itens.find((n) => n.numero === String(Number(dados.pdf.numero)));
    expect(nossa, "a nota emitida registrada pelo admin é lida por Contas a receber").toBeTruthy();
    expect(lista.itens.every((n) => n.tipo === "entrada")).toBe(true);
    expect(nossa!.pode).toEqual({ corrigir: false, cancelar: false, excluir: false });
    expect(lista.resumo.saidas).toBeNull();
    await recusaAsMutacoesDeGerencia(pagina, baseURL!, nossa!.id);
    const saidas = await pagina.request.get("/api/financeiro/notas-fiscais?lado=saida");
    expect(saidas.status()).toBe(403);
    // O .zip também respeita o lado: a nota recebida fica fora do alcance.
    const zip = await pagina.request.post("/api/financeiro/notas-fiscais/arquivos", { headers: { origin: new URL(baseURL!).origin }, data: { ids: [dados.saida.id], formato: "todos" } });
    expect(zip.status()).toBe(404);
  } finally {
    await contexto.close();
  }
});

test("quem tem a tela Fiscal mas não é da gerência vê a lista sem anexar, vincular, editar, cancelar nem excluir, e a API recusa", async ({ browser, baseURL }) => {
  const { contexto, pagina } = await comoUsuario(browser, baseURL!, "financeiro.membro.e2e@plugga.local", "203.0.113.234");
  try {
    // Registra de verdade (o id da resposta da criação entra no registro do run): a pessoa pode registrar, não corrigir.
    const H = { origin: new URL(baseURL!).origin };
    const criada = await pagina.request.post("/api/financeiro/notas-fiscais", { headers: H, multipart: {
      dados: JSON.stringify({ tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: dados.membro.numero, emitidaEm: hoje, valor: "700.00", contraparteId: dados.clienteId }),
    } });
    expect(criada.status(), await criada.text()).toBe(201);
    dados.membro.id = ((await criada.json()) as { id: string }).id;
    registrarNotaDoRun(dados.membro.id);

    await pagina.goto(aLista(dados.membro.numero));
    await expect(pagina.getByRole("heading", { name: "Notas fiscais", level: 1 })).toBeVisible(DEPOIS_DA_ACAO);
    const minha = linha(pagina, dados.membro.numero);
    await expect(minha).toBeVisible(DEPOIS_DA_ACAO);
    // A nota dela não tem arquivo nem lançamento, mas a tela não oferece anexar nem vincular.
    await expect(minha.getByRole("button", { name: /^Anexar/ })).toHaveCount(0);
    await expect(minha.getByRole("button", { name: /^Vincular/ })).toHaveCount(0);
    await expect(minha).toContainText("Sem arquivo");
    await expect(minha).toContainText("Sem lançamento");

    // O menu só tem o que ela pode.
    await minha.getByRole("button", { name: /^Mais ações/ }).click();
    await expect(pagina.getByRole("menuitem")).toHaveText(["Ver detalhes"]);
    await pagina.keyboard.press("Escape");
    await pagina.goto(aLista(dados.pdf.numero));
    await linha(pagina, dados.pdf.numero).getByRole("button", { name: /^Mais ações/ }).click();
    await expect(pagina.getByRole("menuitem")).toHaveText(["Ver detalhes", "Baixar arquivo"]);
    await pagina.keyboard.press("Escape");

    // Baixar os arquivos em lote é de quem enxerga a nota.
    const zip = await pagina.request.post("/api/financeiro/notas-fiscais/arquivos", { headers: H, data: { ids: [dados.pdf.id], formato: "todos" } });
    expect(zip.status(), await zip.text()).toBe(200);
    expect(zip.headers()["content-type"]).toContain("application/zip");

    // ...e a API recusa de fato quem tenta direto pela rota da web.
    await recusaAsMutacoesDeGerencia(pagina, baseURL!, dados.membro.id);
  } finally {
    await contexto.close();
  }
});

test("o título da lista e o rodapé dos cartões não mostram pedaço de texto em 1440, 1280 e 1024", async ({ page }) => {
  for (const lado of ["entrada", "saida"]) {
    await page.goto(`/financeiro/notas-fiscais?lado=${lado}`);
    for (const situacao of ["Todas", "Canceladas"]) {
      await page.getByRole("tab", { name: situacao }).click();
      for (const width of [1440, 1280, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.locator("h2").first().evaluate((h2) => {
          const caixa = h2.parentElement!.getBoundingClientRect();
          const titulo = h2.getBoundingClientRect();
          const mes = h2.nextElementSibling!;
          const m = mes.getBoundingClientRect();
          // O complemento aparece inteiro dentro da caixa ou fica inteiro fora dela (escondido).
          const inteiro = m.right <= caixa.right + 1 && m.bottom <= caixa.bottom + 1 && mes.scrollWidth <= mes.clientWidth;
          const escondido = m.top >= caixa.bottom;
          return { titulo: titulo.right <= caixa.right + 1, complemento: inteiro || escondido };
        }), { message: `${lado} ${situacao} ${width}` }).toEqual({ titulo: true, complemento: true });
        await expect.poll(() => page.locator("[role=radio][data-lado]").evaluateAll((cartoes) => cartoes.every((c) => {
          const texto = c.querySelector("small")!;
          return texto.getBoundingClientRect().right <= c.getBoundingClientRect().right && texto.scrollWidth <= texto.clientWidth;
        })), { message: `cartões ${width}` }).toBe(true);
      }
    }
  }
});
