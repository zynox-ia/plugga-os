import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MaterialDoProjeto } from "@plugga/shared";

import {
  apoioDoDisponivel,
  avisoDaCotacaoRegistrada,
  avisoDaDespesaCancelada,
  avisoDaDevolucao,
  avisoDaEntradaCancelada,
  avisoDoPedidoAberto,
  avisoDoPedidoCancelado,
  avisoDoRecebimentoRegistrado,
  corpoDaCotacao,
  corpoDaDevolucao,
  corpoDoPedido,
  CORPO_DO_CANCELAMENTO,
  pedeOCustoDaDevolucao,
  custoPorUnidade,
  depoisDaDevolucao,
  diasDoPrazoDigitados,
  errosDaApi,
  formularioDaCotacao,
  numeroEmDigitacao,
  opcoesDeCentroDeCusto,
  quantidadeDaDevolucao,
  quantidadeSugerida,
  rotuloDosDiasUteis,
  SEM_RESPONSAVEL,
  subtituloDaCompra,
  subtituloDoMaterial,
  subtituloDoRecebimento,
  textoDoVencimento,
  tituloDoPedidoDeReposicao,
  totalDaCotacao,
} from "../app/lib/centro-de-custo-janelas.ts";

const OBRA = "11111111-1111-4111-8111-111111111111";
const OUTRA_OBRA = "22222222-2222-4222-8222-222222222222";
const OBRA_DA_OUTRA_EMPRESA = "33333333-3333-4333-8333-333333333333";
const ITEM = "44444444-4444-4444-8444-444444444444";
const PESSOA = "55555555-5555-4555-8555-555555555555";
const HOJE = "2026-12-21";

const material = (extra: Partial<MaterialDoProjeto> = {}): Pick<MaterialDoProjeto, "itemId" | "item" | "nome" | "quantidade" | "unidade" | "custoUnitario" | "custoMedioDoItem" | "disponivel" | "minimo"> => ({
  itemId: ITEM,
  item: "E2E-0021",
  nome: "E2E Cabo",
  quantidade: "800",
  unidade: "m",
  custoUnitario: "7.5000",
  custoMedioDoItem: "8.2",
  disponivel: "1250",
  minimo: "20",
  ...extra,
});

describe("Registrar recebimento (06L)", () => {
  it("monta o subtítulo, o vencimento e o aviso", () => {
    assert.equal(subtituloDoRecebimento({ codigo: "CR-0048" }, "E2E Projeto"), "CR-0048 · E2E Projeto");
    assert.equal(textoDoVencimento("2026-12-30"), "Vence em 30/12/2026");
    assert.equal(avisoDoRecebimentoRegistrado({ codigo: "CR-0048" }), "Recebimento de CR-0048 registrado.");
  });
});

