import type { Acesso } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import type { PrismaTarefasRepository } from "./prisma-tarefas.repository";
import { TarefasService } from "./tarefas.service";
import { diasParaGerar } from "./tarefas.rules";

/** O checklist salvo sem concluir (Em andamento) e a semana pedida na lista (setas da faixa de dias). */
const OCORRENCIA = "6f1c2a3b-0000-4000-8000-000000000001";
const T = "6f1c2a3b-0000-4000-8000-000000000002";
const R = "6f1c2a3b-0000-4000-8000-000000000003";
const principal = (nivel: "leitura" | "membro" | "gerente"): AuthPrincipal =>
  ({ id: "6f1c2a3b-0000-4000-8000-000000000099", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas: ["financeiro.pagar"] }] } as unknown as Acesso }) as unknown as AuthPrincipal;
const AGORA = new Date("2026-12-21T15:00:00Z"); // segunda, 11h em Manaus

const linha = (extra: Record<string, unknown> = {}) => ({
  id: OCORRENCIA, tarefaId: T, dia: new Date("2026-12-21T04:00:00Z"), prazoEm: new Date("2026-12-21T22:00:00Z"), concluidaEm: null, concluidaPorId: null, resultado: null,
  checklist: [false, false, false], automatica: false, canceladaEm: null, evidencias: [],
  tarefa: { id: T, departamento: "financeiro", titulo: "Conciliar", categoria: null, empresa: "plugga", responsavelId: R, substitutoId: null, tipo: "recorrente", origem: "criada", regra: { recorrencia: "dia_util" }, dia: new Date("2026-12-01T04:00:00Z"), horarioLimite: "18:00", exigeEvidencia: false, exigeResultado: true, instrucoes: ["a", "b", "c"], automacao: null, atalho: null, encerradaEm: null, encerradaPorId: null, encerramentoMotivo: null, criadoPorId: R, createdAt: new Date("2026-12-01T00:00:00Z") },
  ...extra,
});

function montar(l = linha()) {
  const repositorio = {
    ocorrencia: vi.fn(async () => ({ linha: l, pessoas: new Map([[R, "Ana"]]) })),
    salvarChecklist: vi.fn(async (_d: string, _id: string, _f: number[], _p: unknown, conferir: (x: unknown) => void) => { conferir(l); }),
    lista: vi.fn(async () => ({ linhas: [], pessoas: new Map() })),
    agregadosDosAtalhos: vi.fn(async () => ({ lancamentos: [], conciliacao: [] })),
  };
  const service = new TarefasService(repositorio as unknown as PrismaTarefasRepository, {} as ArmazenamentoDeDocumentos, () => AGORA);
  return { repositorio, service };
}

describe("salvar o checklist sem concluir", () => {
  it("quem opera marca os itens e a ocorrência volta com eles", async () => {
    const { repositorio, service } = montar();
    repositorio.ocorrencia.mockResolvedValueOnce({ linha: linha(), pessoas: new Map([[R, "Ana"]]) }).mockResolvedValue({ linha: linha({ checklist: [true, false, true] }), pessoas: new Map([[R, "Ana"]]) });
    const resposta = await service.salvarChecklist("financeiro", OCORRENCIA, [0, 2], principal("membro"));
    expect(repositorio.salvarChecklist).toHaveBeenCalledWith("financeiro", OCORRENCIA, [0, 2], expect.anything(), expect.any(Function));
    expect(resposta.checklistFeito).toEqual([0, 2]);
  });

  it("só leitura não marca", async () => {
    const { repositorio, service } = montar();
    await expect(service.salvarChecklist("financeiro", OCORRENCIA, [0], principal("leitura"))).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.salvarChecklist).not.toHaveBeenCalled();
  });

  it("a concluída não muda", async () => {
    const { repositorio, service } = montar(linha({ concluidaEm: new Date("2026-12-21T14:00:00Z") }));
    await expect(service.salvarChecklist("financeiro", OCORRENCIA, [0], principal("membro"))).rejects.toBeInstanceOf(EstadoInvalido);
    expect(repositorio.salvarChecklist).not.toHaveBeenCalled();
  });

  it("item que a tarefa não tem é recusado", async () => {
    const { repositorio, service } = montar();
    await expect(service.salvarChecklist("financeiro", OCORRENCIA, [3], principal("membro"))).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(repositorio.salvarChecklist).not.toHaveBeenCalled();
  });

  it("ocorrência de dia futuro ainda não aceita marcas", async () => {
    const { service } = montar(linha({ dia: new Date("2026-12-22T04:00:00Z") }));
    await expect(service.salvarChecklist("financeiro", OCORRENCIA, [0], principal("membro"))).rejects.toBeInstanceOf(EstadoInvalido);
  });
});

describe("a semana pedida na lista", () => {
  it("passou de 4 semanas à frente, recusa antes de gerar qualquer ocorrência", async () => {
    const { repositorio, service } = montar();
    await expect(service.listar("financeiro", { periodo: "hoje", semana: "2027-02-08" }, principal("membro"))).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(repositorio.lista).not.toHaveBeenCalled();
  });

  it("dentro do limite, a lista segue para o repositório", async () => {
    const { repositorio, service } = montar();
    await service.listar("financeiro", { periodo: "hoje", semana: "2027-01-12" }, principal("membro"));
    expect(repositorio.lista).toHaveBeenCalledOnce();
  });

  it("abrir a mesma semana duas vezes não gera nada de novo: o dia já gerado não volta", () => {
    const tarefa = { tipo: "recorrente" as const, regra: { recorrencia: "dia_util" as const }, dia: "2026-12-01", geradaAte: null as string | null, encerrada: false };
    const primeira = diasParaGerar(tarefa, "2026-12-27");
    expect(primeira.length).toBeGreaterThan(0);
    expect(diasParaGerar({ ...tarefa, geradaAte: "2026-12-27" }, "2026-12-27")).toEqual([]);
    // E a semana seguinte só gera os dias dela, uma vez.
    const proxima = diasParaGerar({ ...tarefa, geradaAte: "2026-12-27" }, "2027-01-03");
    expect(proxima).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(diasParaGerar({ ...tarefa, geradaAte: "2027-01-03" }, "2027-01-03")).toEqual([]);
  });
});
