import { BOM_DO_CSV, type EntradaDoProjeto, type ProjetoDoCentroResumo, type SaidaDoProjeto } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { csvDaTabela, nomeDoArquivoDoCentro, tabelaDasEntradas, tabelaDasSaidas, tabelaDoResumoDosProjetos } from "./centro-de-custo-exportacao.rules";

const ID = "00000000-0000-4000-8000-000000000001";

const resumo = (sobre: Partial<ProjetoDoCentroResumo["resumo"]> = {}): ProjetoDoCentroResumo["resumo"] => ({
  recebido: "1000.00", aReceber: "200.00", pago: "400.00", aPagar: "100.00", material: "50.00", gasto: "450.00", resultado: "550.00",
  resultadoPrevisto: "650.00", comprometido: "550.00", orcamentoConsumido: { percentual: 55, estourou: false }, ...sobre,
});
const projeto = (sobre: Partial<ProjetoDoCentroResumo> = {}): ProjetoDoCentroResumo => ({
  id: ID, nome: "Usina Ácida; \"Norte\"", empresa: "plugga", cliente: { id: ID, nome: "Cliente São João" }, classe: "fisico", tipo: "Energia solar", situacao: "em_andamento",
  responsavel: { id: ID, nome: "Responsável" }, inicio: "2037-03-01", orcamento: "1000.00", resumo: resumo(), contagens: { entradas: 1, saidas: 1, material: 0, compras: 0 }, ...sobre,
});

describe("tabela do resumo dos projetos", () => {
  const tabela = tabelaDoResumoDosProjetos([
    projeto(),
    projeto({ nome: "Interno", empresa: "waze", cliente: null, orcamento: null, responsavel: null, resumo: resumo({ recebido: "0.00", gasto: "120.50", resultado: "-120.50", orcamentoConsumido: null }) }),
  ]);

  it("o PDF mostra o essencial por projeto e os totais; sem cliente nem orçamento, traço", () => {
    expect(tabela.linhasDoPdf[0]).toEqual(["Usina Ácida; \"Norte\"", "Cliente São João", "Em andamento", "R$ 1.000,00", "R$ 450,00", "R$ 550,00", "55%"]);
    expect(tabela.linhasDoPdf[1]).toEqual(["Interno", "—", "Em andamento", "R$ 0,00", "R$ 120,50", "–R$ 120,50", "—"]);
    expect(tabela.totalDoPdf).toEqual(["Total", "", "", "R$ 1.000,00", "R$ 570,50", "R$ 429,50", ""]);
    expect(tabela.contexto).toContainEqual(["Projetos", "2"]);
    expect(tabela.contexto).toContainEqual(["Empresas", "Plugga e Waze Energia"]);
  });

  it("o CSV tem BOM, separador ;, CRLF, decimal de vírgula, número cru e texto com ; entre aspas", () => {
    const csv = csvDaTabela(tabela);
    expect(csv.startsWith(BOM_DO_CSV)).toBe(true);
    const linhas = csv.slice(1).split("\r\n");
    expect(linhas[0]).toBe("Projeto;Cliente;Empresa;Tipo;Situação;Responsável;Orçamento;Recebido;A receber;Gasto;A pagar;Resultado;Resultado previsto;Orçamento consumido (%)");
    expect(linhas[1]).toBe("\"Usina Ácida; \"\"Norte\"\"\";Cliente São João;Plugga;Energia solar;Em andamento;Responsável;1000,00;1000,00;200,00;450,00;100,00;550,00;650,00;55");
    expect(linhas[2]).toBe("Interno;;Waze Energia;Energia solar;Em andamento;;;0,00;200,00;120,50;100,00;-120,50;650,00;");
    expect(linhas[3]).toBe("");
  });
});

const entrada = (sobre: Partial<EntradaDoProjeto> = {}): EntradaDoProjeto => ({
  id: ID, codigo: "CR-0001", descricao: "Parcela 1", vencimento: "2037-03-20", recebidaEm: null, situacao: "a_receber", valor: "300.00", cobrado: "300.00", observacao: null, ...sobre,
});
const saida = (sobre: Partial<SaidaDoProjeto> = {}): SaidaDoProjeto => ({
  id: ID, codigo: "CP-0001", descricao: "Cabos", favorecido: "Fornecedor X", grupo: "material", categoria: { id: ID, codigo: "2.01.05", nome: "Cabos" },
  vencimento: "2037-03-20", pagaEm: null, situacao: "a_pagar", valor: "80.00", origem: { tipo: "avulsa" }, observacao: "=cmd", notaId: null, ...sobre,
});
const dados = { nome: "Usina", empresa: "Plugga", cliente: "Cliente" };