describe("Devolver ao estoque (06M)", () => {
  it("diz o custo de cada unidade, com a unidade por extenso quando conhece", () => {
    assert.equal(custoPorUnidade(material()), "R$ 7,50 por metro");
    assert.equal(custoPorUnidade(material({ unidade: "un", custoUnitario: "12.3456" })), "R$ 12,3456 por unidade");
    assert.equal(custoPorUnidade(material({ unidade: "pç", custoUnitario: "2.0000" })), "R$ 2,00 por pç");
    assert.equal(custoPorUnidade(material({ custoUnitario: "0.0000" })), "Sem custo registrado");
  });

  it("confere a quantidade devolvida: vazia, inválida, zero e acima do que saiu", () => {
    const m = material();
    assert.deepEqual(quantidadeDaDevolucao("", m), { quantidade: null, erro: "Informe a quantidade devolvida." });
    assert.match(quantidadeDaDevolucao("abc", m).erro ?? "", /Informe a quantidade, como/);
    assert.match(quantidadeDaDevolucao("0", m).erro ?? "", /Informe a quantidade, como/);
    assert.match(quantidadeDaDevolucao("1,2345", m).erro ?? "", /Informe a quantidade, como/);
    assert.equal(quantidadeDaDevolucao("800,1", m).erro, "Não passa de 800 m, o que o projeto usa.");
    assert.deepEqual(quantidadeDaDevolucao("800", m), { quantidade: "800", erro: null });
    assert.deepEqual(quantidadeDaDevolucao("12,5", m), { quantidade: "12.5", erro: null });
    assert.deepEqual(quantidadeDaDevolucao("50", m), { quantidade: "50", erro: null });
    // Com vírgula é decimal, lido uma vez só: "1,050" não vira 1050.
    assert.deepEqual(quantidadeDaDevolucao("1,050", m), { quantidade: "1.05", erro: null });
    // A quantidade sugerida (com ponto de milhar) volta o mesmo número.
    assert.equal(quantidadeDaDevolucao(quantidadeSugerida({ minimo: "1050", disponivel: "0" }), material({ quantidade: "2000" })).quantidade, "1050");
  });

  it("calcula o que fica no projeto e no estoque ao digitar", () => {
    const m = material();
    assert.deepEqual(depoisDaDevolucao(m, "50"), { noProjeto: "750 m", noEstoque: "1.300 m" });
    assert.deepEqual(depoisDaDevolucao(m, "0,1"), { noProjeto: "799,9 m", noEstoque: "1.250,1 m" });
    assert.deepEqual(depoisDaDevolucao(m, "800"), { noProjeto: "0 m", noEstoque: "2.050 m" });
    // Vazio: como está hoje. Inválido ou acima do usado: travessão.
    assert.deepEqual(depoisDaDevolucao(m, ""), { noProjeto: "800 m", noEstoque: "1.250 m" });
    assert.deepEqual(depoisDaDevolucao(m, "801"), { noProjeto: "—", noEstoque: "—" });
    assert.deepEqual(depoisDaDevolucao(m, "x"), { noProjeto: "—", noEstoque: "—" });
  });

  it("evita o erro de ponto flutuante nas somas de quantidade", () => {
    assert.deepEqual(depoisDaDevolucao(material({ quantidade: "0.3", disponivel: "0.1" }), "0,2"), { noProjeto: "0,1 m", noEstoque: "0,3 m" });
  });

  it("só pede o custo da devolução quando o item nunca teve custo médio", () => {
    assert.equal(pedeOCustoDaDevolucao(material()), false);
    assert.equal(pedeOCustoDaDevolucao(material({ custoMedioDoItem: null })), true);
    assert.equal(pedeOCustoDaDevolucao(material({ custoMedioDoItem: "0" })), true);
  });

  it("monta a entrada de origem devolução ligada ao projeto, sem custo (a API usa o custo médio do item) e sem observação quando vazia", () => {
    const { corpo, porCampo } = corpoDaDevolucao({ material: material(), projetoId: OBRA, quantidade: "50", data: "2026-12-20", observacao: "  " }, HOJE);
    assert.deepEqual(porCampo, {});
    assert.deepEqual(corpo, { tipo: "entrada", itemId: ITEM, data: "2026-12-20", quantidade: "50", origem: { tipo: "devolucao", obraId: OBRA } });
    const com = corpoDaDevolucao({ material: material(), projetoId: OBRA, quantidade: "12,5", data: HOJE, observacao: " Sobra da instalação " }, HOJE);
    assert.equal(com.corpo?.observacao, "Sobra da instalação");
    assert.equal(com.corpo?.quantidade, "12.5");
    // O custo digitado não vai quando o item tem custo médio.
    assert.equal(corpoDaDevolucao({ material: material(), projetoId: OBRA, quantidade: "1", data: HOJE, observacao: "", custo: "99,00" }, HOJE).corpo?.custoUnitario, undefined);
  });

  it("item sem custo médio: a janela pede o custo e o corpo o leva; sem ele, o campo é apontado", () => {
    const semCusto = material({ custoMedioDoItem: null });
    const sem = corpoDaDevolucao({ material: semCusto, projetoId: OBRA, quantidade: "5", data: HOJE, observacao: "" }, HOJE);
    assert.equal(sem.corpo, undefined);
    assert.match(sem.porCampo.custoUnitario ?? "", /nunca teve custo/);
    assert.equal(corpoDaDevolucao({ material: semCusto, projetoId: OBRA, quantidade: "5", data: HOJE, observacao: "", custo: "0,00" }, HOJE).porCampo.custoUnitario !== undefined, true);
    const com = corpoDaDevolucao({ material: semCusto, projetoId: OBRA, quantidade: "5", data: HOJE, observacao: "", custo: "1.234,50" }, HOJE);
    assert.deepEqual(com.porCampo, {});
    assert.deepEqual(com.corpo, { tipo: "entrada", itemId: ITEM, data: HOJE, quantidade: "5", custoUnitario: "1234.50", origem: { tipo: "devolucao", obraId: OBRA } });
  });

  it("aponta cada campo que não vale", () => {
    const m = material();
    const c = { projetoId: OBRA, observacao: "" };
    assert.match(corpoDaDevolucao({ material: m, ...c, quantidade: "", data: HOJE }, HOJE).porCampo.quantidade ?? "", /Informe a quantidade devolvida/);
    assert.equal(corpoDaDevolucao({ material: m, ...c, quantidade: "5", data: "" }, HOJE).porCampo.data, "Informe o dia da devolução (dd/mm/aaaa).");
    assert.equal(corpoDaDevolucao({ material: m, ...c, quantidade: "5", data: "2026-12-22" }, HOJE).porCampo.data, "O dia não pode ser futuro.");
    assert.equal(corpoDaDevolucao({ material: m, projetoId: OBRA, quantidade: "5", data: HOJE, observacao: "x".repeat(1001) }, HOJE).porCampo.observacao, "Use até 1.000 caracteres.");
    // Acima do que o projeto usa (800 m): a conferência é da janela e da API.
    assert.equal(corpoDaDevolucao({ material: m, ...c, quantidade: "800,5", data: HOJE }, HOJE).porCampo.quantidade, "Não passa de 800 m, o que o projeto usa.");
  });

  it("escreve o subtítulo e o aviso", () => {
    assert.equal(subtituloDoMaterial({ item: "E2E-0021", nome: "E2E Cabo" }), "E2E-0021 · E2E Cabo");
    assert.equal(avisoDaDevolucao({ nome: "E2E Cabo" }, "50", "m"), "50 m de E2E Cabo voltaram ao estoque.");
  });
});

