import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { calcularDesempenho, camposInformados, resultadoDaCotacao, filtroDaBusca, filtroDaSituacao, paraFornecedor, paraItemDaLista, resumoDasCotacoes, somarCompradoNoAno, type CotacaoDoResumo, type CotacaoParaDesempenho, type LinhaDoFornecedor } from "./fornecedores.rules";

const linha = (dados: Partial<LinhaDoFornecedor> = {}): LinhaDoFornecedor => ({
  id: "00000000-0000-4000-8000-000000000301",
  nome: "Solar Sintético Ltda",
  nomeFantasia: "Solar",
  documento: "99999001000159",
  categoria: "kit_solar",
  contatoNome: null,
  telefone: null,
  email: null,
  cep: "69000000",
  logradouro: "Rua Sintética",
  numero: "100",
  complemento: null,
  bairro: "Centro",
  cidade: "Manaus",
  uf: "AM",
  formasDePagamento: ["pix"],
  chavePix: null,
  dadosBancarios: null,
  observacoes: null,
  ativo: true,
  criadoPorId: "00000000-0000-4000-8000-000000000001",
  atualizadoPorId: null,
  createdAt: new Date("2026-11-23T10:00:00Z"),
  updatedAt: new Date("2026-11-23T11:00:00Z"),
  criadoPor: { id: "00000000-0000-4000-8000-000000000001", name: "Ana" },
  atualizadoPor: null,
  _count: { cotacoes: 2 },
  ...dados,
});

describe("filtroDaBusca", () => {
  it("sem busca não filtra", () => {
    expect(filtroDaBusca(undefined)).toEqual({});
  });

  it("procura no nome e no nome fantasia sem diferenciar maiúsculas", () => {
    expect(filtroDaBusca("solar")).toEqual({
      OR: [
        { nome: { contains: "solar", mode: "insensitive" } },
        { nomeFantasia: { contains: "solar", mode: "insensitive" } },
      ],
    });
  });

  it("compara o documento pelos dígitos, com ou sem pontuação", () => {
    expect(filtroDaBusca("99.999.001/0001")).toMatchObject({ OR: expect.arrayContaining([{ documento: { contains: "999990010001" } }]) });
  });

  it("não usa o documento quando há poucos dígitos", () => {
    expect(filtroDaBusca("Loja 12").OR).toHaveLength(2);
  });
});

describe("filtroDaSituacao", () => {
  it("todos não filtra; ativos e inativos filtram", () => {
    expect(filtroDaSituacao("todos")).toEqual({});
    expect(filtroDaSituacao("ativos")).toEqual({ ativo: true });
    expect(filtroDaSituacao("inativos")).toEqual({ ativo: false });
  });
});

describe("camposInformados", () => {
  it("lista os nomes dos campos enviados, inclusive os apagados com null, e nunca os valores", () => {
    expect(camposInformados({ nome: "X", chavePix: null, email: undefined })).toEqual(["chavePix", "nome"]);
  });
});

describe("conversão para o contrato", () => {
  it("leva autoria, contagem de cotações e datas ISO", () => {
    const convertido = paraFornecedor(linha());
    expect(convertido).toMatchObject({ cotacoes: 2, criadoPor: { id: "00000000-0000-4000-8000-000000000001", nome: "Ana" }, atualizadoPor: null, updatedAt: "2026-11-23T11:00:00.000Z" });
    expect(convertido).not.toHaveProperty("empresa");
  });

  it("a ficha leva os dados de pagamento mascarados, nunca o completo", () => {
    const ficha = paraFornecedor(linha({ chavePix: "pix-ficticio-7788", dadosBancarios: "Banco 999 Ag 0001 CC 12345-6" }));
    expect(ficha).toMatchObject({ chavePixMascarada: "•••• 7788", dadosBancariosMascarados: "•••• 45-6" });
    expect(ficha).not.toHaveProperty("chavePix");
    expect(ficha).not.toHaveProperty("dadosBancarios");
    expect(JSON.stringify(ficha)).not.toMatch(/pix-ficticio|CC 12345/);
    expect(paraFornecedor(linha({ chavePix: "abc" })).chavePixMascarada).toBe("••••");
  });

  it("a linha da lista traz e-mail, formas de pagamento e cotações, sem dados bancários", () => {
    const item = paraItemDaLista(linha({ dadosBancarios: "Banco X" }), resumoDasCotacoes([], 2026));
    expect(item).toMatchObject({ formasDePagamento: ["pix"], cotacoes: 2, email: null, compradoNoAno: null, prazoMedioDeEntregaDias: null, vitorias: 0, cotacoesRecentes: [] });
    expect(item).not.toHaveProperty("dadosBancarios");
    expect(item).not.toHaveProperty("chavePix");
  });
});

