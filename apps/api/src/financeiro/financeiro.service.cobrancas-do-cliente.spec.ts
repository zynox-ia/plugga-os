import type { Tela } from "@plugga/shared";
import { describe, expect, it, vi } from "vitest";

import { AcessoNegado } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import type { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { FinanceiroService } from "./financeiro.service";
import type { NotasFiscaisService } from "./notas-fiscais.service";
import type { PrismaFinanceiroRepository } from "./prisma-financeiro.repository";

/** Cobranças do cliente para a ficha do CRM: leitura de entradas, de quem tem Contas a receber. */
const CLIENTE = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const principal = (telas: Tela[]): AuthPrincipal => ({ id: "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] } });
const AGORA = new Date("2026-11-24T02:00:00.000Z"); // 23/11 22:00 em Manaus

function montar(linhas: Array<{ valor: string; vencimento: Date }>) {
  const repositorio = { cobrancasDoCliente: vi.fn(async () => linhas) };
  const service = new FinanceiroService(repositorio as unknown as PrismaFinanceiroRepository, () => AGORA, {} as ArmazenamentoDeDocumentos, {} as NotasFiscaisService);
  return { repositorio, service };
}

describe("FinanceiroService.cobrancasDoCliente", () => {
  it("devolve o valor em aberto e as vencidas do cliente pedido", async () => {
    const { repositorio, service } = montar([
      { valor: "1200.00", vencimento: new Date("2026-11-10T04:00:00.000Z") },
      { valor: "800.50", vencimento: new Date("2026-12-10T04:00:00.000Z") },
    ]);
    const resposta = await service.cobrancasDoCliente(CLIENTE, principal(["financeiro.receber"]));
    expect(repositorio.cobrancasDoCliente).toHaveBeenCalledWith(CLIENTE);
    expect(resposta).toEqual({ emAberto: { valor: "2000.50", quantidade: 2 }, vencidas: { valor: "1200.00", quantidade: 1 } });
  });

  it("quem só tem Contas a pagar não lê cobranças, e o banco nem é consultado", async () => {
    const { repositorio, service } = montar([]);
    await expect(service.cobrancasDoCliente(CLIENTE, principal(["financeiro.pagar"]))).rejects.toBeInstanceOf(AcessoNegado);
    expect(repositorio.cobrancasDoCliente).not.toHaveBeenCalled();
  });
});