describe("Nova cotação (06N)", () => {
  it("soma o valor e o frete em reais; campo vazio ou inválido conta zero", () => {
    assert.equal(totalDaCotacao("2.180,00", "120,00"), "R$ 2.300,00");
    assert.equal(totalDaCotacao("2.180,00", ""), "R$ 2.180,00");
    assert.equal(totalDaCotacao("", ""), "R$ 0,00");
    assert.equal(totalDaCotacao("0,10", "0,20"), "R$ 0,30");
    assert.equal(totalDaCotacao("abc", "1,00"), "R$ 1,00");
  });

  it("deixa só os algarismos no prazo e diz dia ou dias úteis", () => {
    assert.equal(diasDoPrazoDigitados("5 dias úteis"), "5");
    assert.equal(diasDoPrazoDigitados("0012345"), "123");
    assert.equal(diasDoPrazoDigitados("abc"), "");
    assert.equal(rotuloDosDiasUteis("1"), "dia útil");
    assert.equal(rotuloDosDiasUteis("5"), "dias úteis");
  });

  const pdf = new File(["x"], "cotacao.pdf", { type: "application/pdf" });

  it("exige fornecedor, valor e o arquivo; o resto é opcional", () => {
    const vazio = corpoDaCotacao({ fornecedorId: "", valor: "", frete: "", prazo: "", condicoes: "", arquivo: null });
    assert.equal(vazio.corpo, undefined);
    assert.deepEqual(Object.keys(vazio.porCampo).sort(), ["arquivo", "fornecedorId", "valor"]);
    const minimo = corpoDaCotacao({ fornecedorId: PESSOA, valor: "2.180,00", frete: "", prazo: "", condicoes: "  ", arquivo: pdf });
    assert.deepEqual(minimo.corpo, { fornecedorId: PESSOA, valor: "2180.00" });
  });

  it("monta o corpo completo e confere prazo, frete, condição e tipo do arquivo", () => {
    const { corpo } = corpoDaCotacao({ fornecedorId: PESSOA, valor: "2.180,00", frete: "120,00", prazo: "5", condicoes: " 30 dias no boleto ", arquivo: pdf });
    assert.deepEqual(corpo, { fornecedorId: PESSOA, valor: "2180.00", valorFrete: "120.00", prazoEntregaDias: "5", condicoesPagamento: "30 dias no boleto" });
    const ruim = corpoDaCotacao({ fornecedorId: PESSOA, valor: "0", frete: "1,234", prazo: "400", condicoes: "x".repeat(501), arquivo: new File(["x"], "a.txt", { type: "text/plain" }) });
    assert.deepEqual(Object.keys(ruim.porCampo).sort(), ["arquivo", "condicoesPagamento", "prazoEntregaDias", "valor", "valorFrete"]);
    assert.equal(ruim.porCampo.arquivo, "Envie PDF, JPG ou PNG.");
  });

  it("monta o multipart com os campos de texto e o arquivo, sem os que faltam", () => {
    const form = formularioDaCotacao({ fornecedorId: PESSOA, valor: "2180.00", prazoEntregaDias: "5" }, new File(["x"], "cotacao.pdf", { type: "application/pdf" }));
    assert.equal(form.get("fornecedorId"), PESSOA);
    assert.equal(form.get("valor"), "2180.00");
    assert.equal(form.get("prazoEntregaDias"), "5");
    assert.equal(form.has("valorFrete"), false);
    assert.equal((form.get("arquivo") as File).name, "cotacao.pdf");
  });

  it("escreve o subtítulo e o aviso", () => {
    assert.equal(subtituloDaCompra({ codigo: "PC-0058", titulo: "E2E String box" }), "PC-0058 · E2E String box");
    assert.equal(avisoDaCotacaoRegistrada({ codigo: "PC-0058" }), "Cotação do pedido PC-0058 registrada.");
  });
});

