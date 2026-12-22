import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO, type DefinicaoDoRelatorio, type PaginaDasPendencias, type PaginaDosLancamentos } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { HOJE_DE_TESTE, lancamentosDeExemplo, linhasDeExemplo, serieDeExemplo } from "./arquivos-de-teste";
import type { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import type { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RelatoriosCompletoService } from "./relatorios-completo.service";
import type { RelatoriosSalvosService } from "./relatorios-salvos.service";
import { montarResultado, parametrosDoRelatorio, type LinhaDoMotor } from "./relatorios.rules";
import type { RelatoriosService } from "./relatorios.service";

const definicao = (filtros: DefinicaoDoRelatorio["filtros"] = {}, modelo: DefinicaoDoRelatorio["modelo"] = "categorias"): DefinicaoDoRelatorio =>
  definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo: { de: "2026-12-01", ate: "2026-12-31" } });

const vencidas = (): LinhaDoMotor[] => [
  { lado: "entrada", dimId: null, dimNome: null, catCodigo: null, catNome: null, catGrupoNome: null, catNatureza: null, total: new Prisma.Decimal("62300.00"), realizado: new Prisma.Decimal("0"), quantidade: 3 },
  { lado: "saida", dimId: null, dimNome: null, catCodigo: null, catNome: null, catGrupoNome: null, catNatureza: null, total: new Prisma.Decimal("66174.00"), realizado: new Prisma.Decimal("0"), quantidade: 5 },
];

function montar(opcoes: { limite?: number; lancamentos?: number; total?: number; filtros?: DefinicaoDoRelatorio["filtros"] } = {}) {
  const def = definicao(opcoes.filtros);
  const resultado = montarResultado(parametrosDoRelatorio(def, HOJE_DE_TESTE), linhasDeExemplo("dois"), []);
  const linhas = lancamentosDeExemplo(opcoes.lancamentos ?? 6);
  const motor = {
    hoje: () => HOJE_DE_TESTE,
    hojeDaLeitura: vi.fn((_periodo: unknown, informado?: string) => informado ?? HOJE_DE_TESTE),
    resultado: vi.fn().mockResolvedValue(resultado),
    serie: vi.fn().mockResolvedValue(serieDeExemplo),
  };
  const salvos = { obter: vi.fn().mockResolvedValue({ id: "i", nome: "Fechamento", autor: { id: "u", nome: "Ana" }, ...def }) };
  const leitura = { somas: vi.fn().mockResolvedValue(vencidas()) };
  const lancamentos = { lancamentos: vi.fn().mockResolvedValue({ linhas, total: opcoes.total ?? linhas.length }) };
  const servico = new RelatoriosCompletoService(
    motor as unknown as RelatoriosService, salvos as unknown as RelatoriosSalvosService, leitura as unknown as PrismaRelatoriosRepository,
    lancamentos as unknown as PrismaRelatoriosExportacaoRepository, () => new Date("2026-12-21T15:00:00Z"), opcoes.limite,
  );
  return { servico, motor, salvos, leitura, lancamentos, def };
}

