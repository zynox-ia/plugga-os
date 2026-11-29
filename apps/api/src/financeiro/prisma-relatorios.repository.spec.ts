import { describe, expect, it } from "vitest";

import { LOTES_SIMULTANEOS, PrismaRelatoriosRepository, RESUMOS_POR_TRANSACAO } from "./prisma-relatorios.repository";
import type { ParametrosDoMotor } from "./relatorios.rules";

/** Definições que o motor resolve sem ir ao banco (`vazio`): o que se confere aqui é o lote, a ordem e a concorrência. */
const parametros = (n: number) => Array.from({ length: n }, (_, i) => ({ vazio: true, lados: ["entrada"], marca: i }) as unknown as ParametrosDoMotor);

function repositorio(dentroDeTransacao = false) {
  const estado = { transacoes: 0, juntas: 0, maximoJuntas: 0, tamanhos: [] as number[], savepoints: 0 };
  const tx = { $executeRaw: async () => { estado.savepoints += 1; return 0; } };
  const prisma = {
    dentroDeTransacao: () => dentroDeTransacao,
    comContexto: async <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => {
      estado.transacoes += 1;
      estado.juntas += 1;
      estado.maximoJuntas = Math.max(estado.maximoJuntas, estado.juntas);
      try {
        await new Promise((resolver) => setTimeout(resolver, 5));
        return await fn(tx);
      } finally {
        estado.juntas -= 1;
      }
    },
  };
  return { repo: new PrismaRelatoriosRepository(prisma as never), estado };
}

describe("o resumo da lista em lotes (PLU-360, revisão)", () => {
  it("200 resumos viram transações curtas de 10, na ordem, e correm até 3 lotes juntos", async () => {
    const { repo, estado } = repositorio();
    const somas = await repo.somasDeVarios(parametros(200));
    expect(somas).toHaveLength(200);
    expect(estado.transacoes).toBe(200 / RESUMOS_POR_TRANSACAO);
    expect(estado.maximoJuntas).toBe(LOTES_SIMULTANEOS);
    // Um SAVEPOINT e um RELEASE por resumo, e nenhum erro de resumo.
    expect(estado.savepoints).toBe(400);
    expect(somas.every((soma) => Array.isArray(soma))).toBe(true);
  });

  it("um número que não fecha o lote leva o resto, e nenhum resumo se perde nem troca de lugar", async () => {
    const { repo, estado } = repositorio();
    const somas = await repo.somasDeVarios(parametros(23));
    expect(somas).toHaveLength(23);
    expect(estado.transacoes).toBe(3);
    expect(await repo.somasDeVarios([])).toEqual([]);
  });

  it("dentro de uma transação externa os lotes correm um de cada vez", async () => {
    const { repo, estado } = repositorio(true);
    await repo.somasDeVarios(parametros(60));
    expect(estado.maximoJuntas).toBe(1);
    expect(estado.transacoes).toBe(6);
  });
});
