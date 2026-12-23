import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { CreateClientResponse, Deal, Lancamento, OpcoesDoFinanceiro, Pipeline, PipelinePeopleResponse } from "@plugga/shared";

import { bloquearTerceiros } from "./support/sem-terceiros";

/**
 * CRM / 05F Financeiro e 05G Documentos da ficha do cliente. Dados sintéticos criados por API: um cliente, duas cobranças
 * (uma vencida e uma a faturar), um negócio ligado ao cliente num pipeline próprio e um PDF anexado ao negócio.
 */
test.use({ extraHTTPHeaders: { "x-forwarded-for": process.env.E2E_IP || "203.0.113.212" }, contextOptions: { reducedMotion: "reduce" } });
test.describe.configure({ mode: "serial", timeout: 120_000 });

const sufixo = Date.now().toString(36).toUpperCase();
const nomeDoCliente = `Cliente E2E ficha ${sufixo} (sintético)`;
const dia = (dias: number) => new Date(Date.now() - 4 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
const mes = (deslocamento: number) => {
  const data = new Date(Date.now() - 4 * 3_600_000);
  data.setUTCMonth(data.getUTCMonth() + deslocamento, 1);
  return data.toISOString().slice(0, 7);
};

function pdf(texto: string): Buffer {
  const conteudo = `BT /F1 18 Tf 30 150 Td (${texto}) Tj ET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(conteudo)} >>\nstream\n${conteudo}\nendstream`,
  ];
  let corpo = "%PDF-1.4\n";
  const offsets = [0];
  objetos.forEach((objeto, indice) => { offsets.push(Buffer.byteLength(corpo)); corpo += `${indice + 1} 0 obj\n${objeto}\nendobj\n`; });
  const xref = Buffer.byteLength(corpo);
  corpo += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  corpo += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(`${corpo}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII=", "base64");

const dados = { clienteId: "", pipeline: null as Pipeline | null, negocio: null as Deal | null };

async function criarPorApi(request: APIRequestContext, origin: string) {
  const H = { origin };
  const cliente = await request.post("/api/clientes", { headers: H, data: { personType: "pj", name: nomeDoCliente, email: `ficha-${sufixo.toLowerCase()}@teste.local` } });
  expect(cliente.ok(), await cliente.text()).toBeTruthy();
  dados.clienteId = ((await cliente.json()) as CreateClientResponse).client.id;

  const opcoes = (await (await request.get("/api/financeiro/opcoes")).json()) as OpcoesDoFinanceiro;
  const receita = opcoes.categorias.find((c) => c.empresa === "plugga" && c.tipo === "receita" && c.ativa);
  expect(receita, "categoria de receita da Plugga no seed").toBeTruthy();
  const cobrar = async (descricao: string, valor: string, vencimento: string, competencia: string) => {
    const resposta = await request.post("/api/financeiro/cobrancas", { headers: H, data: { empresa: "plugga", clientId: dados.clienteId, competencia, categoriaId: receita!.id, descricao, valor, vencimento, ucIds: [] } });
    expect(resposta.ok(), await resposta.text()).toBeTruthy();
    return (await resposta.json()) as Lancamento;
  };
  await cobrar(`Parcela vencida E2E ${sufixo}`, "1200.00", dia(-4), mes(-2));
  await cobrar(`Parcela a faturar E2E ${sufixo}`, "3620.00", dia(27), mes(-1));

  const pessoas = (await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json()) as PipelinePeopleResponse;
  const pipeline = await request.post("/api/pipelines", { headers: H, data: {
    companyId: "plugga", name: `Ficha E2E ${sufixo}`, description: null, valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: [{ name: "Entrada", color: "#0077FF", staleAfterDays: null, asksClientConversion: false }], tags: [], lossReasons: [], members: [],
  } });
  expect(pipeline.ok(), await pipeline.text()).toBeTruthy();
  dados.pipeline = (await pipeline.json()) as Pipeline;
  const negocio = await request.post("/api/leads", { headers: H, data: {
    pipelineId: dados.pipeline.id, stageId: dados.pipeline.stages[0]!.id, ownerId: pessoas.people[0]!.id, title: `Negócio E2E ${sufixo}`, value: null, tagIds: [],
    lead: { personType: "pj", name: `Lead E2E ${sufixo}`, email: `lead-ficha-${sufixo.toLowerCase()}@teste.local` },
  } });
  expect(negocio.ok(), await negocio.text()).toBeTruthy();
  dados.negocio = (await negocio.json()) as Deal;
  const ligacao = await request.post(`/api/leads/${dados.negocio.id}/converter`, { headers: H, data: { resolution: { type: "link", clientId: dados.clienteId } } });
  expect(ligacao.ok(), await ligacao.text()).toBeTruthy();
  const documento = await request.post(`/api/leads/${dados.negocio.id}/documentos`, { headers: H, multipart: { category: "proposta", arquivo: { name: "Proposta E2E.pdf", mimeType: "application/pdf", buffer: pdf("Proposta sintetica") } } });
  expect(documento.ok(), await documento.text()).toBeTruthy();
}

test.beforeAll(async ({ request, baseURL }) => {
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await criarPorApi(request, new URL(baseURL!).origin);
});

test.afterAll(async ({ request, baseURL }) => {
  const H = { origin: new URL(baseURL!).origin };
  if (dados.pipeline) await request.post(`/api/pipelines/${dados.pipeline.id}/arquivar`, { headers: H, data: {} });
  if (dados.clienteId) await request.post(`/api/clientes/${dados.clienteId}/inactivate`, { headers: H, data: {} });
});

async function abrirAba(page: Page, aba: "Financeiro" | "Documentos") {
  await bloquearTerceiros(page);
  await page.goto(`/clientes?cliente=${dados.clienteId}`);
  const ficha = page.getByRole("dialog", { name: `Ficha de ${nomeDoCliente}` });
  await ficha.getByRole("tab", { name: aba, exact: true }).click();
  return ficha;
}

test("Financeiro: a linha da cobrança recebida em parte mostra o saldo, como os totais e a lista de Lançamentos", async ({ page }) => {
  // O recebimento parcial é do Financeiro (com suíte própria): aqui só a resposta da lista muda, para conferir o que a ficha mostra.
  await page.route("**/api/financeiro/lancamentos?*", async (rota) => {
    const resposta = await rota.fetch();
    const lista = (await resposta.json()) as { itens: { descricao: string; valorRecebido: string | null; saldoEmAberto?: string; valorVigente?: string }[] };
    for (const item of lista.itens.filter((i) => i.descricao === `Parcela a faturar E2E ${sufixo}`)) Object.assign(item, { valorRecebido: "1000.00", saldoEmAberto: "2620.00", valorVigente: "2620.00" });
    await rota.fulfill({ response: resposta, json: lista });
  });
  const ficha = await abrirAba(page, "Financeiro");
  const linha = ficha.getByRole("tabpanel", { name: "Financeiro" }).getByRole("listitem").filter({ hasText: `Parcela a faturar E2E ${sufixo}` });
  await expect(linha).toContainText("R$ 2.620,00");
  await expect(linha).not.toContainText("R$ 3.620,00");
});

test("Financeiro: resumo e cobranças do cliente, detalhes e pop-up de exclusão como no Figma", async ({ page }) => {
  const ficha = await abrirAba(page, "Financeiro");
  const painel = ficha.getByRole("tabpanel", { name: "Financeiro" });
  await expect(painel.getByRole("heading", { name: "Situação dos valores" })).toBeVisible();
  // Em aberto e Vencido vêm de GET financeiro/clientes/:id/cobrancas; recebido sai da lista; "A faturar" e "contratados" não têm dado na API.
  await expect(painel.getByText("de — contratados")).toBeVisible();
  const legenda = painel.getByRole("list").first();
  await expect(legenda.getByRole("listitem").filter({ hasText: "Recebido" })).toContainText("R$ 0,00");
  await expect(legenda.getByRole("listitem").filter({ hasText: "Em aberto" })).toContainText("R$ 3.620,00");
  await expect(legenda.getByRole("listitem").filter({ hasText: "Vencido" })).toContainText("R$ 1.200,00");
  await expect(legenda.getByRole("listitem").filter({ hasText: "A faturar" })).toContainText("—");

  const vencida = painel.getByRole("listitem").filter({ hasText: `Parcela vencida E2E ${sufixo}` });
  await expect(vencida).toContainText("Vencida");
  await expect(vencida).toContainText("Há 4 dias");
  const emAberto = painel.getByRole("listitem").filter({ hasText: `Parcela a faturar E2E ${sufixo}` });
  await expect(emAberto).toContainText("Em aberto");
  await expect(emAberto).toContainText("Em 27 dias");
  await expect(ficha.getByRole("button", { name: "Nova cobrança" })).toBeEnabled();

  await vencida.getByRole("button", { name: /^Excluir / }).click();
  const popup = page.getByRole("dialog", { name: `Excluir Parcela vencida E2E ${sufixo}?` });
  await expect(popup.getByText("Essa ação não pode ser desfeita.")).toBeVisible();
  await expect(popup.getByText("R$ 1.200,00 · Vencida")).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(popup).toBeHidden();

  await vencida.getByRole("button", { name: /^Ver detalhes de/ }).click();
  const detalhes = page.getByRole("dialog", { name: `Parcela vencida E2E ${sufixo}` });
  await expect(detalhes.getByText("R$ 1.200,00")).toBeVisible();
  await expect(detalhes.getByText("Valor da parcela")).toBeVisible();
  await expect(detalhes.getByText("Linha digitável do boleto")).toBeVisible();
  await expect(detalhes.getByRole("button", { name: "Marcar como paga" })).toBeVisible();
  await expect(detalhes.getByRole("heading", { name: "Histórico" })).toBeVisible();
  await expect(detalhes.getByText("Cobrança gerada")).toBeVisible();
  // Recém-gerada ainda não aceita recebimento: a tela diz por quê, sem abrir o formulário.
  await detalhes.getByRole("button", { name: "Marcar como paga" }).click();
  await expect(detalhes.getByRole("alert")).toContainText("precisa estar com o boleto gerado ou enviada");
  await detalhes.getByRole("button", { name: "Fechar" }).click();
  await expect(detalhes).toBeHidden();

  // "Nova cobrança" abre a janela Novo lançamento já em Receita, com o cliente da ficha.
  await ficha.getByRole("button", { name: "Nova cobrança" }).click();
  const nova = page.getByRole("dialog", { name: "Novo lançamento" });
  await expect(nova.getByRole("radio", { name: /Receita/ })).toBeChecked({ timeout: 30_000 });
  await expect(nova.getByRole("combobox", { name: /^Cliente/ })).toHaveValue(nomeDoCliente);
  await nova.getByRole("button", { name: "Fechar" }).click();
  await expect(nova).toBeHidden();

  // Excluir é cancelar o lançamento, com o motivo que a API exige.
  await vencida.getByRole("button", { name: /^Excluir / }).click();
  await popup.getByRole("button", { name: "Excluir" }).click();
  // Cancelar a receita não pede motivo: só confirma.
  const cancelamento = page.getByRole("dialog", { name: "Cancelar esta receita?" });
  await expect(cancelamento.getByRole("textbox")).toHaveCount(0);
  await cancelamento.getByRole("button", { name: "Cancelar receita" }).click();
  await expect(cancelamento).toBeHidden({ timeout: 30_000 });
  await expect(vencida).toHaveCount(0);
  await expect(legenda.getByRole("listitem").filter({ hasText: "Vencido" })).toContainText("R$ 0,00");
});

test("Documentos: lista, filtro, visualização, anexo de arquivos novos e exclusão", async ({ page }) => {
  const ficha = await abrirAba(page, "Documentos");
  const painel = ficha.getByRole("tabpanel");
  await expect(painel.getByRole("heading", { name: "1 documento" })).toBeVisible({ timeout: 30_000 });
  await expect(painel.getByRole("button", { name: "Proposta E2E.pdf", exact: true })).toBeVisible();
  await expect(painel.getByText("— aguardando assinatura")).toBeVisible();
  await painel.getByRole("button", { name: /^Documentos do cliente/ }).click();
  await expect(painel.getByText("Nenhum documento neste grupo.")).toBeVisible();
  await painel.getByRole("button", { name: /^Todos/ }).click();

  await painel.getByRole("button", { name: "Visualizar Proposta E2E.pdf" }).click();
  const visualizar = page.getByRole("dialog", { name: "Proposta E2E.pdf" });
  await expect(visualizar.getByText("Categoria")).toBeVisible();
  await expect(visualizar.getByText("Enviado por", { exact: true })).toBeVisible();
  await expect(visualizar.getByText("Situação", { exact: true })).toBeVisible();
  await expect(visualizar.getByRole("link", { name: "Baixar PDF" })).toHaveAttribute("href", /\/documentos\/.+\/download$/);
  await visualizar.getByRole("button", { name: "Fechar" }).click();

  await ficha.getByRole("button", { name: "Enviar documento" }).click();
  const anexar = page.getByRole("dialog", { name: "Anexar documento" });
  await anexar.getByLabel("Escolher arquivos").setInputFiles([
    { name: "Cartão E2E.png", mimeType: "image/png", buffer: png },
    { name: "Procuração E2E.pdf", mimeType: "application/pdf", buffer: pdf("Procuracao sintetica") },
    { name: "planilha.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("x") },
  ]);
  await expect(anexar.getByText("Formato não aceito. Use PDF, JPG ou PNG.")).toBeVisible();
  await anexar.getByRole("button", { name: "Remover planilha.xlsx" }).click();
  await expect(anexar.getByRole("button", { name: "Anexar 2 documentos" })).toBeEnabled({ timeout: 30_000 });
  await anexar.getByRole("button", { name: "Anexar 2 documentos" }).click();
  await expect(anexar).toBeHidden({ timeout: 30_000 });
  await expect(painel.getByRole("heading", { name: "3 documentos" })).toBeVisible();
  await expect(painel.getByRole("button", { name: "Cartão E2E.png", exact: true })).toBeVisible();

  await painel.getByRole("button", { name: "Excluir Cartão E2E.png" }).click();
  const popup = page.getByRole("dialog", { name: "Excluir Cartão E2E.png?" });
  await expect(popup.getByText("Essa ação não pode ser desfeita.")).toBeVisible();
  await popup.getByRole("button", { name: "Cancelar" }).click();
  await expect(painel.getByRole("heading", { name: "3 documentos" })).toBeVisible();
  await painel.getByRole("button", { name: "Excluir Cartão E2E.png" }).click();
  await page.getByRole("dialog", { name: "Excluir Cartão E2E.png?" }).getByRole("button", { name: "Excluir" }).click();
  await expect(painel.getByRole("heading", { name: "2 documentos" })).toBeVisible();
  await expect(painel.getByRole("button", { name: "Cartão E2E.png", exact: true })).toHaveCount(0);
});