describe("o serviço do relatório completo (Entrega 7)", () => {
  it("reúne o resultado, a série, o vencido e os lançamentos; o nome, o autor e o formato vêm de quem pediu", async () => {
    const { servico, motor, leitura, lancamentos, def } = montar({ filtros: { base: "vencimento" } });
    const completo = await servico.completo(def, { pagina: "a4", nome: "Fechamento de dezembro", autor: "Ana", hoje: "2026-12-20" });
    expect(completo).toMatchObject({ pagina: "a4", nome: "Fechamento de dezembro", hoje: "2026-12-21" });
    expect(motor.resultado).toHaveBeenCalledWith(def, "2026-12-20");
    expect(motor.serie).toHaveBeenCalledWith(def, "2026-12-20");
    expect(completo.paginas[0]).toMatchObject({ tipo: "capa", titulo: "Fechamento de dezembro", autor: "Ana", subtitulo: "Entradas e saídas por categoria" });
    expect(completo.paginas.map((p) => p.tipo)).toEqual(["capa", "resumo", "entradas", "saidas", "pendencias", "lancamentos"]);
    expect(lancamentos.lancamentos).toHaveBeenCalledWith(expect.objectContaining({ base: "vencimento", lados: ["entrada", "saida"] }), LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1);
    // O vencido vem de uma soma do banco com a situação vencida, no mesmo recorte do relatório.
    expect(leitura.somas).toHaveBeenCalledWith(expect.objectContaining({ situacao: "vencida", agrupamento: "categorias", janela: null }));
    const pendencias = completo.paginas.find((p): p is PaginaDasPendencias => p.tipo === "pendencias");
    expect(pendencias?.aReceber?.vencido).toBe("62300.00");
  });

  it("sem formato, sem nome e sem autor: Apresentação, o nome do modelo e a capa sem autor", async () => {
    const { servico, def } = montar();
    const completo = await servico.completo(def);
    expect(completo.pagina).toBe("apresentacao");
    expect(completo.nome).toBe("Entradas e saídas por categoria");
    expect(completo.paginas[0]).toMatchObject({ tipo: "capa", autor: null });
  });

  it("de um relatório salvo: a definição, o nome e o autor são os dele", async () => {
    const { servico, salvos, motor } = montar();
    const completo = await servico.doSalvo("id-do-relatorio", "apresentacao");
    expect(salvos.obter).toHaveBeenCalledWith("id-do-relatorio");
    expect(completo.nome).toBe("Fechamento");
    expect(completo.paginas[0]).toMatchObject({ tipo: "capa", autor: "Ana" });
    expect(motor.resultado).toHaveBeenCalledWith(expect.objectContaining({ modelo: "categorias" }), undefined);
  });

  it("a base Realizado, e as situações aberta e realizada, não consultam o vencido: ele é zero por definição", async () => {
    for (const filtros of [{}, { base: "vencimento", situacao: "aberta" }, { base: "vencimento", situacao: "realizada" }] as const) {
      const { servico, leitura, def } = montar({ filtros: { ...filtros } });
      const completo = await servico.completo(def);
      expect(leitura.somas, JSON.stringify(filtros)).not.toHaveBeenCalled();
      const lado = completo.paginas.find((p) => p.tipo === "entradas");
      expect(lado?.tipo === "entradas" && lado.vencido).toBe("0.00");
    }
  });

  it("com a situação vencida, a soma do vencido é a do banco (uma consulta com o filtro)", async () => {
    const { servico, leitura, def } = montar({ filtros: { base: "vencimento", situacao: "vencida" } });
    await servico.completo(def);
    expect(leitura.somas).toHaveBeenCalledTimes(1);
  });

  it("o teto de lançamentos é injetável: acima dele a página de lançamentos só avisa, e o repositório lê teto + 1", async () => {
    const { servico, lancamentos, def } = montar({ limite: 5, lancamentos: 6, total: 50 });
    const completo = await servico.completo(def);
    expect(lancamentos.lancamentos).toHaveBeenCalledWith(expect.anything(), 6);
    const pagina = completo.paginas.find((p): p is PaginaDosLancamentos => p.tipo === "lancamentos");
    expect(pagina).toMatchObject({ total: 50, linhas: [], omitidos: 50 });
    expect(pagina?.aviso).toMatch(/mais de 5 lançamentos/);
    const dentro = montar({ limite: 6, lancamentos: 6, total: 6 });
    const lancamentosDentro = (await dentro.servico.completo(dentro.def)).paginas.find((p): p is PaginaDosLancamentos => p.tipo === "lancamentos");
    expect(lancamentosDentro?.linhas).toHaveLength(6);
  });

  it("um relatório que só lê as saídas não pede a série das entradas", async () => {
    const { servico, motor } = montar();
    motor.resultado.mockResolvedValue(montarResultado(parametrosDoRelatorio(definicao({ tipo: "saida" }), HOJE_DE_TESTE), linhasDeExemplo("saidas"), []));
    const completo = await servico.completo(definicao({ tipo: "saida" }));
    expect(motor.serie).not.toHaveBeenCalled();
    expect(completo.paginas.some((p) => p.tipo === "entradas")).toBe(false);
  });
});
