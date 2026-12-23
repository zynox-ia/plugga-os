import { Prisma } from "@prisma/client";
import { LINHAS_DOS_LANCAMENTOS_POR_PAGINA, type RelatorioCompleto } from "@plugga/shared";
import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

import { completoDeExemplo } from "./arquivos-de-teste";
import { ajustarAoEspaco, RelatorioPdf } from "./relatorios-exportacao.pdf";
import type { LinhaDoMotor } from "./relatorios.rules";

/** O texto de cada página do PDF, como um leitor o extrai, e o tamanho de cada página. */
async function paginasDoPdf(buffer: Buffer): Promise<{ texto: string; largura: number; altura: number }[]> {
  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, isEvalSupported: false }).promise;
  try {
    const paginas: { texto: string; largura: number; altura: number }[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const pagina = await pdf.getPage(n);
      const conteudo = await pagina.getTextContent();
      const [, , largura = 0, altura = 0] = pagina.view;
      paginas.push({ texto: conteudo.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "), largura, altura });
    }
    return paginas;
  } finally {
    await pdf.destroy();
  }
}

const linha = (lado: "entrada" | "saida", codigo: string, grupo: string, total: string, realizado: string, quantidade: number): LinhaDoMotor => ({
  lado, dimId: null, dimNome: null, catCodigo: codigo, catNome: `Categoria de ${grupo}`, catGrupoNome: grupo, catNatureza: lado === "entrada" ? "receita" : "servico",
  total: new Prisma.Decimal(total), realizado: new Prisma.Decimal(realizado), quantidade,
});

const renderizar = (completo: RelatorioCompleto) => new RelatorioPdf().render(completo);

describe("PDF do relatório: dois formatos de página (Entrega 7)", () => {
  it("Apresentação é A4 deitado e A4 em pé é A4 vertical, com as mesmas páginas na mesma ordem", async () => {
    const apresentacao = await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "apresentacao", lancamentos: 12 })));
    const a4 = await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "a4", lancamentos: 12 })));
    expect(apresentacao.every((p) => p.largura > p.altura)).toBe(true);
    expect(a4.every((p) => p.altura > p.largura)).toBe(true);
    // Capa, resumo, entradas, saídas, o que falta e uma página de lançamentos, nos dois.
    expect(apresentacao).toHaveLength(6);
    expect(a4).toHaveLength(6);
    const titulos = ["Resultado de dezembro", "Resumo do período", "Entradas", "Saídas", "O que falta receber e pagar", "Lançamentos"];
    titulos.forEach((titulo, i) => {
      expect(apresentacao[i]?.texto, `apresentação ${i + 1}`).toContain(titulo);
      expect(a4[i]?.texto, `a4 ${i + 1}`).toContain(titulo);
    });
  }, 30_000); // Desenha e relê dois PDFs: passa de 5 s numa máquina ocupada.

  it("a capa, o resumo com o fluxo e a numeração das páginas", async () => {
    const paginas = await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "apresentacao", lancamentos: 5 })));
    const capa = paginas[0]?.texto ?? "";
    expect(capa).toContain("Relatório financeiro");
    expect(capa).toContain("Entradas e saídas por categoria");
    expect(capa).toContain("1 a 31 dez 2026");
    expect(capa).toContain("Plugga e Waze");
    expect(capa).toContain("Pessoa de teste");
    expect(capa).toContain("Gerado em 21/12/2026");
    for (const valor of ["R$ 114.150,00", "R$ 412.600,00", "R$ 298.450,00", "27,7%"]) expect(capa).toContain(valor);
    const resumo = paginas[1]?.texto ?? "";
    expect(resumo).toContain("1 a 31 de dezembro de 2026, pelo vencimento");
    expect(resumo).toContain("De cada R$ 100 que entram, sobram R$ 27,70.");
    expect(resumo).toContain("De onde veio");
    expect(resumo).toContain("Para onde foi");
    expect(resumo).toContain("Sobra");
    expect(resumo).toContain("R$ 114.150,00 · 27,7% das entradas");
    expect(resumo).toContain("Serviços de instalação");
    expect(paginas.map((p) => p.texto).every((texto, i) => i === 0 || texto.includes(`${i + 1} de ${paginas.length}`))).toBe(true);
    expect(paginas[2]?.texto).toContain("Resultado de dezembro · Plugga e Waze");
  });

  it("Entradas: o total dividido em recebido, a vencer e vencido; por semana; por categoria e os maiores", async () => {
    const entradas = (await paginasDoPdf(await renderizar(completoDeExemplo({ lancamentos: 20 }))))[2]?.texto ?? "";
    for (const texto of ["Total de entradas", "R$ 412.600,00", "Recebido", "R$ 118.400,00", "A vencer", "R$ 231.900,00", "Vencido", "R$ 62.300,00", "Por semana", "52 mil", "137 mil", "28 a 31"]) {
      expect(entradas, texto).toContain(texto);
    }
    for (const texto of ["26 lançamentos em 4 categorias", "Por categoria", "52%", "R$ 214.552,00", "Maiores entradas"]) expect(entradas, texto).toContain(texto);
  });

  it("Saídas: o meio círculo com a maior fatia e o total em saídas", async () => {
    const saidas = (await paginasDoPdf(await renderizar(completoDeExemplo({ lancamentos: 20 }))))[3]?.texto ?? "";
    for (const texto of ["Total de saídas", "Pago", "R$ 142.714,00", "em saídas", "44%", "foi para materiais", "período.", "Maiores saídas", "48 lançamentos em 4 categorias"]) {
      expect(saidas, texto).toContain(texto);
    }
  });

  it("O que falta receber e pagar: a receber, a pagar e como o período deve fechar, com o sinal de menos", async () => {
    const texto = (await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "a4", lancamentos: 30 }))))[4]?.texto ?? "";
    for (const trecho of ["A receber", "R$ 294.200,00", "A pagar", "R$ 155.736,00", "Como o período deve fechar", "Já realizado", "–R$ 24.314,00", "Resultado previsto", "R$ 114.150,00"]) {
      expect(texto, trecho).toContain(trecho);
    }
    expect(texto).toMatch(/venceu em \d+ \w{3}/);
  });

  it("os lançamentos passam para as páginas seguintes conforme o formato: mais linhas por página no A4 em pé", async () => {
    const apresentacao = await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "apresentacao", lancamentos: 40 })));
    const a4 = await paginasDoPdf(await renderizar(completoDeExemplo({ pagina: "a4", lancamentos: 40 })));
    const doisLados = 40;
    expect(apresentacao).toHaveLength(5 + Math.ceil(doisLados / LINHAS_DOS_LANCAMENTOS_POR_PAGINA.apresentacao));
    expect(a4).toHaveLength(5 + Math.ceil(doisLados / LINHAS_DOS_LANCAMENTOS_POR_PAGINA.a4));
    const ultima = apresentacao[apresentacao.length - 1]?.texto ?? "";
    expect(ultima).toContain(`${apresentacao.length} de ${apresentacao.length}`);
    expect(apresentacao.slice(5).map((p) => p.texto).join(" ")).toContain("40 lançamentos, do mais recente ao mais antigo");
    // Do mais recente ao mais antigo: o dia 28 vem antes do dia 1º.
    const todos = apresentacao.slice(5).map((p) => p.texto).join(" ");
    expect(todos.indexOf("28 dez")).toBeLessThan(todos.indexOf("1 dez"));
  });

  it("um lado só não tem fluxo nem a outra página: o resumo lista as fatias e a conta em aberto é só a receber", async () => {
    const paginas = await paginasDoPdf(await renderizar(completoDeExemplo({ lados: "entradas", lancamentos: 12 })));
    const textos = paginas.map((p) => p.texto);
    expect(textos.some((t) => t.includes("Para onde foi"))).toBe(false);
    expect(textos.some((t) => /\bSaídas\b.*48 lançamentos/.test(t))).toBe(false);
    expect(textos[1]).toContain("Total de entradas");
    expect(textos[1]).toContain("Por categoria");
    expect(textos[1]).toContain("Serviços de instalação");
    expect(textos.find((t) => t.includes("O que falta receber e pagar"))).not.toContain("Como o período deve fechar");
  });

  it("um lado só por fornecedor ou por cliente: o resumo nomeia a lista pelo agrupamento", async () => {
    for (const [agrupamento, titulo] of [["fornecedor", "Por fornecedor"], ["cliente", "Por cliente"]] as const) {
      const completo = completoDeExemplo({ lados: agrupamento === "cliente" ? "entradas" : "saidas", lancamentos: 12 });
      const paginas = completo.paginas.map((p) => (p.tipo === "resumo" ? { ...p, agrupamento } : p));
      const resumo = (await paginasDoPdf(await renderizar({ ...completo, paginas })))[1]?.texto ?? "";
      expect(resumo).toContain(titulo);
      expect(resumo).not.toContain("Por categoria");
    }
  }, 30_000);

  it("saiu mais do que entrou: o resumo diz que faltam reais a cada 100 e o fluxo tem a Falta", async () => {
    const linhas = [linha("entrada", "1.01.01", "Receita", "100.00", "100.00", 1), linha("saida", "2.01.01", "Despesa", "125.00", "125.00", 1)];
    const paginas = await paginasDoPdf(await renderizar(completoDeExemplo({ linhas, lancamentos: 4, base: "realizado", vencido: { entrada: "0.00", saida: "0.00" } })));
    const resumo = paginas[1]?.texto ?? "";
    expect(resumo).toContain("De cada R$ 100 que entram, faltam R$ 25,00.");
    expect(resumo).toContain("Falta");
    expect(resumo).toContain("–R$ 25,00");
    // Base Realizado: tudo foi pago ou recebido, e não há página do que falta.
    expect(paginas.some((p) => p.texto.includes("O que falta receber e pagar"))).toBe(false);
  });

  it("na base Competência o resumo avisa que as saídas entram pelo vencimento", async () => {
    const resumo = (await paginasDoPdf(await renderizar(completoDeExemplo({ base: "competencia", lancamentos: 3 }))))[1]?.texto ?? "";
    expect(resumo).toContain("pela competência (as saídas entram pelo vencimento)");
  });

  it("relatório sem lançamentos: o resumo e as páginas seguem, e a lista diz que não há nada no período", async () => {
    const paginas = await paginasDoPdf(await renderizar(completoDeExemplo({ linhas: [], lancamentos: 0, vencido: { entrada: "0.00", saida: "0.00" } })));
    expect(paginas[paginas.length - 1]?.texto).toContain("Sem lançamentos no período.");
    expect(paginas[2]?.texto).toContain("Sem lançamentos para listar.");
  });

  it("acima do teto de lançamentos, a lista diz que não cabe e como reduzir; os totais seguem", async () => {
    const paginas = await paginasDoPdf(await renderizar(completoDeExemplo({ semLancamentos: true })));
    const ultima = paginas[paginas.length - 1]?.texto ?? "";
    expect(ultima).toContain("O relatório tem mais de 20.000 lançamentos");
    expect(ultima).toContain("Reduza o período ou use filtros");
    expect(paginas[2]?.texto).toContain("R$ 412.600,00");
    expect(paginas[2]?.texto).toContain("Sem lançamentos para listar.");
  });

  it("nome muito longo não quebra a capa, e sem autor a capa não inventa um", async () => {
    const completo = completoDeExemplo({ autor: null });
    const nome = "Relatório com um nome muito, muito longo que não cabe em três linhas da capa de jeito nenhum ".repeat(4).trim();
    const capa = completo.paginas[0];
    if (capa?.tipo === "capa") capa.titulo = nome;
    const paginas = await paginasDoPdf(await renderizar({ ...completo, nome }));
    expect(paginas[0]?.texto).not.toContain("Pessoa de teste");
    expect(paginas[0]?.texto).toMatch(/Relatório com um nome\s+muito/);
    expect(paginas.length).toBeGreaterThan(1);
  });
});

describe("texto do PDF cabe no espaço dele (07Q: nada sobreposto)", () => {
  const medir = (texto: string, tamanho: number) => texto.length * tamanho * 0.5;
  it("nome comprido é cortado com reticências dentro da largura", () => {
    const r = ajustarAoEspaco(medir, "Receitas de gestão de energia do cliente com nome muito comprido", 80, 8);
    expect(r.texto.endsWith("…")).toBe(true);
    expect(medir(r.texto, r.tamanho)).toBeLessThanOrEqual(80);
  });
  it("valor em reais nunca é cortado: a letra diminui", () => {
    const r = ajustarAoEspaco(medir, "– R$ 1.250.469,00", 60, 12);
    expect(r.texto).toBe("– R$ 1.250.469,00");
    expect(medir(r.texto, r.tamanho)).toBeLessThanOrEqual(60.01);
  });
  it("o que já cabe fica igual", () => expect(ajustarAoEspaco(medir, "Pago", 80, 8)).toEqual({ texto: "Pago", tamanho: 8 }));
});
