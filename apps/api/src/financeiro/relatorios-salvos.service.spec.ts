import { LIMITE_DOS_MODELOS_DA_EQUIPE, LIMITE_DOS_RELATORIOS_SALVOS, type DefinicaoDoRelatorio, type EspecieDeRelatorio, type RelatorioSalvo } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import type { PrismaRelatoriosSalvosRepository } from "./prisma-relatorios-salvos.repository";
import type { ResumidorDeRelatorios } from "./relatorios-salvos.rules";
import { RelatoriosSalvosService } from "./relatorios-salvos.service";

const AUTOR = { id: "22222222-2222-4222-8222-222222222222", nome: "Ana" };
const salvo = (n: number, especie: EspecieDeRelatorio): RelatorioSalvo => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, especie, nome: `${especie} ${n}`, modelo: "categorias", filtros: {}, periodo: { atalho: "mes" },
  autor: AUTOR, createdAt: "2037-04-02T14:00:00.000Z", updatedAt: "2037-04-02T14:00:00.000Z",
});
const resumo = { periodo: { de: "2037-04-01", ate: "2037-04-30" }, base: "realizado" as const, tipo: null, entradas: null, saidas: null, saldo: null, miniatura: { modelo: "categorias" as const, entradas: null, saidas: null } };

function montar(itens: RelatorioSalvo[], total = itens.length) {
  const pedidos: { limite: number; especie: EspecieDeRelatorio | undefined }[] = [];
  const resumidas: DefinicaoDoRelatorio[][] = [];
  const repositorio = { listar: async (limite: number, especie?: EspecieDeRelatorio) => { pedidos.push({ limite, especie }); return { itens, total }; } };
  const resumidor: ResumidorDeRelatorios = { resumir: async (definicoes) => { resumidas.push([...definicoes]); return definicoes.map(() => resumo); } };
  const servico = new RelatoriosSalvosService(repositorio as unknown as PrismaRelatoriosSalvosRepository, resumidor, () => new Date("2037-04-02T14:00:00Z"));
  return { servico, pedidos, resumidas };
}

describe("relatórios salvos: a lista por espécie (PLU-360, rev.)", () => {
  it("os relatórios levam o resumo e têm o teto de 200; o total é o da espécie", async () => {
    const { servico, pedidos, resumidas } = montar([salvo(1, "relatorio"), salvo(2, "relatorio")], 230);
    const resposta = await servico.listar("relatorio");
    expect(pedidos).toEqual([{ limite: LIMITE_DOS_RELATORIOS_SALVOS, especie: "relatorio" }]);
    expect(resposta.total).toBe(230);
    expect(resposta.itens.map((i) => i.resumo)).toEqual([resumo, resumo]);
    expect(resumidas[0]).toHaveLength(2);
  });

  it("os modelos têm teto próprio e vão sem resumo, sem sequer chamar o motor", async () => {
    const { servico, pedidos, resumidas } = montar([salvo(1, "modelo"), salvo(2, "modelo"), salvo(3, "modelo")]);
    const resposta = await servico.listar("modelo");
    expect(pedidos).toEqual([{ limite: LIMITE_DOS_MODELOS_DA_EQUIPE, especie: "modelo" }]);
    expect(resposta.itens.every((i) => i.resumo === null && i.erro === undefined)).toBe(true);
    expect(resumidas[0]).toEqual([]);
  });

  it("sem espécie, a lista mistura as duas e só os relatórios são resumidos, cada resumo no seu lugar", async () => {
    const { servico, pedidos, resumidas } = montar([salvo(1, "modelo"), salvo(2, "relatorio"), salvo(3, "modelo"), salvo(4, "relatorio")]);
    const resposta = await servico.listar();
    expect(pedidos).toEqual([{ limite: LIMITE_DOS_RELATORIOS_SALVOS, especie: undefined }]);
    expect(resumidas[0]?.map((d) => d.modelo)).toHaveLength(2);
    expect(resposta.itens.map((i) => [i.relatorio.especie, i.resumo === null ? "sem" : "com"])).toEqual([["modelo", "sem"], ["relatorio", "com"], ["modelo", "sem"], ["relatorio", "com"]]);
  });
});
