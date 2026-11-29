import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  COLUNAS_DA_EXPORTACAO,
  csvDosLancamentos,
  dataBr,
  empresasPorExtenso,
  mesBr,
  montarLancamentosExportados,
  nomeDoArquivoDoRelatorio,
  reais,
  slugDoRelatorio,
  type LancamentoDoBanco,
} from "./relatorios-exportacao.rules";

const linha = (extra: Partial<LancamentoDoBanco> = {}): LancamentoDoBanco => ({
  id: "1", tipo: "saida", numero: 7, empresa: "plugga", descricao: "Cabo solar", favorecido: "Fornecedor Ltda", situacao: "realizada", dia: "2026-11-05",
  grupoCodigo: "2.01", grupoNome: "Materiais", catCodigo: "2.01.05", catNome: "Cabos", projeto: "Usina Norte", conta: "Banco Principal",
  valor: new Prisma.Decimal("1234.5"), total: 1, ...extra,
});

describe("lançamentos da exportação", () => {
  it("as colunas da planilha, com o código do lançamento e o do plano", () => {
    const [l] = montarLancamentosExportados([linha()]);
    expect(l).toEqual({
      codigo: "CP-0007", tipo: "Saída", dia: "2026-11-05", descricao: "Cabo solar", empresa: "Plugga", grupo: "2.01 Materiais",
      categoria: "2.01.05 Cabos", favorecido: "Fornecedor Ltda", projeto: "Usina Norte", conta: "Banco Principal", situacao: "Pago ou recebido", valor: "1234.50",
    });
  });

  it("sem categoria, sem favorecido, projeto e conta: o texto padrão e as células vazias", () => {
    const [l] = montarLancamentosExportados([linha({ tipo: "entrada", empresa: "waze", grupoCodigo: null, grupoNome: null, catCodigo: null, catNome: null, favorecido: null, projeto: null, conta: null, situacao: "vencida" })]);
    expect(l).toMatchObject({ tipo: "Entrada", empresa: "Waze Energia", grupo: "Sem categoria", categoria: "Sem categoria", favorecido: "", projeto: "", conta: "", situacao: "Vencida" });
  });
});

describe("CSV dos lançamentos", () => {
  it("BOM, ponto e vírgula, vírgula decimal, datas dd/mm/aaaa e o valor como número cru", () => {
    const csv = csvDosLancamentos(montarLancamentosExportados([linha()]), "realizado");
    expect(csv.startsWith(String.fromCharCode(0xfeff))).toBe(true);
    const linhas = csv.slice(1).split("\r\n");
    expect(linhas[0]).toBe(COLUNAS_DA_EXPORTACAO.join(";"));
    expect(linhas[1]).toMatch(/^CP-0007;Saída;05\/11\/2026;Cabo solar;Plugga;2\.01 Materiais;2\.01\.05 Cabos;Fornecedor Ltda;Usina Norte;Banco Principal;Pago ou recebido;1234,50$/);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("na Competência a data é o mês (mm/aaaa)", () => {
    const csv = csvDosLancamentos(montarLancamentosExportados([linha({ dia: "2026-11-01" })]), "competencia");
    expect(csv.split("\r\n")[1]).toContain(";11/2026;");
  });

  it("texto livre que a planilha leria como fórmula é neutralizado; o valor negativo segue número", () => {
    const csv = csvDosLancamentos(
      montarLancamentosExportados([linha({ descricao: "=HYPERLINK(\"http://x\")", favorecido: "+1+1", projeto: "-2", conta: "@SUM(A1)", valor: new Prisma.Decimal("-10.5") })]),
      "vencimento",
    );
    const corpo = csv.split("\r\n")[1] ?? "";
    expect(corpo).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(corpo).toContain("\"'+1+1\"");
    expect(corpo).toContain("\"'-2\"");
    expect(corpo).toContain("\"'@SUM(A1)\"");
    expect(corpo.endsWith(";-10,50")).toBe(true);
  });

  it("descrição com separador, aspas e quebra de linha vai entre aspas", () => {
    const csv = csvDosLancamentos(montarLancamentosExportados([linha({ descricao: "a;b \"c\"\nd" })]), "realizado");
    expect(csv).toContain("\"a;b \"\"c\"\"\nd\"");
  });
});

describe("nome do arquivo e rótulos", () => {
  it("relatorio_slug_de_a_ate.ext, sem acento", () => {
    expect(nomeDoArquivoDoRelatorio("Receitas e Despesas — Novembro/2026", { de: "2026-11-01", ate: "2026-11-30" }, "csv")).toBe("relatorio_receitas-e-despesas-novembro-2026_2026-11-01_a_2026-11-30.csv");
    expect(nomeDoArquivoDoRelatorio("Ação ÀS 5", { de: "2026-01-01", ate: "2026-12-31" }, "pdf")).toBe("relatorio_acao-as-5_2026-01-01_a_2026-12-31.pdf");
  });

  it("nome vazio ou só de símbolos vira 'relatorio'; o slug é limitado a 60 caracteres", () => {
    expect(slugDoRelatorio("***")).toBe("relatorio");
    expect(slugDoRelatorio("a".repeat(100))).toHaveLength(60);
  });

  it("reais com o sinal de menos longo, datas e empresas por extenso", () => {
    expect(reais("1234567.8")).toBe("R$ 1.234.567,80");
    expect(reais("-5")).toBe("–R$ 5,00");
    expect(reais("0.00")).toBe("R$ 0,00");
    expect(dataBr("2026-11-29")).toBe("29/11/2026");
    expect(mesBr("2026-11-01")).toBe("11/2026");
    expect(empresasPorExtenso([])).toBe("Plugga e Waze Energia");
    expect(empresasPorExtenso(["waze"])).toBe("Waze Energia");
  });
});
