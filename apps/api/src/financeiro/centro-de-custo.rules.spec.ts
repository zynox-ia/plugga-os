import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  compararProjetos,
  custoDaCompra,
  decimalCurto,
  idsPorNome,
  origemDaSaida,
  resumoDasSomas,
  saldoDoMaterial,
  semAcento,
  situacaoDaEntrada,
  situacaoDaSaida,
  situacaoDoProjeto,
  SOMAS_ZERADAS,
  somasDasLinhas,
  termoDaBusca,
  tiposQueCasam,
  totaisDosProjetos,
  valorDaCompra,
  valorDaEntrada,
  valorDoMaterial,
} from "./centro-de-custo.rules";

const d = (v: string) => new Prisma.Decimal(v);
const dia = new Date("2031-03-10T04:00:00Z");

describe("situação do projeto (D1)", () => {
  it("sem marcos ou nenhum feito é não iniciado; todos feitos é concluído; o resto, em andamento", () => {
    expect(situacaoDoProjeto({ total: 0, feitos: 0 })).toBe("nao_iniciado");
    expect(situacaoDoProjeto({ total: 6, feitos: 0 })).toBe("nao_iniciado");
    expect(situacaoDoProjeto({ total: 6, feitos: 1 })).toBe("em_andamento");
    expect(situacaoDoProjeto({ total: 6, feitos: 5 })).toBe("em_andamento");
    expect(situacaoDoProjeto({ total: 6, feitos: 6 })).toBe("concluido");
  });
});

describe("situação das linhas", () => {
  it("cancelado vence tudo; a entrada recebida tem o dia do recebimento; a saída paga, o do pagamento", () => {
    expect(situacaoDaEntrada({ canceladoEm: dia, recebidoEm: dia })).toBe("cancelada");
    expect(situacaoDaEntrada({ canceladoEm: null, recebidoEm: dia })).toBe("recebida");
    expect(situacaoDaEntrada({ canceladoEm: null, recebidoEm: null })).toBe("a_receber");
    expect(situacaoDaSaida({ canceladoEm: dia, pagoEm: dia })).toBe("cancelada");
    expect(situacaoDaSaida({ canceladoEm: null, pagoEm: dia })).toBe("paga");
    expect(situacaoDaSaida({ canceladoEm: null, pagoEm: null })).toBe("a_pagar");
  });

  it("a entrada recebida vale o recebido (ou o valor, sem recebido); a em aberto, o saldo; a cancelada, o valor", () => {
    const entrada = (extra: Partial<Parameters<typeof valorDaEntrada>[0]>) =>
      valorDaEntrada({ valor: d("500.00"), valorRecebido: null, recebidoEm: null, canceladoEm: null, saldoEmAberto: d("0.00"), ...extra }).toFixed(2);
    expect(entrada({ valorRecebido: d("320.50"), recebidoEm: dia })).toBe("320.50");
    expect(entrada({ recebidoEm: dia })).toBe("500.00");
    expect(entrada({ saldoEmAberto: d("500.00") })).toBe("500.00");
    expect(entrada({ valorRecebido: d("320.50"), saldoEmAberto: d("179.50") })).toBe("179.50");
    expect(entrada({ canceladoEm: dia })).toBe("500.00");
  });

  it("a origem da saída é o pedido (PC-0007) ou avulsa", () => {
    expect(origemDaSaida(7)).toEqual({ tipo: "pedido_de_compra", codigo: "PC-0007" });
    expect(origemDaSaida(null)).toEqual({ tipo: "avulsa" });
  });
});

describe("material (D5)", () => {
  it("quantidade × custo médio do dia, ao centavo (meio para cima) e 0 sem custo", () => {
    expect(valorDoMaterial(d("10"), d("12.5")).toFixed(2)).toBe("125.00");
    expect(valorDoMaterial(d("3"), d("0.3350")).toFixed(2)).toBe("1.01");
    expect(valorDoMaterial(d("1.5"), d("0.1000")).toFixed(2)).toBe("0.15");
    expect(valorDoMaterial(d("7"), null).toFixed(2)).toBe("0.00");
  });

  it("tira os zeros à direita da quantidade e do custo", () => {
    expect([decimalCurto(d("12.500")), decimalCurto(d("3.000")), decimalCurto(d("0.3350")), decimalCurto(d("0")), decimalCurto(d("100"))]).toEqual(["12.5", "3", "0.335", "0", "100"]);
  });
});

