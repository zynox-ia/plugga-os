import { expect as expectBase, test, type Locator } from "@playwright/test";
import { pipelineParaEdicao, type DealDetail, type Pipeline, type PipelinePeopleResponse, type PipelineProcessProfile } from "@plugga/shared";

import { marcaDaExecucao } from "./support/execucao";

/** A API local fica lenta enquanto outras frentes recompilam: dá folga às esperas (envio de anexos, mudança de etapa). */
const expect = expectBase.configure({ timeout: 15_000 });

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII=", "base64");

/**
 * Passos do processo Solar depois da visita (Figma 245:117804 a 245:143260): Dossiê → Envio para Contratos,
 * Validação/Reanálise do kit, Aceites, Encaminhar para Compras, Retornar etapa, ganho com cliente e Cancelamento após aceite.
 * Precisa de um técnico real de Engenharia (E2E_TECNICO_VISITA_ID) para chegar à etapa Documentos.
 */
test("passos do processo Solar: dossiê, kit, aceites, compras, retorno, ganho e cancelamento", async ({ page, request, baseURL }) => {
  test.skip(!process.env.E2E_TECNICO_VISITA_ID, "Defina E2E_TECNICO_VISITA_ID (pessoa ativa da Engenharia) para percorrer a visita real.");
  test.setTimeout(240_000);
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  const headers = { origin: baseURL! };
  const enviar = async <T>(url: string, data: object, metodo: "post" | "put" = "post"): Promise<T> => {
    const resposta = await request[metodo](url, { headers, data });
    expect(resposta.ok(), await resposta.text()).toBe(true);
    return resposta.json();
  };
  const pessoas: PipelinePeopleResponse = await (await request.get("/api/pipelines/pessoas?companyId=plugga")).json();
  const campo = (name: string, type: "select" | "number", options: string[] = []) => ({ name, type, options: options.map((name) => ({ name })), showOnCard: false, showInList: true });
  let pipeline = await enviar<Pipeline>("/api/pipelines", {
    companyId: "plugga", name: `${marcaDaExecucao()} passos Solar ${Date.now()}`, description: null, valueLabel: "Valor", color: "#0077FF", wonLabel: "Ganho", lostLabel: "Perdido",
    stages: ["Atendimento", "Qualificação", "Proposta", "Visita", "Documentos"].map((name) => ({ name, color: "#0077FF", staleAfterDays: null, asksClientConversion: false })),
    tags: [], lossReasons: [], fields: [campo("Instalação", "select", ["Residencial", "Comercial", "Rural"]), campo("Consumo", "number"), campo("Telhado", "select", ["Laje", "Solo"]), campo("Área", "number"), campo("Potência", "number")],
  });
  const fields = pipeline.fields!;
  const processProfile: PipelineProcessProfile = { key: "solar_commercial", version: 1, bindings: {
    installationType: { fieldId: fields[0]!.id, options: { residential: fields[0]!.options[0]!.id, commercial: fields[0]!.options[1]!.id, rural: fields[0]!.options[2]!.id } },
    averageConsumptionKwh: { fieldId: fields[1]!.id }, roofType: { fieldId: fields[2]!.id }, availableAreaM2: { fieldId: fields[3]!.id }, estimatedPowerKwp: { fieldId: fields[4]!.id },
  } };
  pipeline = await enviar<Pipeline>(`/api/pipelines/${pipeline.id}`, { ...pipelineParaEdicao(pipeline), processProfile }, "put");
  const [atendimento, qualificacao, proposta, visita, documentos] = pipeline.stages;
  await enviar(`/api/pipelines/${pipeline.id}/processo-solar/ativacao`, { stages: { atendimento: atendimento!.id, qualificacao: qualificacao!.id, proposta: proposta!.id, visita: visita!.id, documentos: documentos!.id, validacaoKit: null } });
  const nome = `${marcaDaExecucao()} Solar passos`;
  const negocio = await enviar<DealDetail>("/api/leads", { pipelineId: pipeline.id, stageId: atendimento!.id, ownerId: pessoas.people[0]!.id, title: "Negócio passos Solar", value: "186400", lead: { personType: "pj", name: nome, email: `passos-${Date.now()}@teste.local`, phone: "(92) 99999-0000" } });

  // Caminho real até a etapa Documentos.
  const contato = ((await (await request.get(`/api/atividades?scope=target&dealId=${negocio.id}&limit=100`)).json()).activities as { id: string; ruleKey: string | null; version: number; currentRound: { id: string } }[]).find((item) => item.ruleKey === "solar:atendimento")!;
  await enviar(`/api/atividades/${contato.id}/conclusao`, { version: contato.version, roundId: contato.currentRound.id, outcome: { summary: "Cliente interessado", documentIds: [] } });
  const conta = await request.post(`/api/leads/${negocio.id}/documentos`, { headers, multipart: { category: "conta_de_energia", arquivo: { name: "conta.png", mimeType: "image/png", buffer: PNG } } });
  expect(conta.ok(), await conta.text()).toBe(true);
  const contaId = (await conta.json()).id;
  const versaoQualificacao = ((await (await request.get(`/api/leads/${negocio.id}`)).json()) as DealDetail).version;
  const projeto = await enviar<{ project: { id: string } }>(`/api/leads/${negocio.id}/projetos-solares`, { installationType: "commercial", consumerUnit: "9999415", averageConsumptionKwh: "3800", estimatedPowerKwp: "42.9", energyBillDocumentIds: [contaId], beneficiaryUcs: [{ id: crypto.randomUUID(), code: "9999416", averageConsumptionKwh: "1400" }], version: versaoQualificacao });
  const modelos = (await (await request.get(`/api/leads/${negocio.id}/propostas/modelos`)).json()).templates;
  const criada = await enviar<{ proposal: { id: string; revision: number } }>(`/api/leads/${negocio.id}/propostas`, { templateId: modelos[0].id, content: { ...modelos[0].defaults, amount: "186400" } });
  await enviar(`/api/leads/${negocio.id}/propostas/${criada.proposal.id}/gerar`, { revision: criada.proposal.revision });
  const versaoProposta = ((await (await request.get(`/api/leads/${negocio.id}`)).json()) as DealDetail).version;
  const os = await enviar<{ id: string }>(`/api/leads/${negocio.id}/visitas-solares`, { requestId: crypto.randomUUID(), version: versaoProposta, proposalId: criada.proposal.id, projectId: projeto.project.id, tecnicoId: process.env.E2E_TECNICO_VISITA_ID, data: "2099-01-15", horario: "14:30", local: "Local sintético", contato: "Contato sintético" });
  await enviar(`/api/engenharia/ordens-de-servico/${os.id}/acoes`, { acao: "check_in", confirmarAntecipado: true });
  const foto = await request.post(`/api/engenharia/ordens-de-servico/${os.id}/fotos`, { headers, multipart: { arquivo: { name: "foto.png", mimeType: "image/png", buffer: PNG } } });
  expect(foto.ok(), await foto.text()).toBe(true);
  await enviar(`/api/engenharia/ordens-de-servico/${os.id}/checklist-visita`, { estrutura: "Telhado", area: "100 m²", padraoEntrada: "Conferido", sombreamento: "Sem restrições" });
  await enviar(`/api/engenharia/ordens-de-servico/${os.id}/conclusao-visita`, { resultado: "escopo_confirmado" });
  await expect.poll(async () => ((await (await request.get(`/api/leads/${negocio.id}`)).json()) as DealDetail).stageId).toBe(documentos!.id);

  const abrirFicha = async () => {
    await page.goto(`/comercial/pipelines?pipeline=${pipeline.id}&lead=${negocio.id}`);
    return page.getByRole("dialog", { name: "Detalhes do lead" });
  };
  const trilha = (ficha: Locator) => ficha.getByRole("list", { name: "Etapas do negócio" });
  let ficha = await abrirFicha();

  // Dossiê → Envio para Contratos.
  await ficha.getByRole("button", { name: "Dossiê do negócio" }).click();
  const dossie = page.getByRole("dialog", { name: "Dossiê do negócio" });
  await expect(dossie.getByText("Contas de energia", { exact: true })).toBeVisible();
  await expect(dossie.getByText("UC 9999415 e UC 9999416")).toBeVisible();
  await expect(dossie.getByText("1 arquivo", { exact: true })).toBeVisible();
  await expect(dossie.getByText("Documentação do titular", { exact: true })).toBeVisible();
  await expect(dossie.getByText("Conferida", { exact: true })).toHaveCount(0);
  await expect(dossie.getByText("Visita técnica", { exact: true })).toHaveCount(0);
  await expect(dossie.getByText("Vigente", { exact: true })).toBeVisible();
  await dossie.getByRole("button", { name: "Revisar envio" }).click();
  const envio = page.getByRole("dialog", { name: "Envio para Contratos" });
  await expect(envio.getByLabel("Destino")).toHaveValue("Gestão de Contratos");
  await expect(envio.getByText("Obrigatório", { exact: true })).toBeVisible();
  await expect(envio.getByRole("button", { name: "Confirmar envio" })).toBeDisabled();
  await envio.getByRole("button", { name: "Cancelar" }).click();
  await expect(envio).toHaveCount(0);

  // Validação do Kit: kit, reanálise, aceites e compras.
  await trilha(ficha).getByRole("button", { name: "Validação do Kit" }).click();
  const acoes = ficha.getByRole("group", { name: "Ações do processo Solar" });
  await acoes.getByRole("button", { name: "Validação do kit" }).click();
  const kit = page.getByRole("dialog", { name: "Validação do kit" });
  await expect(kit.getByText("Fornecedor A")).toHaveCount(0);
  await expect(kit.getByText("Kit de 42,9 kWp", { exact: true })).toBeVisible();
  await expect(kit.getByRole("button", { name: "Confirmar kit" })).toBeDisabled();
  await kit.getByRole("button", { name: "Reanalisar" }).click();
  const reanalise = page.getByRole("dialog", { name: "Reanálise do kit" });
  await reanalise.getByLabel("Motivo").click();
  await page.getByRole("option", { name: "Divergência técnica", exact: true }).click();
  await expect(reanalise.getByRole("button", { name: "Solicitar reanálise" })).toBeDisabled();
  await reanalise.getByRole("button", { name: "Cancelar" }).click();
  await acoes.getByRole("button", { name: "Aceites da proposta" }).click();
  const aceites = page.getByRole("dialog", { name: "Aceites da proposta" });
  await expect(aceites.getByLabel("Versão", { exact: true })).toHaveValue("01");
  await expect(aceites.getByText("Aceite interno", { exact: true })).toBeVisible();
  await expect(aceites.getByText("Pendente", { exact: true })).toHaveCount(0);
  await expect(aceites.getByRole("button", { name: "Registrar aceite" })).toBeDisabled();
  await aceites.getByRole("button", { name: "Cancelar" }).click();
  await acoes.getByRole("button", { name: "Encaminhar para Compras" }).click();
  const compras = page.getByRole("dialog", { name: "Encaminhar para Compras" });
  await expect(compras.getByText("Kit de 42,9 kWp", { exact: true })).toBeVisible();
  await expect(compras.getByText("Dois aceites da versão vigente")).toHaveCount(0);
  await expect(compras.getByRole("button", { name: "Registrar envio" })).toBeDisabled();
  await compras.getByRole("button", { name: "Cancelar" }).click();

  // Retornar etapa: a trilha da ficha passa pelo pop-up e o servidor recebe a etapa anterior.
  await trilha(ficha).getByRole("button", { name: "Documentos" }).click();
  const retorno = page.getByRole("dialog", { name: "Retornar etapa" });
  await expect(retorno.getByLabel("Retornar para")).toContainText("Documentos");
  await retorno.getByLabel("Motivo").fill("Conferir documentos");
  await retorno.getByRole("button", { name: "Confirmar retorno" }).click();
  await expect(retorno).toHaveCount(0);
  await expect.poll(async () => ((await (await request.get(`/api/leads/${negocio.id}`)).json()) as DealDetail).stageId).toBe(documentos!.id);

  // Ganho criando o cliente a partir do lead.
  ficha = await abrirFicha();
  await ficha.getByRole("button", { name: "Ganho", exact: true }).first().click();
  const ganho = page.getByRole("dialog", { name: "Marcar como ganho" });
  await expect(ganho.getByText("R$ 186.400,00")).toBeVisible();
  await expect(ganho.getByText("Compra encaminhada", { exact: true })).toHaveCount(0);
  await expect(ganho.getByText("42,9 kWp")).toBeVisible();
  await ganho.getByRole("button", { name: "Continuar" }).click();
  const converter = page.getByRole("dialog", { name: "Converter em cliente" });
  await expect(converter.getByLabel("Razão social")).toHaveValue(nome);
  await expect(converter.getByText("Documentos e proposta", { exact: true })).toBeVisible();
  await converter.getByRole("button", { name: "Confirmar ganho" }).click();
  const ganhou = page.getByRole("dialog", { name: "Negócio ganho" });
  await expect(ganhou.getByText("R$ 186.400,00")).toBeVisible();
  await expect(ganhou.getByRole("link", { name: "Abrir cliente" })).toHaveAttribute("href", /\/clientes\?cliente=/);
  await ganhou.getByRole("button", { name: "Fechar", exact: true }).last().click();
  await expect.poll(async () => ((await (await request.get(`/api/leads/${negocio.id}`)).json()) as DealDetail).status).toBe("won");

  // Cancelamento após aceite, no negócio ganho.
  ficha = await abrirFicha();
  await ficha.getByRole("button", { name: "Cancelamento após aceite" }).click();
  const cancelamento = page.getByRole("dialog", { name: "Cancelamento após aceite" });
  await expect(cancelamento.getByText("Obrigatório", { exact: true })).toBeVisible();
  await expect(cancelamento.getByRole("button", { name: "Registrar ocorrência" })).toBeDisabled();
});
