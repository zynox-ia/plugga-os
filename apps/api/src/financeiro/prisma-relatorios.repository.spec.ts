import { PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { LOTES_SIMULTANEOS, PrismaRelatoriosRepository, RESUMOS_POR_TRANSACAO } from "./prisma-relatorios.repository";
import type { ParametrosDoMotor } from "./relatorios.rules";

/** Definições que o motor resolve sem ir ao banco (`vazio`): o que se confere aqui é o lote, a ordem e a concorrência. */
const parametros = (n: number) => Array.from({ length: n }, (_, i) => ({ vazio: true, lados: ["entrada"], marca: i }) as unknown as ParametrosDoMotor);

function repositorio(dentroDeTransacao = false, { rejeitaNaChamada = 0, demoraMs = 5 } = {}) {
  const estado = { transacoes: 0, juntas: 0, maximoJuntas: 0, tamanhos: [] as number[], savepoints: 0, prazos: [] as (number | undefined)[] };
  const tx = { $executeRaw: async () => { estado.savepoints += 1; return 0; } };
  const prisma = {
    dentroDeTransacao: () => dentroDeTransacao,
    comContexto: async <T>(fn: (t: typeof tx) => Promise<T>, opcoes?: { timeout?: number }): Promise<T> => {
      estado.transacoes += 1;
      estado.prazos.push(opcoes?.timeout);
      const minhaChamada = estado.transacoes;
      estado.juntas += 1;
      estado.maximoJuntas = Math.max(estado.maximoJuntas, estado.juntas);
      try {
        await new Promise((resolver) => setTimeout(resolver, demoraMs));
        // A transação deste lote se perde (conexão caída, prazo estourado): o lote todo rejeita.
        if (minhaChamada === rejeitaNaChamada) throw new Error("Transaction already closed");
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

  it("um lote que perde a transação ou a conexão vira erro só nos cards dele; os outros lotes seguem, na ordem", async () => {
    // Três lotes de 10, a segunda transação rejeita: os cards 10 a 19 viram erro, e os outros 20 voltam com as somas.
    const { repo, estado } = repositorio(false, { rejeitaNaChamada: 2 });
    const somas = await repo.somasDeVarios(parametros(30));
    expect(somas).toHaveLength(30);
    expect(estado.transacoes).toBe(3);
    expect(somas.map((soma) => (Array.isArray(soma) ? "soma" : "erro"))).toEqual([
      ...Array<string>(10).fill("soma"), ...Array<string>(10).fill("erro"), ...Array<string>(10).fill("soma"),
    ]);
    expect(somas[10]).toEqual({ erro: expect.stringMatching(/Não foi possível calcular o resumo/) });
  });

  it("o prazo é da lista toda: cada lote leva o que resta dele, e o lote que não começa a tempo vira erro sem ir ao banco", async () => {
    // 60 resumos = 6 lotes, 3 juntos; cada um leva 40 ms e o prazo total é de 20 ms: os 3 primeiros começam a tempo, os outros 3, não.
    const { repo, estado } = repositorio(false, { demoraMs: 40 });
    const somas = await repo.somasDeVarios(parametros(60), 20);
    expect(estado.transacoes).toBe(3);
    expect(estado.prazos.every((prazo) => prazo !== undefined && prazo > 0 && prazo <= 20)).toBe(true);
    expect(somas.map((soma) => (Array.isArray(soma) ? "soma" : "erro"))).toEqual([...Array<string>(30).fill("soma"), ...Array<string>(30).fill("erro")]);
  });

  it("sem o prazo informado, o da lista é o do contrato e cabe no tempo máximo da leitura da web (15 s)", async () => {
    const { repo, estado } = repositorio();
    await repo.somasDeVarios(parametros(10));
    expect(estado.prazos[0]).toBeGreaterThan(9_000);
    expect(estado.prazos[0]).toBeLessThanOrEqual(PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS);
    expect(PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS).toBeLessThan(15_000);
  });

  it("dentro de uma transação externa os lotes correm um de cada vez", async () => {
    const { repo, estado } = repositorio(true);
    await repo.somasDeVarios(parametros(60));
    expect(estado.maximoJuntas).toBe(1);
    expect(estado.transacoes).toBe(6);
  });
});
