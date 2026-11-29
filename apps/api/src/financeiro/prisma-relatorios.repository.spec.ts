import { PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS } from "@plugga/shared";
import { describe, expect, it } from "vitest";

import { FOLGA_DO_COMMIT_MS, LOTES_SIMULTANEOS, PrismaRelatoriosRepository, RESUMOS_POR_TRANSACAO } from "./prisma-relatorios.repository";
import type { ParametrosDoMotor } from "./relatorios.rules";

/** Definições que o motor resolve sem ir ao banco (`vazio`): o que se confere aqui é o lote, a ordem e a concorrência. */
const parametros = (n: number) => Array.from({ length: n }, (_, i) => ({ vazio: true, lados: ["entrada"], marca: i }) as unknown as ParametrosDoMotor);

type OpcoesDoMock = { rejeitaNaChamada?: number; demoraMs?: number; esperaDoPoolMs?: (chamada: number) => number; demoraDoResumoMs?: number };

function repositorio(dentroDeTransacao = false, { rejeitaNaChamada = 0, demoraMs = 5, esperaDoPoolMs, demoraDoResumoMs = 0 }: OpcoesDoMock = {}) {
  const estado = {
    transacoes: 0, juntas: 0, maximoJuntas: 0, tamanhos: [] as number[], savepoints: 0,
    /** O `maxWait` e o `timeout` com que cada transação foi pedida. */
    esperas: [] as (number | undefined)[], tempos: [] as (number | undefined)[],
    /** Os `statement_timeout` que os resumos pediram (o último de cada lote, `0`, devolve o comando livre para o commit). */
    comandos: [] as string[], resumosExecutados: 0,
  };
  const tx = {
    $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const texto = partes.join("?");
      if (texto.includes("statement_timeout")) estado.comandos.push(valores.length > 0 ? String(valores[0]) : "0");
      else estado.savepoints += 1;
      if (texto.startsWith("SAVEPOINT")) {
        estado.resumosExecutados += 1;
        if (demoraDoResumoMs > 0) await new Promise((resolver) => setTimeout(resolver, demoraDoResumoMs));
      }
      return 0;
    },
  };
  const prisma = {
    dentroDeTransacao: () => dentroDeTransacao,
    comContexto: async <T>(fn: (t: typeof tx) => Promise<T>, opcoes?: { timeout?: number; maxWait?: number }): Promise<T> => {
      estado.transacoes += 1;
      estado.esperas.push(opcoes?.maxWait);
      estado.tempos.push(opcoes?.timeout);
      const minhaChamada = estado.transacoes;
      // A fila do pool: quem espera mais do que o `maxWait` desiste, como o Prisma ("Unable to start a transaction in the given time").
      const espera = esperaDoPoolMs?.(minhaChamada) ?? 0;
      if (espera > 0) {
        const tolerado = opcoes?.maxWait ?? 10_000;
        await new Promise((resolver) => setTimeout(resolver, Math.min(espera, tolerado)));
        if (espera > tolerado) throw new Error("Unable to start a transaction in the given time.");
      }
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
    // E o statement_timeout de cada resumo, mais o que o devolve livre para o commit, em cada lote.
    expect(estado.comandos).toHaveLength(200 + 200 / RESUMOS_POR_TRANSACAO);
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

  it("o prazo é da lista toda: o lote que não começa a tempo vira erro sem ir ao banco", async () => {
    // 60 resumos = 6 lotes, 3 juntos; o pool segura os 3 primeiros por 160 ms de um prazo de 200 ms: eles entram sem tempo para
    // nenhum resumo, e os outros 3 lotes nem pedem transação (restam menos que o mínimo).
    const { repo, estado } = repositorio(false, { demoraMs: 0, esperaDoPoolMs: (chamada) => (chamada <= 3 ? 160 : 0) });
    const somas = await repo.somasDeVarios(parametros(60), 200);
    expect(estado.transacoes).toBe(3);
    expect(estado.resumosExecutados).toBe(0);
    expect(estado.esperas.every((prazo) => prazo !== undefined && prazo > 0 && prazo <= 200)).toBe(true);
    expect(somas).toHaveLength(60);
    expect(somas.every((soma) => !Array.isArray(soma) && "erro" in soma)).toBe(true);
  });

  it("sem o prazo informado, o da lista é o do contrato e cabe no tempo máximo da leitura da web (15 s)", async () => {
    const { repo, estado } = repositorio();
    await repo.somasDeVarios(parametros(10));
    expect(estado.esperas[0]).toBeGreaterThan(9_000);
    expect(estado.esperas[0]).toBeLessThanOrEqual(PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS);
    expect(PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS).toBeLessThan(15_000);
  });

  it("dentro de uma transação externa os lotes correm um de cada vez", async () => {
    const { repo, estado } = repositorio(true);
    await repo.somasDeVarios(parametros(60));
    expect(estado.maximoJuntas).toBe(1);
    expect(estado.transacoes).toBe(6);
  });

  it("o prazo é absoluto: a espera pelo pool e a execução dos resumos contam no mesmo prazo, e a resposta sai com o que terminou", async () => {
    // 1 lote de 10 resumos de 25 ms cada (250 ms de execução); o pool segura o lote por 150 ms e o prazo total é de 300 ms:
    // sobram ~150 ms para os resumos, uns 5 cabem e os outros viram erro. Sem o prazo único, o lote rodava os 250 ms depois da espera.
    const { repo, estado } = repositorio(false, { demoraMs: 0, esperaDoPoolMs: () => 150, demoraDoResumoMs: 25 });
    const inicio = Date.now();
    const somas = await repo.somasDeVarios(parametros(10), 300);
    const gasto = Date.now() - inicio;
    const feitos = somas.filter((soma) => Array.isArray(soma)).length;
    expect(feitos).toBeGreaterThan(0);
    expect(feitos).toBeLessThan(10);
    expect(somas.slice(0, feitos).every((soma) => Array.isArray(soma))).toBe(true);
    expect(somas.slice(feitos).every((soma) => !Array.isArray(soma) && "erro" in soma)).toBe(true);
    // Terminou no prazo (com a folga do timer), e não em 150 + 250 ms.
    expect(gasto).toBeLessThan(300 + 100);
    expect(estado.resumosExecutados).toBe(feitos);
    // O maxWait é o que resta do prazo, e o statement_timeout de cada resumo é o que resta quando ele começa: decrescente, até o prazo.
    expect(estado.esperas[0]).toBeLessThanOrEqual(300);
    const limites = estado.comandos.slice(0, -1).map(Number);
    expect(limites).toHaveLength(feitos);
    expect(limites.every((ms, i) => ms <= 300 - 150 + 20 && (i === 0 || ms <= limites[i - 1]!))).toBe(true);
    expect(estado.comandos.at(-1)).toBe("0");
  });

  it("o lote que espera mais no pool do que resta do prazo desiste (maxWait) e vira erro só nos cards dele", async () => {
    // O 2º lote espera 5 s numa fila de pool; o prazo da lista é de 400 ms e o maxWait dele é o que resta: desiste dentro do prazo.
    const { repo, estado } = repositorio(false, { demoraMs: 0, esperaDoPoolMs: (chamada) => (chamada === 2 ? 5_000 : 0) });
    const inicio = Date.now();
    const somas = await repo.somasDeVarios(parametros(30), 400);
    expect(Date.now() - inicio).toBeLessThan(400 + 100);
    expect(somas.map((soma) => (Array.isArray(soma) ? "soma" : "erro"))).toEqual([
      ...Array<string>(10).fill("soma"), ...Array<string>(10).fill("erro"), ...Array<string>(10).fill("soma"),
    ]);
    expect(estado.esperas[1]).toBeLessThanOrEqual(400);
  });

  it("um lote que entra perto do prazo não roda os resumos que não cabem: sai tudo como erro, sem ir ao banco", async () => {
    // O pool segura o lote por 280 ms de um prazo de 300 ms: restam menos que o mínimo por resumo (50 ms).
    const { repo, estado } = repositorio(false, { demoraMs: 0, esperaDoPoolMs: () => 280, demoraDoResumoMs: 25 });
    const somas = await repo.somasDeVarios(parametros(10), 300);
    expect(somas.every((soma) => !Array.isArray(soma) && "erro" in soma)).toBe(true);
    expect(estado.resumosExecutados).toBe(0);
  });

  it("o timeout da transação é só a rede de segurança: passa do prazo pela folga do commit", async () => {
    const { repo, estado } = repositorio();
    await repo.somasDeVarios(parametros(10), 5_000);
    expect(estado.esperas[0]).toBeLessThanOrEqual(5_000);
    expect(estado.tempos[0]).toBe(estado.esperas[0]! + FOLGA_DO_COMMIT_MS);
  });

  it("dentro de uma transação externa não há opções nem statement_timeout (pertencem a ela), mas o prazo corta os resumos", async () => {
    const { repo, estado } = repositorio(true, { demoraMs: 0, demoraDoResumoMs: 30 });
    const somas = await repo.somasDeVarios(parametros(10), 120);
    expect(estado.esperas[0]).toBeUndefined();
    expect(estado.comandos).toEqual([]);
    const feitos = somas.filter((soma) => Array.isArray(soma)).length;
    expect(feitos).toBeGreaterThan(0);
    expect(feitos).toBeLessThan(10);
  });
});
