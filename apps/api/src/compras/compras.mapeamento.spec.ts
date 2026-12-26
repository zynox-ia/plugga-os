import { Prisma } from "@prisma/client";
import type { PedidoDeCompraResumo } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { montarQuadro, paraCartao, paraResumo, type LinhaDoCartao, type LinhaDoResumo } from "./compras.mapeamento";
import { situacaoFinanceira } from "./pagamento-da-compra";
import { papelEmCompras } from "./compras.rules";

const AGORA = new Date("2026-11-25T14:00:00Z");

const linha = (dados: Partial<LinhaDoResumo> = {}): LinhaDoResumo => ({
  id: "00000000-0000-4000-8000-000000000501",
  companyId: "waze",
  baixaConfirmadaEm: null,
  numero: 131,
  titulo: "Cabos",
  descricao: null,
  destino: "cliente",
  reposicaoEstoque: false,
  obraId: null,
  clientId: "00000000-0000-4000-8000-000000000601",
  solicitanteId: "00000000-0000-4000-8000-000000000001",
  responsavelId: null,
  criadoPorId: null,
  prazoEntregaDesejado: new Date("2026-12-11T03:59:59.999Z"),
  etapa: "cotacoes",
  origemAtendimento: "aquisicao",
  necessidadeValidadaEm: null,
  estoqueDecididoEm: null,
  estoqueDecididoPorId: null,
  cotacaoSelecionadaId: null,
  selecionouCotacaoId: null,
  cotacaoSelecionadaEm: null,
  aprovouId: null,
  aprovadoEm: null,
  formaPagamento: null,
  pagamentoObservacao: null,
  pagamentoRegistradoEm: null,
  pagamentoRegistradoPorId: null,
  recebimentoConfirmadoPorId: null,
  valorOrcado: new Prisma.Decimal("1000"),
  valorCotado: new Prisma.Decimal("1200.5"),
  valorFaturado: null,
  concluidoEm: null,
  recebidoEm: null,
  canceladoEm: null,
  canceladoPorId: null,
  motivoCancelamento: null,
  ordemDeServicoId: null,
  createdAt: new Date("2026-11-20T12:00:00Z"),
  updatedAt: new Date("2026-11-20T12:00:00Z"),
  solicitante: { id: "00000000-0000-4000-8000-000000000001", name: "Ana" },
  responsavel: null,
  obra: null,
  // Vence hoje (25/11, fim do dia em Manaus).
  etapas: [{ entrouEm: new Date("2026-11-18T12:00:00Z"), prazoEm: new Date("2026-11-26T03:59:59.999Z") }],
  _count: { cotacoes: 2, recebimentos: 0 },
  ...dados,
});

const CLIENTES = new Map([["00000000-0000-4000-8000-000000000601", "Hotel Rio Negro"]]);

describe("pagamento na ficha e no cartão", () => {
  const conta = { id: "cp", codigo: "CP-0001", etapa: "aprovada" as const, cancelado: false };
  it("sem banco não oferece baixa, mas permite reconhecer uma conta paga ou conciliada", () => {
    const pedido = linha({ etapa: "pagamento" });
    expect(situacaoFinanceira(pedido, conta, ["registrar_pagamento"], false).acoesPermitidas).toEqual([]);
    for (const etapa of ["paga", "conciliada"] as const) {
      expect(situacaoFinanceira(pedido, { ...conta, etapa }, ["registrar_pagamento"], false).acoesPermitidas).toEqual(["seguir_para_retirada"]);
      expect(situacaoFinanceira(pedido, { ...conta, etapa }, [], false).acoesPermitidas).toEqual([]);
    }
  });

  it("marca a pendência no legado sem impedir a entrega, e impede nova retirada depois da reabertura", () => {
    const legado = linha({ etapa: "retirada" });
    for (const vinculada of [conta, null]) {
      expect(situacaoFinanceira(legado, vinculada, ["confirmar_recebimento"], false)).toEqual({ pagamentoPendente: true, acoesPermitidas: ["confirmar_recebimento"] });
      expect(situacaoFinanceira({ ...legado, baixaConfirmadaEm: AGORA }, vinculada, ["confirmar_recebimento"], false)).toEqual({ pagamentoPendente: true, acoesPermitidas: [] });
    }
    expect(situacaoFinanceira(linha({ etapa: "concluido" }), conta, [], false).pagamentoPendente).toBe(true);
    expect(situacaoFinanceira(linha({ etapa: "retirada", origemAtendimento: "estoque" }), null, [], false).pagamentoPendente).toBe(false);
  });
});