describe("Pedir compra (06O)", () => {
  it("diz o mínimo no resumo, ou que não há", () => {
    assert.equal(apoioDoDisponivel({ minimo: "20", unidade: "un" }), "Mínimo de 20 un");
    assert.equal(apoioDoDisponivel({ minimo: null, unidade: "un" }), "Sem estoque mínimo definido");
    assert.equal(apoioDoDisponivel({ minimo: "0", unidade: "un" }), "Sem estoque mínimo definido");
  });

  it("sugere o que falta para o mínimo, e nada quando o estoque está acima dele", () => {
    assert.equal(quantidadeSugerida({ minimo: "20", disponivel: "0" }), "20");
    assert.equal(quantidadeSugerida({ minimo: "20", disponivel: "7.5" }), "12,5");
    assert.equal(quantidadeSugerida({ minimo: "20", disponivel: "-3" }), "20");
    assert.equal(quantidadeSugerida({ minimo: "20", disponivel: "20" }), "");
    assert.equal(quantidadeSugerida({ minimo: null, disponivel: "0" }), "");
  });

  const obras = [
    { id: OBRA, empresa: "waze" as const, nome: "E2E Projeto" },
    { id: OUTRA_OBRA, empresa: "waze" as const, nome: "E2E Casa" },
    { id: OBRA_DA_OUTRA_EMPRESA, empresa: "plugga" as const, nome: "E2E Escritório" },
  ];

  it("oferece o projeto de onde se pede primeiro, com o tipo, e só os da mesma empresa", () => {
    assert.deepEqual(opcoesDeCentroDeCusto(obras, { id: OBRA, nome: "E2E Projeto", tipo: "Energia solar" }), [
      { value: OBRA, label: "E2E Projeto · Energia solar" },
      { value: OUTRA_OBRA, label: "E2E Casa" },
    ]);
    // Sem a lista (ainda lendo, ou o projeto não está entre os ativos), fica só o projeto.
    assert.deepEqual(opcoesDeCentroDeCusto([], { id: OBRA, nome: "E2E Projeto", tipo: "Energia solar" }), [{ value: OBRA, label: "E2E Projeto · Energia solar" }]);
  });

  const campos = { quantidade: "30", entrega: "2027-01-15", obraId: OBRA, responsavelId: PESSOA, observacao: " Mesmo modelo " };

  it("monta o pedido de um item ligado ao estoque, com destino no projeto e a empresa da obra", () => {
    const { corpo, porCampo } = corpoDoPedido({ ...campos, material: material({ unidade: "un" }), obras }, HOJE);
    assert.deepEqual(porCampo, {});
    assert.deepEqual(corpo, {
      empresa: "waze",
      titulo: "Reposição de estoque: E2E-0021 · E2E Cabo",
      descricao: "Mesmo modelo",
      destino: "obra",
      obraId: OBRA,
      itens: [{ descricao: "E2E Cabo", quantidade: "30", unidade: "un", itemDeEstoqueId: ITEM }],
      prazoEntregaDesejado: "2027-01-15",
      responsavelId: PESSOA,
    });
  });

  it("aceita sem observação e sem responsável", () => {
    const { corpo } = corpoDoPedido({ ...campos, quantidade: "12,5", observacao: "", responsavelId: SEM_RESPONSAVEL, material: material(), obras }, HOJE);
    assert.equal(corpo?.descricao, undefined);
    assert.equal(corpo?.responsavelId, null);
    assert.equal(corpo?.itens[0]?.quantidade, "12.5");
    assert.equal(corpoDoPedido({ ...campos, responsavelId: "", material: material(), obras }, HOJE).corpo?.responsavelId, null);
  });

  it("aponta a quantidade, a entrega e o centro de custo que não valem", () => {
    const m = material();
    assert.equal(corpoDoPedido({ ...campos, quantidade: "", material: m, obras }, HOJE).porCampo.quantidade, "Informe a quantidade a pedir.");
    assert.match(corpoDoPedido({ ...campos, quantidade: "0", material: m, obras }, HOJE).porCampo.quantidade ?? "", /Informe a quantidade, como/);
    assert.equal(corpoDoPedido({ ...campos, entrega: "", material: m, obras }, HOJE).porCampo.prazoEntregaDesejado, "Informe a data de entrega desejada.");
    assert.match(corpoDoPedido({ ...campos, entrega: "2026-12-20", material: m, obras }, HOJE).porCampo.prazoEntregaDesejado ?? "", /já passou/);
    assert.equal(corpoDoPedido({ ...campos, obraId: "", material: m, obras }, HOJE).porCampo.obraId, "Escolha o centro de custo.");
    assert.match(corpoDoPedido({ ...campos, obraId: "66666666-6666-4666-8666-666666666666", material: m, obras }, HOJE).porCampo.obraId ?? "", /não está entre os ativos/);
    assert.equal(corpoDoPedido({ ...campos, observacao: "x".repeat(4001), material: m, obras }, HOJE).porCampo.descricao, "Use até 4.000 caracteres.");
  });

  it("dá ao pedido o título de reposição que o Estoque usa e avisa com o número", () => {
    assert.equal(tituloDoPedidoDeReposicao({ item: "EST-0058", nome: "Disjuntor" }), "Reposição de estoque: EST-0058 · Disjuntor");
    assert.equal(avisoDoPedidoAberto(59), "Pedido PC-0059 aberto para o projeto.");
  });
});

