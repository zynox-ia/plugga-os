import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { RelatorioPdf } from "./relatorios-exportacao.pdf";
import { montarResultado, parametrosDoRelatorio, type LinhaDoMotor } from "./relatorios.rules";

const linha = (lado: "entrada" | "saida", codigo: string, nome: string, grupo: string, total: string, quantidade: number): LinhaDoMotor => ({
  lado, dimId: null, dimNome: null, catCodigo: codigo, catNome: nome, catGrupoNome: grupo, catNatureza: lado === "entrada" ? "receita" : "servico",
  total: new Prisma.Decimal(total), realizado: new Prisma.Decimal(total), quantidade,
});

/** O texto de cada página do PDF, como um leitor o extrai. */
async function paginasDoPdf(buffer: Buffer): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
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

const resultadoDe = (base: "realizado" | "competencia", linhas: LinhaDoMotor[]) => {
  const definicao = definicaoDoRelatorioSchema.parse({ modelo: "categorias", filtros: { base }, periodo: { de: "2026-11-01", ate: "2026-11-30" } });
  return montarResultado(parametrosDoRelatorio(definicao, "2026-11-29"), linhas, []);
};

describe("PDF do relatório", () => {
  const pdf = new RelatorioPdf();
  const geradoEm = new Date("2026-11-29T15:00:00Z");

  it("a capa, os totais e a árvore de grupos e categorias de cada lado, com acentos e o sinal de menos", async () => {
    const resultado = resultadoDe("realizado", [
      linha("entrada", "1.01.01", "Gestão de usinas", "Receitas de serviços", "3000.00", 2),
      linha("saida", "2.01.05", "Cabos e conectores", "Materiais", "2500.50", 3),
      linha("saida", "2.01.06", "Inversores", "Materiais", "1500.00", 1),
      linha("saida", "2.02.01", "Água e energia", "Despesas administrativas", "1000.00", 4),
    ]);
    const buffer = await pdf.render({ nome: "Receitas e despesas de novembro", empresas: [], resultado, geradoEm });
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    const texto = (await paginasDoPdf(buffer)).join(" ");
    expect(texto).toContain("Receitas e despesas de novembro");
    expect(texto).toContain("Entradas e saídas por categoria");
    expect(texto).toContain("01/11/2026 a 30/11/2026");
    expect(texto).toContain("Plugga e Waze Energia");
    expect(texto).toContain("Pago ou recebido");
    expect(texto).toContain("R$ 3.000,00");
    expect(texto).toContain("R$ 5.000,50");
    expect(texto).toContain("–R$ 2.000,50");
    expect(texto).toContain("2.01 Materiais");
    expect(texto).toContain("R$ 4.000,50");
    expect(texto).toContain("2.01.05 Cabos e conectores");
    expect(texto).toContain("2.02.01 Água e energia");
    expect(texto).toContain("50,0%");
    expect(texto).not.toContain("pelo vencimento");
    expect(texto).toContain("Página 1 de 1");
    expect(texto).toMatch(/gerado em 29\/11\/2026,? 11:00/);
  });

  it("na base Competência a capa avisa que as saídas entram pelo vencimento", async () => {
    const resultado = resultadoDe("competencia", [linha("entrada", "1.01.01", "Gestão", "Receitas", "10.00", 1), linha("saida", "2.01.01", "Cabos", "Materiais", "4.00", 1)]);
    const texto = (await paginasDoPdf(await pdf.render({ nome: "Competência", empresas: ["plugga"], resultado, geradoEm }))).join(" ");
    expect(texto).toContain("pelo vencimento");
    expect(texto).toContain("Plugga");
    expect(texto).not.toContain("Plugga e Waze Energia");
  });

  it("muitas categorias passam para a página seguinte, com o rodapé numerado", async () => {
    const linhas = Array.from({ length: 90 }, (_, i) =>
      linha("saida", `2.${String(Math.floor(i / 10) + 1).padStart(2, "0")}.${String((i % 10) + 1).padStart(2, "0")}`, `Categoria ${i + 1}`, `Grupo ${Math.floor(i / 10) + 1}`, "10.00", 1));
    const textos = await paginasDoPdf(await pdf.render({ nome: "Longo", empresas: [], resultado: resultadoDe("realizado", linhas), geradoEm }));
    expect(textos.length).toBeGreaterThan(1);
    expect(textos.join(" ")).toContain("Categoria 90");
    expect(textos[textos.length - 1]).toContain(`Página ${textos.length} de ${textos.length}`);
  });

  it("sem lançamentos, o lado diz que não há nada no período", async () => {
    const textos = await paginasDoPdf(await pdf.render({ nome: "Vazio", empresas: [], resultado: resultadoDe("realizado", []), geradoEm }));
    expect(textos.join(" ")).toContain("Sem lançamentos no período.");
  });
});