describe("paraResumo", () => {
  it("usa o valor mais avançado (faturado, cotado, orçado), o nome do cliente e o prazo da passagem aberta", () => {
    const interno = linha({ destino: "interno", clientId: null });
    expect(paraResumo(interno, CLIENTES, AGORA).destino.tipo).toBe("interno");
    expect(paraResumo({ ...interno, reposicaoEstoque: true }, CLIENTES, AGORA).destino.tipo).toBe("estoque");
    const resumo = paraResumo(linha(), CLIENTES, AGORA);
    expect(resumo).toMatchObject({
      empresa: "waze",
      numero: 131,
      valor: "1200.50",
      destino: { tipo: "cliente", cliente: { nome: "Hotel Rio Negro" } },
      prazoEntregaDesejado: "2026-12-10",
      situacaoDoPrazo: "vence_hoje",
      cotacoes: 2,
    });
  });

  it("pedido cancelado não tem prazo de etapa", () => {
    const resumo = paraResumo(linha({ canceladoEm: AGORA, motivoCancelamento: "x" }), CLIENTES, AGORA);
    expect(resumo).toMatchObject({ situacao: "cancelado", situacaoDoPrazo: null, prazoDaEtapaEm: null });
  });
});

describe("montarQuadro", () => {
  const resumo = (dados: Partial<PedidoDeCompraResumo>) => ({ ...paraResumo(linha(), CLIENTES, AGORA), ...dados });

  it("uma coluna por etapa, na ordem do fluxo, com total, vencidos e que vencem hoje; cancelados ficam fora", () => {
    const quadro = montarQuadro([
      resumo({ etapa: "cotacoes", valor: "100.10", situacaoDoPrazo: "vencido" }),
      resumo({ etapa: "cotacoes", valor: null, situacaoDoPrazo: "vence_hoje" }),
      resumo({ etapa: "retirada", valor: "50.00", situacaoDoPrazo: "no_prazo" }),
      resumo({ etapa: "cotacoes", situacao: "cancelado", valor: "999.00" }),
    ]);
    expect(quadro.colunas.map((coluna) => coluna.etapa)).toEqual([
      "pedido_gerado", "analise_estoque", "cotacoes", "aprovacao_compra", "pagamento", "retirada", "concluido",
    ]);
    expect(quadro.colunas[2]).toMatchObject({ quantidade: 2, valorTotal: "100.10", vencidos: 1, vencemHoje: 1 });
    expect(quadro.colunas[5]).toMatchObject({ quantidade: 1, valorTotal: "50.00" });
    expect(quadro.colunas[0]).toMatchObject({ quantidade: 0, valorTotal: "0.00", pedidos: [] });
  });
});

describe("paraCartao", () => {
  const estoque = (dados: Partial<NonNullable<LinhaDoCartao["itens"][number]["itemDeEstoque"]>> = {}) => ({
    id: "00000000-0000-4000-8000-000000000701", categoria: "material_eletrico" as const, unidade: "m",
    emEstoque: new Prisma.Decimal("200"), reservado: new Prisma.Decimal("20"), ativo: true, companyId: "waze", ...dados,
  });
  const cotacao = (id: string, nome: string, total: string) => ({ id, valor: new Prisma.Decimal(total), valorFrete: null, condicoesPagamento: `${nome}: 30 dias`, fornecedor: { nome } });
  const cartao = (dados: Partial<LinhaDoCartao> = {}): LinhaDoCartao => ({
    ...linha(),
    itens: [{ quantidade: new Prisma.Decimal("300"), unidade: "m", itemDeEstoque: estoque() }],
    cotacoes: [cotacao("c2", "NetSol", "28900"), cotacao("c1", "Solarvolt", "27350")],
    cotacaoSelecionadaId: "c1",
    ...dados,
  });
  const operador = papelEmCompras({ plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.compras"] }] });
  const financeiro = papelEmCompras({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro" }] });
  const tudo = { fornecedores: true, estoque: true };
  const nada = { fornecedores: false, estoque: false };

  it("traz os itens, as cotações da mais barata para a mais cara e a escolhida", () => {
    expect(paraCartao(cartao(), CLIENTES, operador, tudo, AGORA).cartao).toMatchObject({
      itens: { total: 1, quantidade: "300", unidade: "m" },
      categoria: "material_eletrico",
      cotacoes: [{ fornecedor: "Solarvolt", total: "27350.00", selecionada: true }, { fornecedor: "NetSol", total: "28900.00", selecionada: false }],
      fornecedor: "Solarvolt",
      condicoesPagamento: "Solarvolt: 30 dias",
      cobertura: null,
    });
  });

  it("na análise, diz quanto o estoque atende pela mesma regra da ficha", () => {
    expect(paraCartao(cartao({ etapa: "analise_estoque" }), CLIENTES, operador, tudo, AGORA).cartao).toMatchObject({
      cobertura: { atendeTudo: false, itensAtendidos: 0, unico: { pedido: "300", disponivel: "180", unidade: "m" } },
      cotacoes: [],
    });
  });

  it("quem é só do Financeiro não recebe a categoria do Estoque nem ações de Compras", () => {
    const dados = paraCartao(cartao(), CLIENTES, financeiro, nada, AGORA).cartao!;
    expect(dados.categoria).toBeNull();
    expect(dados.podeEditar).toBe(false);
    expect(dados.podeRegistrarCotacao).toBe(false);
    expect(dados.acoesPermitidas).toEqual([]);
  });
});