describe("compras (D6)", () => {
  it("o valor é o faturado, senão o cotado, senão o orçado; nenhum, nulo", () => {
    expect(valorDaCompra({ faturado: d("90.00"), cotado: d("100.00"), orcado: d("120.00") })).toBe("90.00");
    expect(valorDaCompra({ faturado: null, cotado: d("100.00"), orcado: d("120.00") })).toBe("100.00");
    expect(valorDaCompra({ faturado: null, cotado: null, orcado: d("120") })).toBe("120.00");
    expect(valorDaCompra({ faturado: null, cotado: null, orcado: null })).toBeNull();
  });

  it("o custo do pedido aparece na conta, no estoque ou ainda em lugar nenhum; a conta cancelada não conta", () => {
    expect(custoDaCompra({ atendidoPeloEstoque: false, conta: { codigo: "CP-0012", cancelada: false } })).toEqual({ tipo: "conta", codigo: "CP-0012" });
    expect(custoDaCompra({ atendidoPeloEstoque: true, conta: null })).toEqual({ tipo: "estoque" });
    expect(custoDaCompra({ atendidoPeloEstoque: false, conta: null })).toEqual({ tipo: "ainda_sem_conta" });
    expect(custoDaCompra({ atendidoPeloEstoque: false, conta: { codigo: "CP-0012", cancelada: true } })).toEqual({ tipo: "ainda_sem_conta" });
  });
});

describe("resumo do projeto", () => {
  const somas = { recebido: d("1000.00"), aReceber: d("500.00"), pago: d("300.00"), aPagar: d("200.00"), material: d("100.00") };

  it("gasto é pago + material; resultado, recebido − gasto; previsto conta o que falta; comprometido soma o a pagar", () => {
    expect(resumoDasSomas(somas, d("1000.00"))).toEqual({
      recebido: "1000.00",
      aReceber: "500.00",
      pago: "300.00",
      aPagar: "200.00",
      material: "100.00",
      gasto: "400.00",
      resultado: "600.00",
      resultadoPrevisto: "900.00",
      comprometido: "600.00",
      orcamentoConsumido: { percentual: 60, estourou: false },
    });
  });

  it("o resultado pode ser negativo, e o orçamento estoura acima de 100%", () => {
    const r = resumoDasSomas({ ...SOMAS_ZERADAS, pago: d("700.00"), aPagar: d("400.00") }, d("1000.00"));
    expect(r.resultado).toBe("-700.00");
    expect(r.resultadoPrevisto).toBe("-1100.00");
    expect(r.orcamentoConsumido).toEqual({ percentual: 110, estourou: true });
  });

  it("o percentual arredonda para o inteiro mais próximo; exatamente o orçamento não estoura; sem orçamento, nulo", () => {
    expect(resumoDasSomas({ ...SOMAS_ZERADAS, pago: d("1000.00") }, d("1000.00")).orcamentoConsumido).toEqual({ percentual: 100, estourou: false });
    expect(resumoDasSomas({ ...SOMAS_ZERADAS, pago: d("100.00") }, d("300.00")).orcamentoConsumido).toEqual({ percentual: 33, estourou: false });
    expect(resumoDasSomas({ ...SOMAS_ZERADAS, pago: d("200.00") }, d("300.00")).orcamentoConsumido).toEqual({ percentual: 67, estourou: false });
    expect(resumoDasSomas(somas, null).orcamentoConsumido).toBeNull();
    expect(resumoDasSomas(somas, d("0")).orcamentoConsumido).toBeNull();
  });

  it("as somas das linhas deixam o cancelado de fora; a compra não entra", () => {
    const resultado = somasDasLinhas({
      entradas: [
        { situacao: "recebida", valor: "320.50" },
        { situacao: "a_receber", valor: "100.00" },
        { situacao: "cancelada", valor: "9999.00" },
      ],
      saidas: [
        { situacao: "paga", valor: "50.25" },
        { situacao: "paga", valor: "0.75" },
        { situacao: "a_pagar", valor: "10.00" },
        { situacao: "cancelada", valor: "777.00" },
      ],
      material: [{ valor: "125.00" }, { valor: "1.01" }],
    });
    expect(Object.fromEntries(Object.entries(resultado).map(([k, v]) => [k, v.toFixed(2)]))).toEqual({
      recebido: "320.50",
      aReceber: "100.00",
      pago: "51.00",
      aPagar: "10.00",
      material: "126.01",
    });
  });
});

