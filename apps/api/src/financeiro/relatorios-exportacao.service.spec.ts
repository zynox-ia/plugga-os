import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO, type DefinicaoDoRelatorio } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { NaoProcessavel } from "../common/errors/dominio";
import type { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import { completoDeExemplo } from "./arquivos-de-teste";
import type { RelatoriosCompletoService } from "./relatorios-completo.service";
import { RelatorioPdf } from "./relatorios-exportacao.pdf";
import type { LancamentoDoBanco } from "./relatorios-exportacao.rules";
import { RelatoriosExportacaoService } from "./relatorios-exportacao.service";
import type { RelatoriosSalvosService } from "./relatorios-salvos.service";
import type { RelatoriosService } from "./relatorios.service";

const AGORA = new Date("2033-03-25T15:00:00Z");
const definicao = (modelo: DefinicaoDoRelatorio["modelo"] = "categorias"): DefinicaoDoRelatorio =>
  definicaoDoRelatorioSchema.parse({ modelo, filtros: {}, periodo: { de: "2033-03-01", ate: "2033-03-31" } });

const lancamento = (numero: number, total: number): LancamentoDoBanco => ({
  id: String(numero), tipo: "entrada", numero, empresa: "plugga", descricao: `Entrada ${numero}`, favorecido: "Cliente", situacao: "realizada", dia: "2033-03-10",
  grupoCodigo: "1.01", grupoNome: "Receitas", catCodigo: "1.01.01", catNome: "Gestão", projeto: null, conta: null, valor: new Prisma.Decimal("10.00"), total,
});

function montar(lidos: { linhas: LancamentoDoBanco[]; total: number }, limite?: number) {
  const repositorio = { lancamentos: vi.fn().mockResolvedValue(lidos) };
  const motor = { hoje: () => "2033-03-25", hojeDaLeitura: vi.fn((_periodo: unknown, informado?: string) => informado ?? "2033-03-25"), resultado: vi.fn() };
  const salvos = { obter: vi.fn().mockResolvedValue({ nome: "Março 2033", autor: { id: "u", nome: "Ana" }, ...definicao() }) };
  const completo = { completo: vi.fn().mockResolvedValue(completoDeExemplo({ lancamentos: 3 })) };
  const servico = new RelatoriosExportacaoService(
    motor as unknown as RelatoriosService, salvos as unknown as RelatoriosSalvosService, repositorio as unknown as PrismaRelatoriosExportacaoRepository, new RelatorioPdf(),
    completo as unknown as RelatoriosCompletoService, () => AGORA, limite,
  );
  return { servico, repositorio, motor, salvos, completo };
}

describe("exportação dos relatórios", () => {
  it("o CSV leva as colunas, o nome padrão e o tipo do arquivo; lê pelos parâmetros do motor", async () => {
    const { servico, repositorio } = montar({ linhas: [lancamento(1, 1)], total: 1 });
    const arquivo = await servico.exportarSalvo("id-do-relatorio", "csv");
    expect(arquivo.nome).toBe("relatorio_marco-2033_2033-03-01_a_2033-03-31.csv");
    expect(arquivo.tipo).toBe("text/csv; charset=utf-8");
    const texto = arquivo.conteudo.toString("utf8");
    expect(texto.startsWith(String.fromCharCode(0xfeff))).toBe(true);
    expect(texto).toContain("Código;Tipo;Data na base");
    expect(texto).toContain("10/03/2033");
    expect(texto).toContain(";10,00");
    expect(repositorio.lancamentos).toHaveBeenCalledWith(expect.objectContaining({ modelo: "categorias", base: "realizado", lados: ["entrada", "saida"] }), LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1);
  });

  it("no limite de 20.000 lançamentos exporta; acima dele, 422 legível pedindo para reduzir o período", async () => {
    const dentro = montar({ linhas: [lancamento(1, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO)], total: LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO });
    await expect(dentro.servico.exportar(definicao(), "csv")).resolves.toBeDefined();
    const acima = montar({ linhas: [lancamento(1, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1)], total: LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1 });
    const erro = await acima.servico.exportar(definicao(), "csv").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(NaoProcessavel);
    expect((erro as Error).message).toMatch(/20\.000 lançamentos\. Reduza o período/);
  });

  it("o teto é injetável: com limite 3, três lançamentos exportam, quatro dão 422, e o repositório é chamado com limite + 1", async () => {
    const dentro = montar({ linhas: [lancamento(1, 3)], total: 3 }, 3);
    await expect(dentro.servico.exportar(definicao(), "csv")).resolves.toBeDefined();
    expect(dentro.repositorio.lancamentos).toHaveBeenCalledWith(expect.anything(), 4);
    const acima = montar({ linhas: [lancamento(1, 4)], total: 4 }, 3);
    await expect(acima.servico.exportar(definicao(), "csv")).rejects.toThrow(/mais de 3 lançamentos. Reduza o período/);
  });

  it("sem injeção o teto é o do contrato, e o repositório é chamado com 20.001", async () => {
    const { servico, repositorio } = montar({ linhas: [], total: 0 });
    await servico.exportar(definicao(), "csv");
    expect(repositorio.lancamentos).toHaveBeenCalledWith(expect.anything(), LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1);
  });

  it("o Excel sai com os mesmos lançamentos: um .xlsx (zip) com o nome e o tipo da planilha; o teto vale para ele também", async () => {
    const { servico } = montar({ linhas: [lancamento(1, 1)], total: 1 });
    const arquivo = await servico.exportar(definicao(), "xlsx", "Março 2033");
    expect(arquivo.nome).toBe("relatorio_marco-2033_2033-03-01_a_2033-03-31.xlsx");
    expect(arquivo.tipo).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(arquivo.conteudo.subarray(0, 2).toString()).toBe("PK");
    expect(arquivo.conteudo.toString("utf8")).toContain("xl/worksheets/sheet1.xml");

    const acima = montar({ linhas: [], total: 6 }, 5);
    await expect(acima.servico.exportar(definicao(), "xlsx")).rejects.toThrow(/mais de 5 lançamentos/);
  });

  it("o PDF é o relatório completo desenhado: pede as páginas ao serviço do completo e não lê os lançamentos por conta própria", async () => {
    const { servico, repositorio, completo } = montar({ linhas: [], total: 0 });
    const arquivo = await servico.exportar(definicao(), "pdf", "Resumo");
    expect(arquivo.nome).toBe("relatorio_resumo_2033-03-01_a_2033-03-31.pdf");
    expect(arquivo.tipo).toBe("application/pdf");
    expect(arquivo.conteudo.subarray(0, 5).toString()).toBe("%PDF-");
    expect(completo.completo).toHaveBeenCalledWith(definicao(), { pagina: undefined, nome: "Resumo", autor: null, hoje: undefined });
    expect(repositorio.lancamentos).not.toHaveBeenCalled();
  });

  it("o formato da página e o autor do relatório salvo vão para o completo; Apresentação deita a página e A4 a põe em pé", async () => {
    const { servico, completo } = montar({ linhas: [], total: 0 });
    for (const pagina of ["apresentacao", "a4"] as const) {
      completo.completo.mockResolvedValue(completoDeExemplo({ pagina, lancamentos: 3 }));
      const arquivo = await servico.exportarSalvo("id-do-relatorio", "pdf", pagina);
      expect(completo.completo).toHaveBeenLastCalledWith(expect.objectContaining({ modelo: "categorias" }), { pagina, nome: "Março 2033", autor: "Ana", hoje: undefined });
      const medidas = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(arquivo.conteudo.toString("latin1"));
      const [largura, altura] = [Number(medidas?.[1]), Number(medidas?.[2])];
      expect(largura > altura, pagina).toBe(pagina === "apresentacao");
    }
  });

  it("o formato da página não muda o CSV", async () => {
    const { servico, completo } = montar({ linhas: [lancamento(1, 1)], total: 1 });
    const arquivo = await servico.exportarSalvo("id", "csv", "a4");
    expect(arquivo.nome.endsWith(".csv")).toBe(true);
    expect(completo.completo).not.toHaveBeenCalled();
  });

  it("o hoje da ficha vai para o CSV e para o PDF: o arquivo é do dia em que a ficha leu, e não do dia da exportação", async () => {
    const csv = montar({ linhas: [], total: 0 });
    await csv.servico.exportar(definicao("abertas"), "csv", "Em aberto", "2033-03-24");
    expect(csv.motor.hojeDaLeitura).toHaveBeenCalledWith(expect.anything(), "2033-03-24");
    expect(csv.repositorio.lancamentos).toHaveBeenCalledWith(expect.objectContaining({ hoje: "2033-03-24" }), expect.anything());
    const pdf = montar({ linhas: [], total: 0 });
    await pdf.servico.exportar(definicao("abertas"), "pdf", "Em aberto", "2033-03-24");
    expect(pdf.completo.completo).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ hoje: "2033-03-24" }));
  });

  it("sem nome, o arquivo leva o do modelo", async () => {
    const { servico } = montar({ linhas: [], total: 0 });
    const arquivo = await servico.exportar(definicao(), "csv");
    expect(arquivo.nome).toBe("relatorio_entradas-e-saidas-por-categoria_2033-03-01_a_2033-03-31.csv");
  });
});