describe("tabelas das contas do projeto", () => {
  it("entradas: o total do PDF não soma a cancelada, que segue na lista e no CSV", () => {
    const tabela = tabelaDasEntradas(dados, [entrada(), entrada({ codigo: "CR-0002", situacao: "recebida", recebidaEm: "2037-03-22", valor: "120.00", cobrado: "120.00" }), entrada({ codigo: "CR-0003", situacao: "cancelada", valor: "999.00", cobrado: "999.00" })]);
    expect(tabela.linhasDoPdf).toHaveLength(3);
    expect(tabela.linhasDoPdf[1]).toEqual(["CR-0002", "Parcela 1", "20/03/2037", "22/03/2037", "Recebida", "R$ 120,00", "R$ 120,00", "R$ 0,00"]);
    expect(tabela.linhasDoPdf[2]).toEqual(["CR-0003", "Parcela 1", "20/03/2037", "—", "Cancelada", "R$ 999,00", "—", "—"]);
    expect(tabela.totalDoPdf).toEqual(["Total", "", "", "", "", "R$ 420,00", "R$ 120,00", "R$ 300,00"]);
    expect(tabela.contexto).toEqual([["Projeto", "Usina"], ["Empresa", "Plugga"], ["Cliente", "Cliente"], ["Entradas", "3"]]);
    const linhas = csvDaTabela(tabela).slice(1).split("\r\n");
    expect(linhas[0]).toBe("Código;Descrição;Vencimento;Recebida em;Situação;Valor;Recebido;A receber;Observação");
    expect(linhas[3]).toBe("CR-0003;Parcela 1;20/03/2037;;Cancelada;999,00;;;");
  });

  it("entradas: o Valor é o cobrado na parcial, no desconto, nos juros, na antiga recebida a menor e na cancelada", () => {
    const recebida = { situacao: "recebida" as const, recebidaEm: "2037-03-22", cobrado: "1000.00" };
    const tabela = tabelaDasEntradas(dados, [
      entrada({ valor: "600.00", recebido: "400.00", cobrado: "1000.00" }),
      entrada({ ...recebida, codigo: "CR-0002", valor: "950.00", recebido: "950.00" }),
      entrada({ ...recebida, codigo: "CR-0003", valor: "1030.00", recebido: "1030.00" }),
      entrada({ ...recebida, codigo: "CR-0004", valor: "900.00", recebido: "900.00" }),
      entrada({ codigo: "CR-0005", situacao: "cancelada", valor: "1000.00", cobrado: "1000.00" }),
    ]);
    expect(tabela.linhasDoPdf.map((l) => l.slice(5))).toEqual([
      ["R$ 1.000,00", "R$ 400,00", "R$ 600,00"],
      ["R$ 1.000,00", "R$ 950,00", "R$ 0,00"],
      ["R$ 1.000,00", "R$ 1.030,00", "R$ 0,00"],
      ["R$ 1.000,00", "R$ 900,00", "R$ 0,00"],
      ["R$ 1.000,00", "—", "—"],
    ]);
    expect(tabela.totalDoPdf?.slice(5)).toEqual(["R$ 4.000,00", "R$ 3.280,00", "R$ 600,00"]);
    const linhas = csvDaTabela(tabela).slice(1).split("\r\n");
    expect(linhas[1]).toBe("CR-0001;Parcela 1;20/03/2037;;A receber;1000,00;400,00;600,00;");
    expect(linhas[3]).toBe("CR-0003;Parcela 1;20/03/2037;22/03/2037;Recebida;1000,00;1030,00;0,00;");
    expect(linhas[4]).toBe("CR-0004;Parcela 1;20/03/2037;22/03/2037;Recebida;1000,00;900,00;0,00;");
  });

  it("saídas: grupo, categoria e origem no CSV; texto que parece fórmula é neutralizado", () => {
    const tabela = tabelaDasSaidas({ ...dados, cliente: null }, [saida(), saida({ codigo: "CP-0002", situacao: "paga", pagaEm: "2037-03-21", origem: { tipo: "pedido_de_compra", codigo: "PC-0007" }, categoria: null, grupo: "a_classificar", observacao: null })]);
    expect(tabela.contexto).toEqual([["Projeto", "Usina"], ["Empresa", "Plugga"], ["Saídas", "2"]]);
    expect(tabela.totalDoPdf?.at(-1)).toBe("R$ 160,00");
    const linhas = csvDaTabela(tabela).slice(1).split("\r\n");
    expect(linhas[1]).toBe("CP-0001;Cabos;Fornecedor X;Material e equipamentos;2.01.05 Cabos;20/03/2037;;A pagar;Lançada no Financeiro;80,00;\"'=cmd\"");
    expect(linhas[2]).toBe("CP-0002;Cabos;Fornecedor X;A classificar;;20/03/2037;21/03/2037;Paga;PC-0007;80,00;");
  });
});

describe("nome do arquivo", () => {
  it("sem acento, sem maiúscula e sem nenhum caractere que o Windows recuse", () => {
    const nome = nomeDoArquivoDoCentro(["Usina: \"São João\" <Norte>/Sul | Ç?*", "saidas"], "2037-04-02", "csv");
    expect(nome).toBe("centro-de-custo_usina-sao-joao-norte-sul-c_saidas_2037-04-02.csv");
    expect(nome).not.toMatch(/[\\/:*?"<>|\s]/);
    expect(nome.endsWith(".")).toBe(false);
  });

  it("nome só de símbolos some; o nome longo é cortado em 60 caracteres", () => {
    expect(nomeDoArquivoDoCentro(["???", "resumo dos projetos"], "2037-04-02", "pdf")).toBe("centro-de-custo_resumo-dos-projetos_2037-04-02.pdf");
    expect(nomeDoArquivoDoCentro(["a".repeat(200)], "2037-04-02", "pdf")).toBe(`centro-de-custo_${"a".repeat(60)}_2037-04-02.pdf`);
  });
});
