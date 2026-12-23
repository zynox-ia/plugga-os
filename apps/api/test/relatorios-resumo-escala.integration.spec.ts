import { randomBytes, randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { definicaoDoRelatorioSchema, modelosDoRelatorio, PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS, type DefinicaoDoRelatorio, type ResumoDoRelatorio } from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaRelatoriosRepository } from "../src/financeiro/prisma-relatorios.repository.js";
import { RelatoriosService } from "../src/financeiro/relatorios.service.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { assertSafeTestDatabaseUrl } from "./safe-test-environment";

/**
 * O resumo da lista dos relatórios (PLU-360, revisão): até 200 definições resumidas, em lotes de 10 por transação (com
 * um SAVEPOINT cada) e até 3 lotes juntos. Antes, eram as 200 em série numa transação só, que a partir de ~20 mil
 * lançamentos encostava no tempo limite de 5 s da transação (medido: 4,6 a 5,0 s). Aqui o tempo é medido com 200
 * definições representativas (os oito modelos, períodos de um mês a dois anos, as três bases e filtros de lista) sobre um
 * volume de lançamentos de verdade, e o teste prova que a lista inteira volta, sem erro de resumo (um lote que passasse
 * do prazo total da lista, 10 s, viraria erro nos cards dele).
 *
 * NÃO roda no banco de teste compartilhado: dezenas de milhares de lançamentos empurram a numeração (um índice único por tipo e
 * número), travam as leituras das outras suítes e estouram o tempo delas. Por isso fica fora do `test:financeiro` e só roda em
 * banco descartável (plugga_<nome>_test que não seja o plugga_os_test), que se cria, migra e apaga à parte:
 *
 *     RUN_FINANCEIRO_ESCALA_TESTS=true DATABASE_URL=postgresql://…@127.0.0.1:55433/plugga_<nome>_test?schema=public  *     RELATORIOS_ESCALA_LANCAMENTOS=60000 pnpm --filter @plugga/api test:financeiro-escala
 *
 * O volume vem de RELATORIOS_ESCALA_LANCAMENTOS (padrão 20.000, metade entrada e metade saída, em 2031 e 2032).
 */
const HABILITADO = process.env.RUN_FINANCEIRO_ESCALA_TESTS === "true";
const PRAZO_MS = 600_000;
const LANCAMENTOS = Number(process.env.RELATORIOS_ESCALA_LANCAMENTOS ?? 20_000);
const AGORA = new Date("2032-12-15T15:00:00Z");
/** O tempo limite padrão de uma transação interativa do Prisma: o que cada lote de 10 resumos não pode alcançar (leva ~1 s). */
const TEMPO_LIMITE_PADRAO_DA_TRANSACAO_MS = 5_000;
const diaDeManaus = (dia: string) => new Date(`${dia}T04:00:00Z`);