describe("totais da lista", () => {
  it("são a soma dos resumos e contam os projetos acima do orçamento", () => {
    const a = resumoDasSomas({ recebido: d("100.00"), aReceber: d("10.00"), pago: d("40.00"), aPagar: d("5.00"), material: d("10.00") }, d("40.00"));
    const b = resumoDasSomas({ recebido: d("0"), aReceber: d("0"), pago: d("80.50"), aPagar: d("0"), material: d("0") }, d("1000.00"));
    expect(totaisDosProjetos([a, b])).toEqual({ recebido: "100.00", aReceber: "10.00", gasto: "130.50", aPagar: "5.00", resultado: "-30.50", acimaDoOrcamento: 1 });
    expect(totaisDosProjetos([])).toEqual({ recebido: "0.00", aReceber: "0.00", gasto: "0.00", aPagar: "0.00", resultado: "0.00", acimaDoOrcamento: 0 });
  });
});

describe("busca", () => {
  it("ignora acento, caixa e espaço nas pontas; vazia vira nula", () => {
    expect(semAcento("Gestão de ENERGIA")).toBe("gestao de energia");
    expect(termoDaBusca("  Operação ")).toBe("operacao");
    expect(termoDaBusca("   ")).toBeNull();
    expect(termoDaBusca(undefined)).toBeNull();
  });

  it("casa os tipos pelo nome da tela e os clientes pelo nome", () => {
    expect(tiposQueCasam("energia").sort()).toEqual(["gestao_de_energia", "obra_solar"]);
    expect(tiposQueCasam("manutencao")).toEqual(["manutencao"]);
    expect(tiposQueCasam("zzz")).toEqual([]);
    expect(tiposQueCasam("operacao e manut")).toEqual(["manutencao"]);
    expect(idsPorNome([{ id: "a", nome: "Mercado São José" }, { id: "b", nome: "Padaria" }], "jose")).toEqual(["a"]);
  });

  it("ordena os projetos pelo nome em português e pelo id", () => {
    const lista = [{ nome: "Zé", id: "2" }, { nome: "Ângela", id: "3" }, { nome: "Ana", id: "1" }, { nome: "Ana", id: "0" }];
    expect([...lista].sort(compararProjetos).map((p) => p.id)).toEqual(["0", "1", "3", "2"]);
  });
});

describe("saldo do material (a aba Material)", () => {
  it("o disponível é o em estoque menos o reservado, com 3 casas, e a categoria vem por extenso", () => {
    expect(saldoDoMaterial({ categoria: "material_eletrico", emEstoque: d("12"), reservado: d("2.5"), estoqueMinimo: d("5") })).toEqual({
      categoria: "Material elétrico", disponivel: "9.500", minimo: "5.000", situacaoDoEstoque: "normal",
    });
  });

  it("abaixo do mínimo quando o disponível é menor que ele; no mínimo exato ainda é normal", () => {
    expect(saldoDoMaterial({ categoria: "ferramenta", emEstoque: d("4"), reservado: d("0"), estoqueMinimo: d("5") }).situacaoDoEstoque).toBe("abaixo_do_minimo");
    expect(saldoDoMaterial({ categoria: "ferramenta", emEstoque: d("5"), reservado: d("0"), estoqueMinimo: d("5") }).situacaoDoEstoque).toBe("normal");
    expect(saldoDoMaterial({ categoria: "ferramenta", emEstoque: d("8"), reservado: d("4"), estoqueMinimo: d("5") }).situacaoDoEstoque).toBe("abaixo_do_minimo");
  });

  it("zerado sem nada disponível (também o reservado que cobre tudo e o saldo negativo)", () => {
    expect(saldoDoMaterial({ categoria: null, emEstoque: d("0"), reservado: d("0"), estoqueMinimo: d("5") })).toEqual({ categoria: null, disponivel: "0.000", minimo: "5.000", situacaoDoEstoque: "zerado" });
    expect(saldoDoMaterial({ categoria: null, emEstoque: d("3"), reservado: d("3"), estoqueMinimo: d("0") }).situacaoDoEstoque).toBe("zerado");
    expect(saldoDoMaterial({ categoria: null, emEstoque: d("1"), reservado: d("3"), estoqueMinimo: d("0") })).toMatchObject({ disponivel: "-2.000", situacaoDoEstoque: "zerado" });
  });

  it("sem mínimo definido (zero), o mínimo é nulo e o saldo positivo é normal; categoria desconhecida vira nula", () => {
    expect(saldoDoMaterial({ categoria: "outros", emEstoque: d("1"), reservado: d("0"), estoqueMinimo: d("0") })).toMatchObject({ minimo: null, situacaoDoEstoque: "normal" });
    expect(saldoDoMaterial({ categoria: "nao_existe", emEstoque: d("1"), reservado: d("0"), estoqueMinimo: d("0") }).categoria).toBeNull();
  });
});
