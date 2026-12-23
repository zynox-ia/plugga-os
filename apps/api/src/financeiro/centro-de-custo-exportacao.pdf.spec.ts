import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { CentroDeCustoPdf } from "./centro-de-custo-exportacao.pdf";
import { tabelaDasEntradas, tabelaDasSaidas, tabelaDoResumoDosProjetos } from "./centro-de-custo-exportacao.rules";

/** O texto de cada página do PDF, como um leitor o extrai. */
async function paginasDoPdf(buffer: Buffer): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, isEvalSupported: false }).promise;
  try {
    const textos: string[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const conteudo = await (await pdf.getPage(n)).getTextContent();
      textos.push(conteudo.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "));
    }
    return textos;
  } finally {
    await pdf.destroy();
  }
}

const ID = "00000000-0000-4000-8000-000000000001";
const geradoEm = new Date("2037-04-02T15:00:00Z");

describe("PDF do Centro de custo", () => {
  const pdf = new CentroDeCustoPdf();

  it("o resumo: título, contexto, cabeçalho, linhas com acento e os totais", async () => {
    const tabela = tabelaDoResumoDosProjetos([{
      id: ID, nome: "Usina Ação", empresa: "plugga", cliente: { id: ID, nome: "Cliente São João" }, classe: "fisico", tipo: "Energia solar", situacao: "concluido", responsavel: null, inicio: null, orcamento: null,
      resumo: { recebido: "1000.00", aReceber: "0.00", pago: "300.00", aPagar: "0.00", material: "0.00", gasto: "300.00", resultado: "700.00", resultadoPrevisto: "700.00", comprometido: "300.00", orcamentoConsumido: null },
      contagens: { entradas: 1, saidas: 1, material: 0, compras: 0 },
    }]);
    const buffer = await pdf.render(tabela, geradoEm);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    const texto = (await paginasDoPdf(buffer)).join(" ");
    for (const trecho of ["Centro de custo · Resumo dos projetos", "Usina Ação", "Cliente São João", "Concluído", "R$ 1.000,00", "R$ 700,00", "Total", "Página 1 de 1", "02/04/2037"]) expect(texto, trecho).toContain(trecho);
  });

  it("muitas linhas: o cabeçalho se repete em cada página e o total vem no fim", async () => {
    const saidas = Array.from({ length: 80 }, (_, i) => ({
      id: ID, codigo: `CP-${String(i + 1).padStart(4, "0")}`, descricao: `Compra ${i + 1}`, favorecido: "Fornecedor", grupo: "material" as const, categoria: null, vencimento: "2037-03-20", pagaEm: null,
      situacao: "a_pagar" as const, valor: "10.00", origem: { tipo: "avulsa" as const }, observacao: null, notaId: null,
    }));
    const paginas = await paginasDoPdf(await pdf.render(tabelaDasSaidas({ nome: "Usina", empresa: "Plugga", cliente: null }, saidas), geradoEm));
    expect(paginas.length).toBeGreaterThan(1);
    for (const pagina of paginas) expect(pagina).toContain("FAVORECIDO");
    expect(paginas.at(-1)).toContain("R$ 800,00");
    expect(paginas.at(-1)).toContain(`Página ${paginas.length} de ${paginas.length}`);
  });

  it("a descrição longa aparece inteira e a linha cresce: a seguinte não fica por cima", async () => {
    const descricao = "Parcela 3 de 12 do contrato de gestão de energia da usina fotovoltaica do condomínio Jardim das Palmeiras";
    const entrada = (codigo: string) => ({ id: ID, codigo, descricao, vencimento: "2037-03-20", recebidaEm: null, situacao: "a_receber" as const, valor: "600.00", cobrado: "1000.00", recebido: "400.00", observacao: null });
    const buffer = await pdf.render(tabelaDasEntradas({ nome: "Usina", empresa: "Plugga", cliente: null }, [entrada("CR-0001"), entrada("CR-0002")]), geradoEm);
    const documento = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, isEvalSupported: false }).promise;
    const itens = (await (await documento.getPage(1)).getTextContent()).items.flatMap((i) => ("str" in i ? [{ texto: i.str, y: i.transform[5] as number }] : []));
    await documento.destroy();
    const segunda = itens.find((i) => i.texto === "CR-0002")!.y;
    const fim = itens.filter((i) => i.texto.includes("Palmeiras")).map((i) => i.y);
    expect(fim).toHaveLength(2);
    // No PDF o y cresce para cima: o fim da primeira descrição fica uma linha acima da segunda.
    expect(Math.max(...fim) - segunda).toBeGreaterThan(9);
  });
});