describe.skipIf(!HABILITADO)("resumo de 200 relatórios sobre um volume real de lançamentos", () => {
  const prisma = new PrismaService();
  const servico = new RelatoriosService(new PrismaRelatoriosRepository(prisma), () => AGORA);
  const marca = `re-${randomUUID().slice(0, 8)}`;
  const sessao = randomBytes(32).toString("hex");
  const ids = { fornecedores: [] as string[], clientes: [] as string[], contas: [] as string[], obras: [] as string[], despesas: [] as string[], receitas: [] as string[] };

  beforeAll(async () => {
    assertSafeTestDatabaseUrl(process.env.DATABASE_URL!, process.env.CI === "true", process.env.PLUGGA_TEST_DB_PORT);
    if (new URL(process.env.DATABASE_URL!).pathname === "/plugga_os_test") throw new Error("O teste de escala só roda em banco descartável (plugga_<nome>_test), nunca no plugga_os_test compartilhado.");
    await prisma.$connect();
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const papelAdmin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const pessoa = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: marca, platformRoles: { create: { roleId: papelAdmin.id } } } });
    await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessao, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });

    for (let i = 0; i < 40; i++) ids.fornecedores.push((await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor ${i}`, categoria: "servico" } })).id);
    // Uma cobrança por cliente e por competência (índice único): clientes suficientes para as 24 competências de cada entrada.
    const clientes = Math.ceil(LANCAMENTOS / 2 / 24) + 1;
    await prisma.client.createMany({ data: Array.from({ length: clientes }, (_, i) => ({ name: `${marca} Cliente ${i}` })) });
    ids.clientes = (await prisma.client.findMany({ where: { name: { startsWith: marca } }, orderBy: { name: "asc" }, select: { id: true } })).map((c) => c.id);
    for (let i = 0; i < 6; i++) ids.contas.push((await prisma.contaCorrente.create({ data: { companyId: i === 5 ? "waze" : "plugga", nome: `${marca} conta ${i}` } })).id);
    for (let i = 0; i < 20; i++) ids.obras.push((await prisma.obra.create({ data: { companyId: i === 19 ? "waze" : "plugga", nome: `${marca} Projeto ${i}` } })).id);
    // 36 despesas em 6 grupos e 8 receitas em 2 grupos, as duas empresas: o plano de um Financeiro de verdade.
    const nivel = 10 + (parseInt(marca.slice(3), 16) % 80);
    for (let g = 0; g < 6; g++) {
      for (let c = 0; c < 6; c++) {
        ids.despesas.push((await prisma.categoriaFinanceira.create({
          data: { companyId: "plugga", codigo: `3.${nivel}${g}.${String(c + 1).padStart(2, "0")}`, nome: `${marca} Despesa ${g}.${c}`, tipo: "despesa", natureza: c === 5 ? "imposto" : "servico", grupoNome: `${marca} Grupo ${g}` },
        })).id);
      }
    }
    for (let g = 0; g < 2; g++) {
      for (let c = 0; c < 4; c++) {
        ids.receitas.push((await prisma.categoriaFinanceira.create({
          data: { companyId: "plugga", codigo: `6.${nivel}${g}.${String(c + 1).padStart(2, "0")}`, nome: `${marca} Receita ${g}.${c}`, tipo: "receita", natureza: "receita", grupoNome: `${marca} Grupo R${g}` },
        })).id);
      }
    }

    // (A conta e o projeto de cada lançamento são da mesma empresa dele: a Plugga; a conta 5 e o projeto 19 são da Waze, sem movimento.)
    // Os lançamentos, em lotes: metade saída paga (aprovada), metade entrada recebida, vencimentos espalhados em 24 meses.
    const dia = (n: number) => {
      const mes = n % 24;
      const ano = 2031 + Math.floor(mes / 12);
      const m = (mes % 12) + 1;
      return { vencimento: `${ano}-${String(m).padStart(2, "0")}-${String((n % 27) + 1).padStart(2, "0")}`, competencia: `${ano}-${String(m).padStart(2, "0")}` };
    };
    const competenciaDe = (k: number) => {
      const mes = k % 24;
      return `${2031 + Math.floor(mes / 12)}-${String((mes % 12) + 1).padStart(2, "0")}`;
    };
    for (let inicio = 0; inicio < LANCAMENTOS; inicio += 2_000) {
      const lote: Prisma.LancamentoCreateManyInput[] = [];
      for (let n = inicio; n < Math.min(inicio + 2_000, LANCAMENTOS); n++) {
        const { vencimento } = dia(n);
        const liquidado = diaDeManaus(vencimento);
        const valor = new Prisma.Decimal(((n * 37) % 90_000) / 100 + 10);
        const aberta = n % 7 === 0;
        if (n % 2 === 0) {
          lote.push({
            tipo: "saida", companyId: "plugga", fornecedorId: ids.fornecedores[n % 40]!, categoriaId: ids.despesas[n % ids.despesas.length]!, contaCorrenteId: ids.contas[n % 5]!,
            obraId: n % 3 === 0 ? ids.obras[n % 19]! : null, descricao: `${marca} saída ${n}`, valor, vencimento: diaDeManaus(vencimento), origem: "avulsa", aprovadoEm: AGORA,
            ...(aberta ? { etapa: "aprovada" as const } : { etapa: "paga" as const, forma: "pix" as const, pagoEm: liquidado, pagamentoRegistradoEm: AGORA }),
          });
        } else {
          lote.push({
            tipo: "entrada", companyId: "plugga", clientId: ids.clientes[Math.floor(n / 2 / 24)]!, categoriaId: ids.receitas[n % ids.receitas.length]!, contaCorrenteId: ids.contas[n % 5]!,
            obraId: n % 3 === 1 ? ids.obras[n % 19]! : null, descricao: `${marca} entrada ${n}`, valor, vencimento: diaDeManaus(vencimento), competencia: competenciaDe(Math.floor(n / 2)), origem: "cobranca_manual",
            ...(aberta ? { etapa: "gerada" as const } : { etapa: "recebida" as const, recebidoEm: liquidado, recebimentoRegistradoEm: AGORA, valorRecebido: valor }),
          });
        }
      }
      await prisma.lancamento.createMany({ data: lote });
    }
    // VACUUM (ANALYZE): sem ele, a primeira leitura das linhas recém-inseridas em massa grava as marcas de visibilidade e engasga (uma medição saiu 5x pior).
    await prisma.$executeRawUnsafe("VACUUM (ANALYZE) public.lancamentos");
  }, PRAZO_MS);

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
      await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
    }, { timeout: PRAZO_MS });
    await prisma.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.obra.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.contaCorrente.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: marca } } });
    await prisma.session.deleteMany({ where: { tokenHash: sessao } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  /** 200 definições que variam modelo, período, base e filtros, como as de uma equipe que usa a tela por um ano. */
  const duzentas = (): DefinicaoDoRelatorio[] => {
    const periodos = [{ atalho: "mes" }, { atalho: "anterior" }, { atalho: "trimestre" }, { atalho: "ano" }, { de: "2031-01-01", ate: "2032-12-31" }, { de: "2032-06-01", ate: "2032-08-31" }] as const;
    const bases = ["realizado", "vencimento", "competencia"] as const;
    return Array.from({ length: 200 }, (_, i) => {
      const modelo = modelosDoRelatorio[i % modelosDoRelatorio.length]!.id;
      const periodo = periodos[(i >> 3) % periodos.length]!;
      const filtros: Record<string, unknown> = {};
      const base = bases[(i >> 1) % 3]!;
      const campos = modelosDoRelatorio.find((m) => m.id === modelo)!.campos as readonly string[];
      if (campos.includes("base") && !["impostos", "fluxo", "abertas"].includes(modelo)) filtros.base = base;
      if (i % 4 === 0 && campos.includes("empresa")) filtros.empresa = ["plugga"];
      if (i % 5 === 0 && campos.includes("conta")) filtros.conta = [ids.contas[i % 5]!];
      if (i % 6 === 0 && campos.includes("projeto")) filtros.projeto = [ids.obras[i % 19]!, ids.obras[(i + 2) % 19]!];
      if (i % 9 === 0 && campos.includes("fornecedor") && modelo === "fornecedor") filtros.fornecedor = ids.fornecedores.slice(0, 5);
      if (i % 9 === 0 && campos.includes("cliente") && modelo === "cliente") filtros.cliente = ids.clientes.slice(0, 5);
      const doisAnos = "de" in periodo && periodo.de === "2031-01-01";
      if (modelo === "fluxo") filtros.janela = doisAnos ? "mes" : "semana";
      if (modelo === "comparativo" && doisAnos) return definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo: { atalho: "ano" } });
      return definicaoDoRelatorioSchema.parse({ modelo, filtros, periodo });
    });
  };

  it("200 definições representativas voltam resumidas, sem erro de resumo, dentro do prazo da lista, sem erro de lote", async () => {
    const definicoes = duzentas();
    expect(definicoes).toHaveLength(200);
    const [contagem] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM lancamentos WHERE descricao LIKE ${`${marca}%`}`;
    expect(contagem?.n).toBe(LANCAMENTOS);

    const tempos: number[] = [];
    for (let rodada = 0; rodada < 3; rodada++) {
      const inicio = performance.now();
      const resumos = await contextoBanco.run({ sessionHash: sessao, agentHash: undefined }, () => servico.resumir(definicoes, "2032-12-15"));
      tempos.push(Math.round(performance.now() - inicio));
      expect(resumos).toHaveLength(200);
      const erros = resumos.filter((r) => "erro" in r);
      expect(erros, JSON.stringify(erros.slice(0, 2))).toHaveLength(0);
      expect((resumos as readonly ResumoDoRelatorio[]).some((r) => r.entradas !== null && Number(r.entradas.total) > 0)).toBe(true);
    }
    // O tempo é da LISTA INTEIRA em cada rodada (20 lotes de 10, até 3 juntos), e não de uma transação. Cada lote tem a própria transação;
    // o prazo é absoluto (espera pelo pool + execução, de todos os lotes), e cada lote entra com o que resta dele.
    console.info(`[escala] ${LANCAMENTOS} lançamentos, 200 resumos (lotes de 10, até 3 juntos): lista inteira em ${tempos.join(" ms, ")} ms (prazo total da lista: ${PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS} ms; espera pelo pool e execução contam nele; padrão do Prisma sem prazo próprio: ${TEMPO_LIMITE_PADRAO_DA_TRANSACAO_MS} ms)`);
    // Não se afirma um tempo (a máquina de cada um é outra): o que quebra o teste é um card virar erro, por lote que perdeu a transação ou o prazo da lista.
  }, PRAZO_MS);
});