describe("Cancelamentos (06P, 06Q e 06R)", () => {
  it("não leva motivo", () => {
    assert.deepEqual(CORPO_DO_CANCELAMENTO, { acao: "cancelar" });
  });

  it("avisa com o código", () => {
    assert.equal(avisoDaEntradaCancelada({ codigo: "CR-0048" }), "Entrada CR-0048 cancelada.");
    assert.equal(avisoDaDespesaCancelada({ codigo: "CP-0100" }), "Despesa CP-0100 cancelada.");
    assert.equal(avisoDoPedidoCancelado({ codigo: "PC-0058" }), "Pedido PC-0058 cancelado.");
  });
});

describe("Erros da API na janela", () => {
  it("fica com os campos da janela, tira o prefixo dos itens e deixa o texto geral quando nenhum é da janela", () => {
    const campos = ["quantidade", "obraId"];
    assert.deepEqual(errosDaApi({ mensagem: "Confira os campos.", porCampo: { "itens.0.quantidade": "Informe a quantidade.", obraId: "Escolha uma obra ativa." } }, campos), {
      porCampo: { quantidade: "Informe a quantidade.", obraId: "Escolha uma obra ativa." },
      geral: null,
    });
    assert.deepEqual(errosDaApi({ mensagem: "Você não tem acesso.", porCampo: {} }, campos), { porCampo: {}, geral: "Você não tem acesso." });
    assert.deepEqual(errosDaApi({ mensagem: "Item de estoque inativo.", porCampo: { itemDeEstoqueId: "Escolha um item ativo." } }, campos), { porCampo: {}, geral: "Item de estoque inativo." });
  });
});

