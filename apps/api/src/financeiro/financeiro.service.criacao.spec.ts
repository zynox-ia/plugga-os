import type { CriarCobranca, CriarContaAPagar } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { FinanceiroService } from "./financeiro.service";
import type { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaFinanceiroRepository } from "./prisma-financeiro.repository";

/** O "Pago" do Novo lançamento no serviço: a despesa já paga é da Gerente e leva o comprovante; a receita paga é de quem recebe. */
const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
const principal = (nivel: "membro" | "gerente", telas: string[]): AuthPrincipal => ({ id: u(99), kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel, telas }] } }) as AuthPrincipal;
const GERENTE = principal("gerente", ["financeiro.pagar", "financeiro.receber"]);
const MEMBRO = principal("membro", ["financeiro.pagar", "financeiro.receber"]);
const PDF = { buffer: Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"), nomeOriginal: "comprovante.pdf" };

const despesa = (status?: "pendente" | "pago"): CriarContaAPagar => ({
  empresa: "waze", fornecedorId: u(1), contaCorrenteId: u(2), descricao: "Cabos", valor: "8940.00", vencimento: "2026-12-28", forma: "boleto", ...(status ? { status } : {}),
});
const receita = (status?: "pendente" | "pago", conta: string | null = u(2)): CriarCobranca => ({
  empresa: "plugga", clientId: u(3), competencia: "2026-12", categoriaId: u(4), descricao: "Gestão", valor: "1980.00", vencimento: "2027-01-10", ucIds: [], ...(conta ? { contaCorrenteId: conta } : {}), ...(status ? { status } : {}),
});

function montar() {
  const repositorio = { criarContaAPagar: vi.fn(async (_i: unknown, _p: unknown, n?: { id: string }) => n?.id ?? "x"), criarCobranca: vi.fn(async (_i: unknown, _p: unknown, n?: { id: string }) => n?.id ?? "x"), obter: vi.fn() };
  const armazenamento = { enviar: vi.fn(async () => undefined), excluir: vi.fn(async () => undefined) };
  const relogio = () => new Date("2026-12-21T14:00:00Z");
  const service = new FinanceiroService(repositorio as unknown as PrismaFinanceiroRepository, relogio, armazenamento as unknown as ArmazenamentoDeDocumentos, {} as NotasFiscaisService);
  vi.spyOn(service, "obter").mockResolvedValue({ id: "criado" } as never);
  return { repositorio, armazenamento, service };
}

describe("despesa criada já paga", () => {
  it("a Gerente com o comprovante grava: o repositório recebe o lançamento já liquidado e o comprovante guardado", async () => {
    const { repositorio, armazenamento, service } = montar();
    await service.criarContaAPagar(despesa("pago"), GERENTE, PDF);
    expect(armazenamento.enviar).toHaveBeenCalledOnce();
    const nascimento = (repositorio.criarContaAPagar.mock.calls[0] as unknown[])[2] as { jaLiquidado: boolean; comprovante: { chave: string; tipo: string } | null; id: string };
    expect(nascimento.jaLiquidado).toBe(true);
    expect(nascimento.comprovante).toMatchObject({ tipo: "application/pdf" });
    expect(nascimento.comprovante!.chave).toContain(`financeiro/lancamentos/${nascimento.id}/comprovante/`);
  });

  it("sem o comprovante, recusa antes de gravar qualquer coisa", async () => {
    const { repositorio, armazenamento, service } = montar();
    await expect(service.criarContaAPagar(despesa("pago"), GERENTE)).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(repositorio.criarContaAPagar).not.toHaveBeenCalled();
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("sem permissão (quem não aprova), recusa, mesmo com o comprovante", async () => {
    const { repositorio, armazenamento, service } = montar();
    await expect(service.criarContaAPagar(despesa("pago"), MEMBRO, PDF)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.criarContaAPagar).not.toHaveBeenCalled();
    expect(armazenamento.enviar).not.toHaveBeenCalled();
  });

  it("o comprovante que não é PDF nem imagem é recusado antes de gravar", async () => {
    const { repositorio, service } = montar();
    await expect(service.criarContaAPagar(despesa("pago"), GERENTE, { buffer: Buffer.from("texto qualquer"), nomeOriginal: "x.pdf" })).rejects.toBeInstanceOf(TipoNaoPermitido);
    expect(repositorio.criarContaAPagar).not.toHaveBeenCalled();
  });

  it("se a gravação falha, o comprovante guardado sai do armazenamento", async () => {
    const { repositorio, armazenamento, service } = montar();
    repositorio.criarContaAPagar.mockRejectedValueOnce(new Error("banco fora"));
    await expect(service.criarContaAPagar(despesa("pago"), GERENTE, PDF)).rejects.toThrow("banco fora");
    expect(armazenamento.excluir).toHaveBeenCalledOnce();
  });

  it("Pendente continua como era: qualquer membro cria, sem liquidar; o comprovante, se vier, vai junto", async () => {
    const { repositorio, service } = montar();
    await service.criarContaAPagar(despesa("pendente"), MEMBRO, PDF);
    await service.criarContaAPagar(despesa(), MEMBRO);
    const [primeira, segunda] = repositorio.criarContaAPagar.mock.calls.map((c) => (c as unknown[])[2] as { jaLiquidado: boolean; comprovante: unknown });
    expect(primeira).toMatchObject({ jaLiquidado: false });
    expect(primeira!.comprovante).not.toBeNull();
    expect(segunda).toMatchObject({ jaLiquidado: false, comprovante: null });
  });
});

describe("receita criada já paga", () => {
  it("quem registra recebimento grava, com a conta e sem comprovante", async () => {
    const { repositorio, service } = montar();
    await service.criarCobranca(receita("pago"), MEMBRO);
    expect((repositorio.criarCobranca.mock.calls[0] as unknown[])[2]).toMatchObject({ jaLiquidado: true, comprovante: null });
  });

  it("sem a conta onde entrou, recusa", async () => {
    const { repositorio, service } = montar();
    await expect(service.criarCobranca(receita("pago", null), MEMBRO)).rejects.toBeInstanceOf(RequisicaoInvalida);
    expect(repositorio.criarCobranca).not.toHaveBeenCalled();
  });

  it("sem permissão para registrar recebimento, recusa", async () => {
    const { repositorio, service } = montar();
    const soLe = principal("membro", ["financeiro.pagar"]);
    await expect(service.criarCobranca(receita("pago"), soLe)).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.criarCobranca).not.toHaveBeenCalled();
  });
});