describe("resultadoDaCotacao", () => {
  const base = { escolhida: false, pedidoAprovado: false, pedidoCancelado: false, pedidoConcluido: false };
  it("venceu, escolhida aguardando e não venceu", () => {
    expect(resultadoDaCotacao({ ...base, escolhida: true, pedidoAprovado: true })).toBe("venceu");
    expect(resultadoDaCotacao({ ...base, escolhida: true, pedidoAprovado: true, pedidoCancelado: true })).toBe("venceu");
    expect(resultadoDaCotacao({ ...base, escolhida: true })).toBe("escolhida");
    expect(resultadoDaCotacao({ ...base, escolhida: true, pedidoCancelado: true })).toBe("nao_venceu");
    expect(resultadoDaCotacao({ ...base })).toBe("nao_venceu");
  });
});

describe("calcularDesempenho", () => {
  const cotacao = (dados: Partial<CotacaoParaDesempenho> = {}): CotacaoParaDesempenho => ({
    valor: new Prisma.Decimal(100), valorFrete: null, prazoEntregaDias: null, createdAt: new Date("2026-11-01T12:00:00Z"),
    escolhida: false, pedidoAprovado: false, pedidoConcluido: false, concluidoEm: null, emAnalise: false, ...dados,
  });
  const meses = (dados: Record<number, string> = {}) => Array.from({ length: 12 }, (_, i) => dados[i + 1] ?? null);

  it("sem cotação: zeros e nulos", () => {
    expect(calcularDesempenho([], 2026)).toEqual({ cotacoes: 0, vitorias: 0, percentualDeVitorias: null, valorComprado: "0.00", prazoMedioDeEntregaDias: null, ultimaCotacaoEm: null, compradoNoAno: null, compradoPorMes: meses() });
  });

  it("vitória é a escolhida de pedido aprovado; valor comprado só dos concluídos, com frete", () => {
    const resultado = calcularDesempenho([
      cotacao({ escolhida: true, pedidoAprovado: true, pedidoConcluido: true, valorFrete: new Prisma.Decimal("10.5"), prazoEntregaDias: 5 }),
      cotacao({ escolhida: true, pedidoAprovado: true, pedidoConcluido: false, prazoEntregaDias: 2 }),
      // Escolhida, mas o pedido ainda não foi aprovado (ou foi revisado ou cancelado antes): não é vitória.
      cotacao({ escolhida: true, pedidoAprovado: false }),
      cotacao({ createdAt: new Date("2026-11-20T12:00:00Z") }),
    ], 2026);
    expect(resultado).toMatchObject({
      cotacoes: 4,
      vitorias: 2,
      percentualDeVitorias: 50,
      valorComprado: "110.50",
      prazoMedioDeEntregaDias: 3.5,
      ultimaCotacaoEm: "2026-11-20T12:00:00.000Z",
    });
  });

  it("percentual com 1 casa", () => {
    expect(calcularDesempenho([cotacao({ escolhida: true, pedidoAprovado: true }), cotacao(), cotacao()], 2026).percentualDeVitorias).toBe(33.3);
  });

  const vencida = (concluidoEm: string, valor: string, frete: string | null = null) =>
    cotacao({ escolhida: true, pedidoAprovado: true, pedidoConcluido: true, concluidoEm: new Date(concluidoEm), valor: new Prisma.Decimal(valor), valorFrete: frete === null ? null : new Prisma.Decimal(frete) });

  it("comprado no ano e por mês usam o dia de Manaus em que o pedido foi concluído", () => {
    const resultado = calcularDesempenho([
      vencida("2026-03-10T12:00:00Z", "100", "20"),
      vencida("2026-03-11T12:00:00Z", "5"),
      // 1º de janeiro às 2h UTC ainda é 31 de dezembro de 2025 em Manaus.
      vencida("2026-01-01T02:00:00Z", "999"),
      vencida("2027-01-01T03:00:00Z", "50"),
    ], 2026);
    expect(resultado.compradoNoAno).toBe("175.00");
    expect(resultado.compradoPorMes).toEqual(meses({ 3: "125.00", 12: "50.00" }));
    expect(resultado.valorComprado).toBe("1174.00");
  });

  it("o resumo da lista traz as 10 mais recentes, da mais nova para a mais antiga", () => {
    const em = (dia: number, dados: Partial<CotacaoParaDesempenho> = {}) => cotacao({ createdAt: new Date(Date.UTC(2026, 10, dia, 12)), ...dados });
    const resumo = resumoDasCotacoes([
      ...Array.from({ length: 10 }, (_, i) => em(i + 1)),
      em(12, { emAnalise: true, prazoEntregaDias: 4 }),
      em(11, { escolhida: true, pedidoAprovado: true, prazoEntregaDias: 7 }),
    ], 2026);
    expect(resumo.cotacoesRecentes).toHaveLength(10);
    expect(resumo.cotacoesRecentes.slice(0, 3)).toEqual(["em_analise", "venceu", "nao_venceu"]);
    expect(resumo).toMatchObject({ vitorias: 1, prazoMedioDeEntregaDias: 5.5, compradoNoAno: null });
  });
});