describe("Campo de número com a unidade", () => {
  it("aceita só algarismos nos dias e uma vírgula com até 3 casas nas quantidades", () => {
    assert.equal(numeroEmDigitacao("5 dias", false), "5");
    assert.equal(numeroEmDigitacao("12,5", false), "125");
    assert.equal(numeroEmDigitacao("12,5", true), "12,5");
    assert.equal(numeroEmDigitacao("1,2,3", true), "1,23");
    assert.equal(numeroEmDigitacao("1,23456", true), "1,234");
    assert.equal(numeroEmDigitacao("abc", true), "");
    assert.equal(numeroEmDigitacao(",5", true), ",5");
  });
});

describe("quantidade digitada com ponto", () => {
  it("não perde o ponto: '1.5' é um e meio e '1.500' é mil e quinhentos", () => {
    assert.equal(numeroEmDigitacao("1.5", true), "1.5");
    assert.equal(numeroEmDigitacao("1.234,5 m", true), "1.234,5");
    const m = material({ quantidade: "2000" });
    assert.deepEqual(quantidadeDaDevolucao("1.5", m), { quantidade: "1.5", erro: null });
    assert.deepEqual(quantidadeDaDevolucao("1.500", m), { quantidade: "1500", erro: null });
    assert.deepEqual(quantidadeDaDevolucao("1,500", m), { quantidade: "1.5", erro: null });
    assert.match(quantidadeDaDevolucao("1.2.3", m).erro ?? "", /Informe a quantidade, como/);
  });
});

it("a quantidade sugerida com milhar volta inteira no pedido", () => {
  const sugerida = quantidadeSugerida({ minimo: "1500", disponivel: "0" });
  assert.equal(sugerida, "1.500");
  const obras = [{ id: OBRA, empresa: "plugga" as const }];
  const { corpo } = corpoDoPedido({ quantidade: sugerida, entrega: "2027-01-15", obraId: OBRA, responsavelId: PESSOA, observacao: "", material: material(), obras }, HOJE);
  assert.equal(corpo?.itens[0]?.quantidade, "1500");
});