describe("somarCompradoNoAno", () => {
  const venda = (fornecedorId: string, categoria: CotacaoDoResumo["categoria"], valor: string, dados: Partial<CotacaoDoResumo> = {}): CotacaoDoResumo => ({
    fornecedorId, categoria, nomeDoFornecedor: fornecedorId, valor: new Prisma.Decimal(valor), valorFrete: null, prazoEntregaDias: null,
    createdAt: new Date("2026-03-01T12:00:00Z"), escolhida: true, pedidoAprovado: true, pedidoConcluido: true, concluidoEm: new Date("2026-03-02T12:00:00Z"), emAnalise: false, ...dados,
  });

  it("sem compra no ano fica vazio, nunca zero", () => {
    expect(somarCompradoNoAno([], 2026)).toEqual({ total: null, porCategoria: [], maiorFornecedorId: null });
    expect(somarCompradoNoAno([venda("A", "servico", "10", { concluidoEm: new Date("2025-03-02T12:00:00Z") })], 2026).total).toBeNull();
  });

  it("soma valor e frete por categoria, da maior para a menor, e desempata quem mais vendeu pelo nome", () => {
    expect(somarCompradoNoAno([
      venda("B", "kit_solar", "200", { valorFrete: new Prisma.Decimal("50.10") }),
      venda("A", "servico", "150"),
      venda("A", "servico", "100.10"),
      venda("C", "servico", "5"),
      // Ainda 31/12/2025 em Manaus.
      venda("C", "servico", "999", { concluidoEm: new Date("2026-01-01T03:59:00Z") }),
    ], 2026)).toEqual({
      total: "505.20",
      porCategoria: [{ categoria: "servico", valor: "255.10" }, { categoria: "kit_solar", valor: "250.10" }],
      maiorFornecedorId: "A",
    });
  });
});

