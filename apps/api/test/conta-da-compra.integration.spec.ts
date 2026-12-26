import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { ExecutionContext } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard } from "@nestjs/throttler";
import { acaoDoPedidoSchema, criarPedidoDeCompraSchema, definicaoDoRelatorioSchema, editarPedidoDeCompraSchema, listarLancamentosQuerySchema } from "@plugga/shared";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { FiltroGlobalDeExcecoes } from "../src/common/errors/filtro-global.js";
import { ComprasService } from "../src/compras/compras.service.js";
import { situacaoFinanceira } from "../src/compras/pagamento-da-compra.js";
import { PrismaComprasRepository } from "../src/compras/prisma-compras.repository.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { ContextoBancoInterceptor } from "../src/core/auth/contexto-banco.interceptor.js";
import { OriginCheckGuard } from "../src/core/auth/origin-check.guard.js";
import { SessionAuthGuard } from "../src/core/auth/session-auth.guard.js";
import { MovimentosDeEstoque } from "../src/estoque/movimentos-de-estoque.js";
import { CentroDeCustoService } from "../src/financeiro/centro-de-custo.service.js";
import { FinanceiroController } from "../src/financeiro/financeiro.controller.js";
import { papelNoFinanceiro } from "../src/financeiro/financeiro.rules.js";
import { FinanceiroService } from "../src/financeiro/financeiro.service.js";
import { PrismaCadastrosDoFinanceiroRepository } from "../src/financeiro/prisma-cadastros-do-financeiro.repository.js";
import { PrismaCentroDeCustoRepository } from "../src/financeiro/prisma-centro-de-custo.repository.js";
import { PrismaContaDaCompraRepository } from "../src/financeiro/prisma-conta-da-compra.repository.js";
import { PrismaFinanceiroRepository } from "../src/financeiro/prisma-financeiro.repository.js";
import { PrismaRelatoriosRepository } from "../src/financeiro/prisma-relatorios.repository.js";
import { RelatoriosService } from "../src/financeiro/relatorios.service.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

import { entregaCompleta, limparRecebimentos } from "./pagamento-do-pedido.js";

/**
 * W3 (PLU-341), fatia (a), contra o Postgres: a aprovação do pedido de compra cria a
 * conta a pagar no Financeiro, pela função do banco, mesmo para quem só tem Compras;
 * a ficha de Compras vê a conta e a do Financeiro vê o pedido.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;
// Segunda, 23/11/2026, 10:00 em Manaus.
const AGORA = new Date("2026-11-23T14:00:00Z");

describe.skipIf(!HABILITADO)("conta a pagar do pedido de compra aprovado", () => {
  const prisma = new PrismaService();
  const auditoria = new AuditAppender();
  const contaDaCompra = new PrismaContaDaCompraRepository(auditoria);
  // `comConta` falso é o pedido de antes do Financeiro: o repositório de Compras sem o da conta a pagar (o padrão dele nos testes).
  const compras = (comConta: boolean) => new PrismaComprasRepository(prisma, auditoria, new MovimentosDeEstoque(auditoria), comConta ? contaDaCompra : undefined);
  const financeiro = new PrismaFinanceiroRepository(prisma, auditoria);
  const papel = papelNoFinanceiro({ plataforma: "admin", departamentos: [] });
  const marca = `w3-${randomUUID().slice(0, 8)}`;
  const sessoes = { gerente: randomBytes(32).toString("hex"), admin: randomBytes(32).toString("hex"), comprador: randomBytes(32).toString("hex"), outro: randomBytes(32).toString("hex"), soCentro: randomBytes(32).toString("hex"), contasAPagar: randomBytes(32).toString("hex") };
  const pessoas = {} as Record<keyof typeof sessoes, AuthPrincipal>;
  let fornecedorId: string;
  const como = <T>(quem: keyof typeof sessoes, fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessoes[quem], agentHash: undefined }, fazer);
  const comoRuntime = <T>(quem: keyof typeof sessoes, fazer: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
    await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${sessoes[quem]}, true)`;
    return fazer(tx);
  });

  /** Leva um pedido até a aprovação, por quem, com a conta a pagar nascendo na aprovação (`comConta`) ou sem ela (o pedido de antes do Financeiro); com projeto (obra) se passar `obraId`. */
  const aprovado = async (quem: keyof typeof sessoes, comConta: boolean, obraId?: string, antesDeAprovar?: (pedidoId: string) => Promise<unknown>) => {
    const repositorio = compras(comConta);
    const acao = (id: string, dados: unknown) => como(quem, () => repositorio.executarAcao(id, acaoDoPedidoSchema.parse(dados), pessoas[quem], AGORA));
    const id = await como(quem, () => repositorio.criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} cabos`, ...(obraId ? { destino: "obra", obraId } : { destino: "interno" }), itens: [{ descricao: "Cabo", quantidade: "10" }], prazoEntregaDesejado: "2026-12-10",
    }), pessoas[quem], AGORA));
    await acao(id, { acao: "iniciar_analise" });
    await acao(id, { acao: "decidir_estoque", origem: "aquisicao" });
    const cotacao = await como(quem, () => repositorio.registrarCotacao(id, { fornecedorId, valor: "100.00", valorFrete: "10.00", prazoEntregaDias: null },
      { chave: `${marca}/${randomUUID()}`, nome: "orcamento.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas[quem]));
    await acao(id, { acao: "selecionar_cotacao", cotacaoId: cotacao });
    await acao(id, { acao: "enviar_para_aprovacao" });
    await antesDeAprovar?.(id);
    await acao(id, { acao: "aprovar" });
    return id;
  };

  const cancelar = (id: string, quem: keyof typeof sessoes, comConta: boolean, motivo = "Compra desistida") =>
    como(quem, () => compras(comConta).executarAcao(id, acaoDoPedidoSchema.parse({ acao: "cancelar", motivo }), pessoas[quem], AGORA));
  let contaCorrenteId: string;
  const obras = { a: "", b: "" };

  beforeAll(async () => {
    await prisma.$connect();
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const admin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const quem of Object.keys(sessoes) as (keyof typeof sessoes)[]) {
      const pessoa = await prisma.user.create({
        data: { email: `${marca}-${quem}@teste.local`, name: `${marca} ${quem}`, ...(quem === "admin" ? { platformRoles: { create: { roleId: admin.id } } } : {}) },
      });
      // O comprador só tem Compras (não lê o Financeiro); o outro só tem Estoque.
      if (quem === "comprador") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: "suprimentos", nivel: "gerente", telas: ["suprimentos.compras"] } });
      if (quem === "outro") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: "suprimentos", nivel: "membro", telas: ["suprimentos.estoque"] } });
      // Quem tem só o Centro de custo lê o custo dos projetos, não as contas a pagar; quem tem Contas a pagar lê as contas.
      if (quem === "soCentro") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: "membro", telas: ["financeiro.centro-de-custo"] } });
      if (quem === "gerente" || quem === "contasAPagar") await prisma.userDepartamento.create({ data: { userId: pessoa.id, departamento: "financeiro", nivel: quem === "gerente" ? "gerente" : "membro", telas: ["financeiro.pagar"] } });
      await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessoes[quem], expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
      pessoas[quem] = { id: pessoa.id, kind: "user", acesso: { plataforma: quem === "admin" ? "admin" : null, departamentos: [] } } as AuthPrincipal;
    }
    for (const quem of ["gerente", "contasAPagar"] as const) {
      pessoas[quem] = { ...pessoas[quem], acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: quem === "gerente" ? "gerente" : "membro", telas: ["financeiro.pagar"] }] } };
    }
    fornecedorId = (await prisma.fornecedor.create({ data: { nome: `${marca} fornecedor`, categoria: "servico" } })).id;
    contaCorrenteId = (await prisma.contaCorrente.create({ data: { companyId: "plugga", nome: `${marca} conta` } })).id;
    obras.a = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} projeto A` } })).id;
    obras.b = (await prisma.obra.create({ data: { companyId: "plugga", nome: `${marca} projeto B` } })).id;
  }, PRAZO_MS);

  afterAll(async () => {
    const ids = (await prisma.pedidoDeCompra.findMany({ where: { titulo: { startsWith: marca } }, select: { id: true } })).map((p) => p.id);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await limparRecebimentos(tx, ids);
      await tx.comprovanteDePagamento.deleteMany({ where: { pedidoId: { in: ids } } });
      await tx.omieEnvio.deleteMany({ where: { lancamento: { pedidoDeCompraId: { in: ids } } } });
      await tx.anexoDeLancamento.deleteMany({ where: { lancamento: { pedidoDeCompraId: { in: ids } } } });
      await tx.historicoDeLancamento.deleteMany({ where: { lancamento: { pedidoDeCompraId: { in: ids } } } });
      await tx.lancamento.deleteMany({ where: { pedidoDeCompraId: { in: ids } } });
      await tx.movimentacaoDeEstoque.deleteMany({ where: { pedidoId: { in: ids } } });
      await tx.reservaDeEstoque.deleteMany({ where: { pedidoId: { in: ids } } });
      await tx.itemDeEstoque.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.pedidoDeCompra.updateMany({ where: { id: { in: ids } }, data: { cotacaoSelecionadaId: null } });
      await tx.cotacaoDeCompra.deleteMany({ where: { pedidoId: { in: ids } } });
      await tx.pedidoDeCompra.deleteMany({ where: { id: { in: ids } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
    });
    await prisma.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.contaCorrente.deleteMany({ where: { nome: { startsWith: marca } } });
    await prisma.session.deleteMany({ where: { tokenHash: { in: Object.values(sessoes) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  async function prepararPagamento(obraId?: string) {
    return prepararContaAprovada(await aprovado("admin", true, obraId));
  }

  async function prepararContaAprovada(id: string) {
    const conta = await prisma.lancamento.update({ where: { pedidoDeCompraId: id }, data: { forma: "boleto", contaCorrenteId } });
    const arquivo = () => ({ chave: `${marca}/${randomUUID()}`, nome: "pix.pdf", tamanho: 10, tipo: "application/pdf" });
    await como("admin", () => financeiro.registrarAnexo(conta.id, "comprovante", arquivo(), pessoas.admin, papel, AGORA));
    const anexo = await prisma.anexoDeLancamento.findFirstOrThrow({ where: { lancamentoId: conta.id } });
    const repositorio = compras(true);
    const comprovanteId = await como("admin", () => repositorio.registrarComprovante(id, arquivo(), pessoas.admin, AGORA));
    const dados = { acao: "registrar_pagamento", forma: "pix", contaCorrenteId, pagoEm: "2026-11-23", valorEsperado: "110.00", comprovanteId, anexoFinanceiroEsperado: anexo.id };
    const agir = async (acao: unknown) => como("admin", () => repositorio.executarAcao(id, acaoDoPedidoSchema.parse(acao), pessoas.admin, AGORA));
    const pagar = (mudancas = {}) => agir({ ...dados, ...mudancas });
    const individual = () => como("admin", () => financeiro.executarAcao(conta.id, { acao: "registrar_pagamento", forma: "boleto", contaCorrenteId, pagoEm: dados.pagoEm }, pessoas.admin, papel, AGORA));
    const lote = () => como("admin", () => financeiro.executarLote({ acao: "registrar_pagamento", ids: [conta.id], pagoEm: dados.pagoEm }, pessoas.admin, papel, AGORA));
    return { id, conta, agir, pagar, individual, lote, anexo, dados };
  }

  // O primeiro termina o executor mas segura o commit. Liberar só ao observar a segunda conexão realmente bloqueada.
  async function disputar(primeira: () => Promise<unknown>, segunda: () => Promise<unknown>) {
    const semTransacao = AsyncLocalStorage.bind((executar: () => Promise<unknown>) => executar());
    let concorrente!: Promise<PromiseSettledResult<unknown>[]>;
    await como("admin", () => prisma.comContexto(async (tx) => {
      await primeira();
      const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      concorrente = Promise.allSettled([semTransacao(segunda)]);
      const limite = Date.now() + 4000;
      while (Date.now() < limite) {
        const bloqueios = await tx.$queryRaw`SELECT pid FROM pg_locks WHERE NOT granted AND ${backend!.pid}::int = ANY(pg_blocking_pids(pid))`;
        if (Array.isArray(bloqueios) && bloqueios.length) return;
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error("A segunda conexão não esperou a primeira");
    }, { timeout: 10000 }));
    return (await concorrente)[0]!;
  }

  for (const tipo of ["individual", "lote", "duplo", "cancelamento"] as const) {
    for (const inversa of [false, true]) {
      it(`Compras × ${tipo}, ${inversa ? "outra operação" : "Compras"} primeiro`, async () => {
        const p = await prepararPagamento();
        const outra = tipo === "cancelamento" ? () => cancelar(p.id, "admin", true)
          : tipo === "duplo" ? () => p.pagar({ forma: "transferencia" }) : p[tipo];
        const resultado = inversa ? await disputar(outra, p.pagar) : await disputar(p.pagar, outra);
        if (tipo === "lote" && !inversa) expect(resultado).toMatchObject({ status: "fulfilled", value: { falharam: 1 } });
        else expect(resultado.status).toBe(tipo === "duplo" || (tipo === "cancelamento" ? inversa : !inversa) ? "rejected" : "fulfilled");
        const cancelouAntes = tipo === "cancelamento" && inversa;
        const conta = await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } });
        expect(conta.etapa).toBe(cancelouAntes ? "aprovada" : "paga");
        expect(Boolean(conta.canceladoEm)).toBe(cancelouAntes);
        if (!cancelouAntes) expect(conta.forma).toBe(!inversa ? "pix" : tipo === "duplo" ? "transferencia" : "boleto");
        expect(await prisma.eventLog.count({ where: { entityId: conta.id, eventName: "financeiro.lancamento.pago" } })).toBe(cancelouAntes ? 0 : 1);
        expect(await prisma.pedidoDeCompraEtapa.count({ where: { pedidoId: p.id, etapa: "retirada" } })).toBe(cancelouAntes ? 0 : 1);
        const atuais = await prisma.anexoDeLancamento.findMany({ where: { lancamentoId: conta.id, substituidoEm: null } });
        expect(atuais).toHaveLength(1);
        expect(atuais[0]!.id === p.anexo.id).toBe(inversa && tipo !== "duplo");
      }, PRAZO_MS);
    }
  }

  const quitada = (id: string, quem: keyof typeof sessoes) => comoRuntime(quem, async (tx) =>
    (await tx.$queryRaw<{ ok: boolean | null }[]>`SELECT plugga_security.compra_quitada_para_retirada(${id}::uuid) AS ok`)[0]!.ok);

  for (const inativarAntes of [true, false]) {
    it(`membro do Financeiro × banco: ${inativarAntes ? "inativação" : "baixa"} primeiro`, async () => {
      const p = await prepararPagamento();
      const banco = await prisma.contaCorrente.create({ data: { nome: marca + randomUUID(), companyId: "plugga" } });
      const cadastro = new PrismaCadastrosDoFinanceiroRepository(prisma, auditoria);
      const inativar = () => como("admin", () => cadastro.editarConta(banco.id, { ativa: false }, pessoas.admin));
      const membro: AuthPrincipal = { ...pessoas.contasAPagar, acesso: { plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] } };
      const pagar = () => como("admin", () => prisma.comContexto(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
        await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${sessoes.contasAPagar}, true)`;
        await compras(true).executarAcao(p.id, acaoDoPedidoSchema.parse({ ...p.dados, contaCorrenteId: banco.id }), membro, AGORA);
      }));
      const resultado = inativarAntes ? await disputar(inativar, pagar) : await disputar(pagar, inativar);
      if (inativarAntes) expect(resultado).toMatchObject({ status: "rejected", reason: { message: expect.stringMatching(/inativa/) } });
      else expect(resultado.status).toBe("fulfilled");
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).etapa).toBe(inativarAntes ? "aprovada" : "paga");
    }, PRAZO_MS);
  }

  it("falha depois da baixa desfaz também anexo, evento e passagem", async () => {
    const p = await prepararPagamento();
    await expect(como("admin", () => prisma.comContexto(async () => {
      await p.pagar();
      throw new Error("falha simulada");
    }))).rejects.toThrow("falha simulada");
    expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).etapa).toBe("aprovada");
    expect(await prisma.anexoDeLancamento.count({ where: { lancamentoId: p.conta.id } })).toBe(1);
    expect(await prisma.eventLog.count({ where: { entityId: p.conta.id, eventName: "financeiro.lancamento.pago" } })).toBe(0);
    expect(await prisma.pedidoDeCompraEtapa.count({ where: { pedidoId: p.id, etapa: "retirada" } })).toBe(0);
  }, PRAZO_MS);

  for (const tipo of ["outra parcial", "cancelamento", "entrada manual", "reenvio"] as const) {
    for (const inversa of [false, true]) {
      it(`parcial × ${tipo}, ${inversa ? "outra operação" : "parcial"} primeiro`, async () => {
        const p = await prepararPagamento();
        await p.pagar();
        const dados = await entregaCompleta(prisma, p.id);
        dados.linhas[0]!.quantidade = "4";
        const acao = { acao: "confirmar_recebimento", ...dados, recebidoEm: "2026-11-23", valorFaturado: "110.00" };
        const item = await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: randomUUID().slice(0, 8).toUpperCase(), nome: marca + randomUUID(), categoria: "outros", unidade: "un" } });
        await prisma.itemDePedido.updateMany({ where: { pedidoId: p.id }, data: { itemDeEstoqueId: item.id, unidade: "un" } });
        const parcial = () => p.agir(acao);
        const outra = tipo === "outra parcial" ? () => p.agir({ ...acao, operacaoId: randomUUID() })
          : tipo === "cancelamento" ? () => cancelar(p.id, "admin", true)
          : tipo === "entrada manual" ? () => como("admin", () => prisma.comContexto((tx) => new MovimentosDeEstoque(auditoria).aplicar(tx, {
              itemId: item.id, movimento: { tipo: "entrada", quantidade: new Prisma.Decimal(8), custoUnitario: new Prisma.Decimal(1) },
              data: AGORA, vinculo: { origem: "compra", pedidoId: p.id }, exigirAtivo: true, observacao: null,
            }, pessoas.admin, AGORA))) : parcial;
        const resultado = inversa ? await disputar(outra, parcial) : await disputar(parcial, outra);
        expect(resultado.status).toBe(tipo === "reenvio" || (tipo === "cancelamento" && !inversa) ? "fulfilled" : "rejected");
        const quantidade = inversa && (tipo === "cancelamento" || tipo === "entrada manual") ? 0 : 1;
        expect(await prisma.recebimentoDoPedido.count({ where: { pedidoId: p.id } })).toBe(quantidade);
        expect(await prisma.notaDoPedido.count({ where: { pedidoId: p.id } })).toBe(quantidade);
        expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id } })).etapa).toBe("retirada");
        expect((await prisma.itemDeEstoque.findUniqueOrThrow({ where: { id: item.id } })).emEstoque.toString()).toBe(inversa && tipo === "entrada manual" ? "8" : "0");
        if (tipo === "entrada manual" && inversa) {
          await p.agir({ ...acao, linhas: [{ ...dados.linhas[0], aproveitada: "4" }] });
          expect(await prisma.movimentacaoDeEstoque.count({ where: { pedidoId: p.id } })).toBe(1);
        }
      }, PRAZO_MS);
    }
  }

  it("conclui pedido antigo sem marcador, com duas notas mesmo de valor igual, e mantém o maior dia", async () => {
    const p = await prepararPagamento();
    await p.pagar();
    await prisma.pedidoDeCompra.update({ where: { id: p.id }, data: { baixaConfirmadaEm: null } });
    const dados = await entregaCompleta(prisma, p.id);
    dados.linhas[0]!.quantidade = "5";
    const acao = { ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-24", valorFaturado: "55.00" };
    const operar = (entrada: unknown) => como("comprador", () => compras(true).executarAcao(p.id, acaoDoPedidoSchema.parse(entrada), pessoas.comprador, new Date("2026-11-24T14:00:00Z")));
    await operar(acao);
    const segunda = { ...acao, operacaoId: randomUUID(), versao: 1, recebidoEm: "2026-11-23" };
    await expect(operar({ ...segunda, notaId: randomUUID(), valorFaturado: undefined })).rejects.toThrow(/nota deste pedido/);
    await operar(segunda);
    const pedido = await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id }, include: { notas: true } });
    expect(pedido.etapa).toBe("concluido");
    expect(pedido.valorFaturado?.toFixed(2)).toBe("110.00");
    expect(pedido.recebidoEm?.toISOString().slice(0, 10)).toBe("2026-11-24");
    expect(pedido.notas).toHaveLength(2);
  }, PRAZO_MS);

  it("não repete linha, não mistura pedidos e só reutiliza o arquivo no pedido de origem", async () => {
    const p = await prepararPagamento();
    const outro = await prepararPagamento();
    await p.pagar();
    const dados = await entregaCompleta(prisma, p.id);
    const linha = { ...dados.linhas[0]!, quantidade: "2" };
    const acao = { ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "110.00", linhas: [linha] };
    await expect(p.agir({ ...acao, linhas: [linha, { ...linha, itemDoPedidoId: linha.itemDoPedidoId.toUpperCase() }] })).rejects.toThrow(/itens desta entrega/);
    await expect(p.agir({ ...acao, linhas: (await entregaCompleta(prisma, outro.id)).linhas })).rejects.toThrow(/itens desta entrega/);
    const repositorio = compras(true);
    const arquivo = { chave: marca + randomUUID(), nome: "nota.xml", tipo: "application/xml", tamanho: 42, sha256: "a".repeat(64) };
    const enviar = (dados: unknown) => como("comprador", () => repositorio.executarAcao(p.id, acaoDoPedidoSchema.parse(dados), pessoas.comprador, AGORA, arquivo));
    await enviar(acao);
    expect(await enviar(acao)).toBe("repetida");
    await expect(enviar({ ...acao, versao: 1, operacaoId: randomUUID() })).rejects.toThrow(/arquivo já está/);
    const nota = await prisma.notaDoPedido.findFirstOrThrow({ where: { pedidoId: p.id } });
    await expect(como("comprador", () => repositorio.arquivoDaNota(outro.id, nota.id))).rejects.toThrow(/não encontrado/);
    await expect(como("comprador", () => repositorio.arquivoDaNota(p.id, nota.id))).resolves.toMatchObject({ chave: arquivo.chave });
    const ler = (pessoa: "outro" | "comprador") => comoRuntime(pessoa, (tx) => tx.notaDoPedido.count({ where: { id: nota.id } }));
    expect(await ler("comprador")).toBe(1);
    expect(await ler("outro")).toBe(0);
  }, PRAZO_MS);

  it("com entrega parcial, a reabertura bloqueia nova retirada e cancelamento sem apagar o recebido", async () => {
    const p = await prepararPagamento();
    await p.pagar();
    const dados = await entregaCompleta(prisma, p.id);
    dados.linhas[0]!.quantidade = "5";
    const acao = { ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "55.00" };
    await p.agir(acao);
    const concluir = () => p.agir({ ...acao, operacaoId: randomUUID(), versao: 1 });
    await estornar(p.conta.id);
    await expect(concluir()).rejects.toThrow(/pendente/);
    await expect(cancelar(p.id, "comprador", true)).rejects.toThrow(/material recebido/);
    expect(await prisma.recebimentoDoPedido.count({ where: { pedidoId: p.id } })).toBe(1);
    expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).canceladoEm).toBeNull();
    await como("admin", () => financeiro.registrarAnexo(p.conta.id, "comprovante", { chave: `${marca}/${randomUUID()}`, nome: "novo.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.admin, papel, AGORA));
    await p.individual();
    await concluir();
    expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id } })).etapa).toBe("concluido");
  }, PRAZO_MS);

  it("confirma a diferença entre as notas e a baixa sem corrigir a conta", async () => {
    const p = await prepararPagamento();
    await p.pagar();
    const dados = await entregaCompleta(prisma, p.id);
    const acao = { ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "91.00" };
    await expect(p.agir(acao)).rejects.toThrow(/total das notas/);
    expect(await prisma.notaDoPedido.count({ where: { pedidoId: p.id } })).toBe(0);
    await p.agir({ ...acao, confirmarDiferenca: true });
    expect((await prisma.recebimentoDoPedido.findFirstOrThrow({ where: { pedidoId: p.id } })).divergente).toBe(true);
    expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).valor.toFixed(2)).toBe("110.00");
  }, PRAZO_MS);

  it("fecha só o saldo, soma a mesma nota uma vez e reconhece o reenvio final", async () => {
    const p = await prepararPagamento();
    await p.pagar();
    const dados = await entregaCompleta(prisma, p.id);
    const linha = dados.linhas[0]!;
    const parcial = { ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "110.00", linhas: [{ ...linha, quantidade: "0.001" }] };
    await p.agir(parcial);
    await expect(p.agir({ ...parcial, valorFaturado: "80.00" })).rejects.toThrow();
    const nota = await prisma.notaDoPedido.findFirstOrThrow({ where: { pedidoId: p.id } });
    const ultima = { ...parcial, valorFaturado: undefined, notaId: nota.id, versao: 1, operacaoId: randomUUID() };
    await expect(p.agir({ ...ultima, linhas: [linha] })).rejects.toThrow();
    const final = { ...ultima, linhas: [{ ...linha, quantidade: "9.999" }] };
    await p.agir(final);
    await p.agir(final);
    const pedido = await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id }, include: { recebimentos: true } });
    expect(pedido.etapa).toBe("concluido");
    expect(pedido.valorFaturado?.toFixed(2)).toBe("110.00");
    expect(pedido.recebimentos).toHaveLength(2);
  }, PRAZO_MS);

  it("reaproveita o anexo do Financeiro sem duplicar ou atribuir ao pedido o arquivo pendente", async () => {
    const p = await prepararPagamento();
    await expect(p.pagar({ comprovanteId: p.anexo.id })).resolves.toBe("baixa");
    expect(await prisma.anexoDeLancamento.count({ where: { lancamentoId: p.conta.id } })).toBe(1);
    expect(await prisma.comprovanteDePagamento.count({ where: { pedidoId: p.id, substituidoEm: null } })).toBe(0);
  }, PRAZO_MS);

  it("recusa comprovante substituído em cada origem e banco inativo", async () => {
    const p = await prepararPagamento();
    const arquivo = () => ({ chave: `${marca}/${randomUUID()}`, nome: "pix2.pdf", tamanho: 10, tipo: "application/pdf" });
    const inativa = await prisma.contaCorrente.create({ data: { nome: marca + " inativa", companyId: "plugga", ativa: false } });
    await expect(p.pagar({ contaCorrenteId: inativa.id })).rejects.toThrow();
    const comprovanteId = await como("admin", () => compras(true).registrarComprovante(p.id, arquivo(), pessoas.admin, AGORA));
    await expect(p.pagar()).rejects.toThrow(/comprovante atual/);
    await como("admin", () => financeiro.registrarAnexo(p.conta.id, "comprovante", arquivo(), pessoas.admin, papel, AGORA));
    await expect(p.pagar({ comprovanteId })).rejects.toThrow(/Financeiro mudou/);
    expect(await prisma.eventLog.count({ where: { entityId: p.conta.id, eventName: "financeiro.lancamento.pago" } })).toBe(0);
  }, PRAZO_MS);

  const estornar = (id: string) => como("admin", async () => {
    const { pagamentoVisto } = await financeiro.obter(id, papel, AGORA);
    return financeiro.executarAcao(id, { acao: "estornar_pagamento", pagamentoVisto: pagamentoVisto!, motivo: "Banco incorreto" }, pessoas.admin, papel, AGORA);
  });

  describe("pagamento vigente na ficha de Compras", () => {
    const repositorio = compras(true);
    const servico = new ComprasService(repositorio, {} as never, () => AGORA);
    const leitor = (quem: "admin" | "comprador"): AuthPrincipal => quem === "admin" ? pessoas.admin : {
      ...pessoas.comprador, acesso: { plataforma: null, departamentos: [{ departamento: "suprimentos", nivel: "gerente", telas: ["suprimentos.compras"] }] },
    };
    const runtime = <T>(quem: "admin" | "comprador", fazer: () => Promise<T>) =>
      como(quem, () => prisma.comContexto(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
        return fazer();
      }));
    const abrir = (id: string, quem: "admin" | "comprador" = "admin") =>
      runtime(quem, () => servico.obter(id, leitor(quem)));
    const baixar = (id: string, quem: "admin" | "comprador" = "admin") =>
      runtime(quem, () => repositorio.comprovante(id));

    it("troca a baixa inteira, inclusive o arquivo, sem ampliar o acesso de quem só tem Compras", async () => {
      const p = await prepararPagamento();
      await p.pagar();
      const antes = await abrir(p.id, "comprador");
      expect(antes.pagamento).toMatchObject({ forma: "pix", comprovante: { nome: "pix.pdf" } });
      expect(antes.opcoesPagamento).toBeUndefined();
      expect(antes.pagoEm).toBeUndefined();
      expect((await baixar(p.id, "comprador")).nome).toBe("pix.pdf");
      await estornar(p.conta.id);
      for (const quem of ["admin", "comprador"] as const) {
        const ficha = await abrir(p.id, quem);
        expect(ficha.pagamento).toBeNull();
        expect(ficha.acoesPermitidas).not.toContain("confirmar_recebimento");
        await expect(baixar(p.id, quem)).rejects.toThrow(/não tem comprovante/);
      }
      const arquivo = { chave: marca + "/" + randomUUID(), nome: "NOVO.pdf", tamanho: 10, tipo: "application/pdf" };
      const depois = new Date("2026-11-25T14:00:00Z");
      const gerente = pessoas.gerente;
      await como("gerente", () => financeiro.registrarAnexo(p.conta.id, "comprovante", arquivo, gerente, papelNoFinanceiro(gerente.acesso), depois));
      await como("gerente", () => financeiro.executarAcao(p.conta.id, { acao: "registrar_pagamento", forma: "boleto", contaCorrenteId, pagoEm: "2026-11-25" }, gerente, papelNoFinanceiro(gerente.acesso), depois));
      for (const etapa of ["paga", "conciliada"] as const) {
        if (etapa === "conciliada") await prisma.lancamento.update({ where: { id: p.conta.id }, data: { etapa, conciliadoEm: depois } });
        expect(await abrir(p.id)).toMatchObject({ pagoEm: "2026-11-25", pagamento: {
          forma: "boleto", registrado: { por: { id: gerente.id }, em: depois.toISOString() }, comprovante: { nome: arquivo.nome }, observacao: null,
        } });
        expect(await baixar(p.id)).toEqual(arquivo);
        const restrita = await abrir(p.id, "comprador");
        expect(restrita).toMatchObject({ pagamento: null, comprovantePendente: null, contaAPagar: { etapa } });
        expect(restrita.opcoesPagamento).toBeUndefined();
        expect(restrita.pagoEm).toBeUndefined();
        expect(JSON.stringify(restrita)).not.toContain(contaCorrenteId);
        await expect(baixar(p.id, "comprador")).rejects.toThrow(/não tem comprovante/);
      }
      expect(await prisma.anexoDeLancamento.count({ where: { lancamentoId: p.conta.id, substituidoEm: { not: null } } })).toBe(2);
    }, PRAZO_MS);

    it("exibe a baixa externa por débito automático antes de seguir para retirada", async () => {
      const p = await prepararPagamento();
      await como("admin", () => financeiro.executarAcao(p.conta.id, { acao: "registrar_pagamento", forma: "debito_automatico",
        contaCorrenteId, pagoEm: "2026-11-23" }, pessoas.admin, papel, AGORA));
      const ficha = await abrir(p.id);
      expect(ficha).toMatchObject({ pagamento: { forma: "debito_automatico", comprovante: { nome: p.anexo.arquivoNome } }, comprovantePendente: null });
      expect((await baixar(p.id)).chave).toBe(p.anexo.arquivoChave);
      expect((await abrir(p.id, "comprador")).pagamento).toBeNull();
      await expect(baixar(p.id, "comprador")).rejects.toThrow(/não tem comprovante/);
    }, PRAZO_MS);

    it("não recupera o rascunho antigo se o Financeiro estornar antes de seguir para Retirada", async () => {
      const p = await prepararPagamento();
      expect((await abrir(p.id)).comprovantePendente?.id).toBe(p.dados.comprovanteId);
      await p.individual();
      await estornar(p.conta.id);
      for (const quem of ["admin", "comprador"] as const) {
        expect(await abrir(p.id, quem)).toMatchObject({ etapa: "pagamento", pagamento: null, comprovantePendente: null });
        await expect(baixar(p.id, quem)).rejects.toThrow(/não tem comprovante/);
      }
      const arquivo = { chave: marca + "/" + randomUUID(), nome: "depois.pdf", tamanho: 10, tipo: "application/pdf" };
      const novo = await como("admin", () => repositorio.registrarComprovante(p.id, arquivo, pessoas.admin, new Date(AGORA.getTime() + 1000)));
      expect((await abrir(p.id)).comprovantePendente?.id).toBe(novo);
      expect(await baixar(p.id)).toEqual(arquivo);
    }, PRAZO_MS);

    it("só oferece cancelar o restante depois de resolver a conta estornada", async () => {
      const p = await prepararPagamento();
      await p.pagar();
      const dados = await entregaCompleta(prisma, p.id);
      dados.linhas[0]!.quantidade = "3";
      await p.agir({ ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "110.00" });
      await estornar(p.conta.id);
      const acoes = async () => {
        const ficha = await abrir(p.id, "comprador");
        const lista = await runtime("comprador", () => servico.listar({ busca: marca }, leitor("comprador")));
        expect(lista.itens.find((i) => i.id === p.id)?.cartao?.acoesPermitidas).toEqual(ficha.acoesPermitidas);
        return ficha.acoesPermitidas;
      };
      expect(await acoes()).toEqual([]);
      await como("admin", () => financeiro.executarAcao(p.conta.id, { acao: "cancelar", motivo: "Saldo dispensado" }, pessoas.admin, papel, AGORA));
      expect(await acoes()).toEqual(["cancelar"]);
      await expect(baixar(p.id)).rejects.toThrow(/não tem comprovante/);
      await runtime("comprador", () => servico.executarAcao(p.id, { acao: "cancelar", motivo: "Sem saldo" }, leitor("comprador")));
      expect((await abrir(p.id)).situacao).toBe("cancelado");
    }, PRAZO_MS);

    it.each(["sem conta", "aberta", "aprovada", "paga", "conciliada", "com anexo", "estornada", "cancelada"] as const)(
      "registro anterior à integração com conta %s", async (estado) => {
        const id = await aprovado("admin", estado !== "sem conta");
        const arquivo = { chave: marca + "/" + randomUUID(), nome: "original.pdf", tamanho: 10, tipo: "application/pdf" };
        await prisma.comprovanteDePagamento.create({ data: { pedidoId: id, arquivoChave: arquivo.chave, arquivoNome: arquivo.nome,
          arquivoTamanho: arquivo.tamanho, arquivoTipo: arquivo.tipo, enviadoPorId: pessoas.admin.id } });
        await prisma.pedidoDeCompra.update({ where: { id }, data: { etapa: "retirada", formaPagamento: "pix", pagamentoRegistradoEm: AGORA, pagamentoRegistradoPorId: pessoas.admin.id } });
        const conta = await prisma.lancamento.findUnique({ where: { pedidoDeCompraId: id } });
        if (conta) {
          const paga = ["paga", "conciliada", "com anexo", "estornada", "cancelada"].includes(estado);
          await prisma.lancamento.update({ where: { id: conta.id }, data: paga ? {
            etapa: estado === "conciliada" ? "conciliada" : "paga", conciliadoEm: estado === "conciliada" ? AGORA : null,
            pagoEm: AGORA, forma: "boleto", contaCorrenteId, pagamentoRegistradoEm: AGORA, pagamentoRegistradoPorId: pessoas.gerente.id,
          } : { etapa: estado === "aberta" ? "aberta" : "aprovada" } });
          if (estado === "com anexo") await prisma.anexoDeLancamento.create({ data: { lancamentoId: conta.id, tipo: "comprovante", arquivoChave: marca + "/" + randomUUID(),
            arquivoNome: "financeiro.pdf", arquivoTamanho: 10, arquivoTipo: arquivo.tipo } });
          if (estado === "estornada" || estado === "cancelada") await estornar(conta.id);
          if (estado === "cancelada") await prisma.lancamento.update({ where: { id: conta.id }, data: { canceladoEm: AGORA, canceladoPorId: pessoas.admin.id, cancelamentoMotivo: "Teste" } });
        }
        const visivel = !["com anexo", "estornada", "cancelada"].includes(estado);
        const consulta = (quem: "comprador" | "outro") => comoRuntime(quem, (tx) =>
          tx.$queryRaw`SELECT plugga_security.registro_da_compra_visivel(${id}::uuid) AS visivel`);
        expect(await consulta("comprador")).toEqual([{ visivel }]);
        expect(await consulta("outro")).toEqual([{ visivel: false }]);
        for (const quem of ["admin", "comprador"] as const) {
          const ficha = await abrir(id, quem);
          expect(ficha.pagamentoPendente).toBe(!["paga", "conciliada", "com anexo"].includes(estado));
          if (visivel) {
            expect(ficha.pagamento).toMatchObject({ forma: "pix", registrado: { por: { id: pessoas.admin.id }, em: AGORA.toISOString() }, comprovante: { nome: arquivo.nome } });
            expect(await baixar(id, quem)).toEqual(arquivo);
          } else if (estado === "com anexo" && quem === "admin") {
            expect(ficha.pagamento).toMatchObject({ forma: "boleto", comprovante: { nome: "financeiro.pdf" } });
            expect((await baixar(id, quem)).nome).toBe("financeiro.pdf");
          } else {
            expect(ficha.pagamento).toBeNull();
            await expect(baixar(id, quem)).rejects.toThrow(/não tem comprovante/);
          }
        }
      }, PRAZO_MS,
    );
  });

  describe("cancelamento no Financeiro após estorno", () => {
    const motivo = "Fornecedor dispensou o saldo";
    const noFinanceiro = <T>(fazer: () => Promise<T>, quem: "gerente" | "contasAPagar" = "gerente") =>
      como(quem, () => prisma.comContexto(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
        return fazer();
      }));
    const gerencia = () => papelNoFinanceiro(pessoas.gerente.acesso);
    const ficha = (id: string) => noFinanceiro(() => financeiro.obter(id, gerencia(), AGORA));
    const cancelarConta = (id: string, texto = motivo, quem: "gerente" | "contasAPagar" = "gerente") =>
      noFinanceiro(() => financeiro.executarAcao(id, { acao: "cancelar", motivo: texto }, pessoas[quem], papelNoFinanceiro(pessoas[quem].acesso), AGORA), quem);
    const entregar = async (p: Awaited<ReturnType<typeof prepararPagamento>>, quantidade: string) => {
      const dados = await entregaCompleta(prisma, p.id);
      dados.linhas[0]!.quantidade = quantidade;
      await p.agir({ ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "110.00" });
    };

    it("não deduz estorno da etapa aprovada de uma compra antiga concluída", async () => {
      const p = await prepararPagamento();
      await prisma.pedidoDeCompra.update({ where: { id: p.id }, data: { etapa: "concluido" } });
      expect((await ficha(p.conta.id)).acoesPermitidas).not.toContain("cancelar");
      await expect(cancelarConta(p.conta.id)).rejects.toThrow(/estornar/);
    }, PRAZO_MS);

    it("retira a dívida uma vez da lista, do relatório e do projeto", async () => {
      const centro = new CentroDeCustoService(new PrismaCentroDeCustoRepository(prisma), () => AGORA);
      const motor = new RelatoriosService(new PrismaRelatoriosRepository(prisma), () => AGORA);
      const p = await prepararPagamento(obras.b);
      await p.pagar();
      await entregar(p, "10");
      await estornar(p.conta.id);
      const vencimento = p.conta.vencimento.toISOString().slice(0, 10);
      const def = definicaoDoRelatorioSchema.parse({ modelo: "fornecedor", filtros: { projeto: [obras.b], base: "vencimento" }, periodo: { de: vencimento, ate: vencimento } });
      const valores = () => como("admin", async () => {
        const lista = await financeiro.listar(listarLancamentosQuerySchema.parse({ situacao: "pagar", busca: marca }), papel, AGORA);
        const relatorio = await motor.resultado(def);
        const projeto = (await centro.obter(obras.b)).projeto;
        return { naLista: lista.itens.filter((i) => i.id === p.conta.id).length, relatorio: relatorio.saidas?.total, projeto: projeto.resumo.comprometido, aPagar: projeto.resumo.aPagar };
      });
      expect(await valores()).toEqual({ naLista: 1, relatorio: "110.00", projeto: "110.00", aPagar: "110.00" });
      await cancelarConta(p.conta.id);
      await expect(cancelarConta(p.conta.id)).rejects.toThrow(/cancelado/);
      expect(await valores()).toEqual({ naLista: 0, relatorio: "0.00", projeto: "0.00", aPagar: "0.00" });
      expect(await prisma.eventLog.count({ where: { entityId: p.conta.id, eventName: "financeiro.lancamento.cancelado" } })).toBe(1);
    }, PRAZO_MS);

    it("permite pagar de novo o pedido cancelado com entrega e preserva a decisão em Compras", async () => {
      const p = await prepararPagamento();
      await p.pagar();
      await entregar(p, "4");
      await cancelar(p.id, "comprador", true);
      await estornar(p.conta.id);
      const l = await ficha(p.conta.id);
      expect(l.pagamentoBloqueado).toBeUndefined();
      await noFinanceiro(() => financeiro.registrarAnexo(l.id, "comprovante", { chave: randomUUID(), nome: "novo.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.gerente, gerencia(), AGORA));
      await noFinanceiro(() => financeiro.executarAcao(l.id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId, pagoEm: p.dados.pagoEm }, pessoas.gerente, gerencia(), AGORA));
      expect((await ficha(l.id)).etapa).toBe("paga");
      expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id } })).canceladoEm).not.toBeNull();
    }, PRAZO_MS);

    it("pedido misto: estorno e cancelamento da conta preservam a reserva; só Compras libera o restante", async () => {
      const item = await prisma.itemDeEstoque.create({ data: {
        companyId: "plugga", codigo: randomUUID().slice(0, 8).toUpperCase(), nome: marca + randomUUID(),
        categoria: "outros", unidade: "un", emEstoque: "6", custoMedio: "2.00",
      } });
      const repo = compras(true);
      const id = await como("admin", () => repo.criar(criarPedidoDeCompraSchema.parse({
        empresa: "plugga", titulo: marca + " misto", destino: "obra", obraId: obras.a, prazoEntregaDesejado: "2026-12-10",
        itens: [{ descricao: "Cabo", quantidade: "10", itemDeEstoqueId: item.id }],
      }), pessoas.admin, AGORA));
      const { id: itemDoPedidoId } = await prisma.itemDePedido.findFirstOrThrow({ where: { pedidoId: id } });
      const agir = (acao: unknown) => como("admin", () => repo.executarAcao(id, acaoDoPedidoSchema.parse(acao), pessoas.admin, AGORA));
      await agir({ acao: "iniciar_analise" });
      await agir({ acao: "decidir_estoque", origem: "misto", divisao: [{ itemDoPedidoId, quantidade: "10", itemDeEstoqueId: item.id, reservar: "6" }] });
      const cotacaoId = await como("admin", () => repo.registrarCotacao(id, {
        fornecedorId, valor: "100.00", valorFrete: "10.00", escopoCompra: itemDoPedidoId + ":4.000",
      }, { chave: marca + "/misto", nome: "orcamento.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.admin));
      await agir({ acao: "selecionar_cotacao", cotacaoId });
      await agir({ acao: "enviar_para_aprovacao" });
      await agir({ acao: "aprovar" });
      const p = await prepararContaAprovada(id);
      await p.pagar();
      const receber = (versao: number) => agir({
        acao: "confirmar_recebimento", operacaoId: randomUUID(), versao, recebidoEm: "2026-11-23", valorFaturado: "27.50",
        linhas: [{ itemDoPedidoId, quantidade: "3", daReserva: "2" }],
      });
      await receber(0);
      const ler = async () => ({
        item: await prisma.itemDeEstoque.findUniqueOrThrow({ where: { id: item.id }, include: { reservas: true } }),
        movimentos: await prisma.movimentacaoDeEstoque.findMany({ where: { itemId: item.id }, orderBy: { id: "asc" } }),
        pedido: await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id }, include: { recebimentos: { include: { linhas: true } }, notas: true } }),
      });
      const centro = new CentroDeCustoService(new PrismaCentroDeCustoRepository(prisma), () => AGORA);
      const resumo = () => como("admin", async () => (await centro.obter(obras.a)).projeto.resumo);
      expect(await resumo()).toMatchObject({ gasto: "114.00", aPagar: "0.00" });
      const antes = await ler();
      expect(antes.item.reservado.toString()).toBe("4");
      expect(antes.item.emEstoque.toString()).toBe("4");
      expect(antes.item.reservas[0]?.estado).toBe("ativa");
      await estornar(p.conta.id);
      expect(await ler()).toEqual(antes);
      expect(await resumo()).toMatchObject({ gasto: "4.00", aPagar: "110.00" });
      await cancelarConta(p.conta.id);
      expect(await ler()).toEqual(antes);
      expect(await resumo()).toMatchObject({ gasto: "4.00", aPagar: "0.00", comprometido: "4.00" });
      await expect(receber(1)).rejects.toThrow(/pendente/);
      await cancelar(id, "comprador", true);
      const fim = await ler();
      expect(fim.pedido.canceladoEm).not.toBeNull();
      expect(fim.pedido.recebimentos).toEqual(antes.pedido.recebimentos);
      expect(fim.pedido.notas).toEqual(antes.pedido.notas);
      expect(fim.item.reservas[0]?.estado).toBe("liberada");
      expect(fim.item.reservado.toString()).toBe("0");
      expect(fim.item.emEstoque).toEqual(antes.item.emEstoque);
      expect(fim.item.custoMedio).toEqual(antes.item.custoMedio);
      const novos = fim.movimentos.filter((m) => !antes.movimentos.some((a) => a.id === m.id));
      expect(novos.map((m) => [m.tipo, m.quantidade.toString()])).toEqual([["liberacao", "4"]]);
      expect((await ficha(p.conta.id)).marcos.cancelado?.motivo).toBe(motivo);
    }, PRAZO_MS);

    it("preserva entrada, custo médio, saldo, entregas, notas e reservas", async () => {
      const p = await prepararPagamento();
      await p.pagar();
      const item = await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: randomUUID().slice(0, 8).toUpperCase(), nome: marca + randomUUID(), categoria: "outros", unidade: "un" } });
      await prisma.itemDePedido.updateMany({ where: { pedidoId: p.id }, data: { itemDeEstoqueId: item.id, unidade: "un" } });
      const dados = await entregaCompleta(prisma, p.id);
      const linha = dados.linhas[0]!;
      linha.quantidade = "4";
      await p.agir({ ...dados, acao: "confirmar_recebimento", recebidoEm: "2026-11-23", valorFaturado: "44.00",
        entradaNoEstoque: [{ ...linha, custoUnitario: "11.00" }] });
      const estoque = async () => ({
        item: await prisma.itemDeEstoque.findUniqueOrThrow({ where: { id: item.id } }),
        movimentos: await prisma.movimentacaoDeEstoque.findMany({ where: { pedidoId: p.id } }),
        pedido: await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id }, include: { recebimentos: { include: { linhas: true } }, notas: true, reservasDeEstoque: true } }),
      });
      const antes = await estoque();
      expect(antes.movimentos).toHaveLength(1);
      await estornar(p.conta.id);
      await cancelarConta(p.conta.id);
      expect(await estoque()).toEqual(antes);
    }, PRAZO_MS);

    it.each([false, true])("cancelar × pagar com estorno antigo, pagamento primeiro = %s", async (primeiro) => {
      const p = await prepararPagamento();
      await p.pagar();
      await entregar(p, "4");
      const pagamentoVisto = (await ficha(p.conta.id)).pagamentoVisto!;
      await estornar(p.conta.id);
      await como("admin", () => financeiro.registrarAnexo(p.conta.id, "comprovante", { chave: randomUUID(), nome: "novo.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.admin, papel, AGORA));
      const desistir = () => como("admin", () => financeiro.executarAcao(p.conta.id, { acao: "cancelar", motivo }, pessoas.admin, papel, AGORA));
      const antigo = () => como("admin", () => financeiro.executarAcao(p.conta.id, { acao: "estornar_pagamento", motivo, pagamentoVisto }, pessoas.admin, papel, AGORA));
      const outros = async () => {
        const rs = await Promise.allSettled([primeiro ? desistir() : p.individual(), antigo()]);
        expect(rs).toMatchObject([{ status: "rejected", reason: { codigo: "CONFLITO_ESTADO" } }, { status: "rejected", reason: { codigo: "CONFLITO_ESTADO" } }]);
      };
      expect((await disputar(primeiro ? p.individual : desistir, outros)).status).toBe("fulfilled");
      expect(await ficha(p.conta.id)).toMatchObject({ etapa: primeiro ? "paga" : "aprovada", cancelado: !primeiro });
      expect(await prisma.historicoDeLancamento.count({ where: { lancamentoId: p.conta.id, tipo: "pagamento_estornado" } })).toBe(1);
    }, PRAZO_MS);

    it("HTTP estorna e cancela a conta de pedido cancelado sem entrega, com motivo", async () => {
      const p = await prepararPagamento();
      await p.pagar();
      await cancelar(p.id, "comprador", true);
      const servico = new FinanceiroService(financeiro, () => AGORA, {} as never, {} as never);
      const modulo = await Test.createTestingModule({
        controllers: [FinanceiroController], providers: [{ provide: FinanceiroService, useValue: servico }],
      }).overrideGuard(SessionAuthGuard).useValue({ canActivate(ctx: ExecutionContext) {
        Object.assign(ctx.switchToHttp().getRequest(), { authPrincipal: pessoas.gerente, databaseSessionHash: sessoes.gerente });
        return true;
      } }).overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
        .overrideGuard(OriginCheckGuard).useValue({ canActivate: () => true }).compile();
      const app = modulo.createNestApplication();
      app.useGlobalInterceptors(new ContextoBancoInterceptor());
      app.useGlobalFilters(new FiltroGlobalDeExcecoes());
      await app.init();
      try {
        const agir = (corpo: object) => request(app.getHttpServer()).post(`/financeiro/lancamentos/${p.conta.id}/acoes`).send(corpo);
        const pagamentoVisto = (await ficha(p.conta.id)).pagamentoVisto;
        const aberta = await agir({ acao: "estornar_pagamento", pagamentoVisto, motivo: "Erro no banco" }).expect(200);
        expect(aberta.body.acoesPermitidas).toContain("cancelar");
        expect(aberta.body.acoesPermitidas).not.toContain("registrar_pagamento");
        await agir({ acao: "cancelar" }).expect(400);
        await agir({ acao: "cancelar", motivo: "   " }).expect(400);
        const fim = await agir({ acao: "cancelar", motivo: `  ${motivo}  ` }).expect(200);
        expect(fim.body.cancelado).toBe(true);
        expect(fim.body.linhaDoTempo).toEqual(expect.arrayContaining([
          expect.objectContaining({ tipo: "pago", por: expect.objectContaining({ id: pessoas.admin.id }) }), expect.objectContaining({ tipo: "pagamento_estornado", texto: "Erro no banco" }),
          expect.objectContaining({ tipo: "cancelado", texto: motivo }),
        ]));
        await agir({ acao: "estornar_pagamento", pagamentoVisto, motivo }).expect(409);
      } finally { await app.close(); }
    }, PRAZO_MS);

    it.each([false, true])("pedido sem entrega, cancelamento de Compras primeiro = %s", async (primeiro) => {
      const p = await prepararPagamento();
      await p.pagar();
      const reabrir = () => estornar(p.conta.id);
      const desistir = () => cancelar(p.id, "admin", true);
      const r = primeiro ? await disputar(desistir, reabrir) : await disputar(reabrir, desistir);
      expect(r.status).toBe("fulfilled");
      const l = await ficha(p.conta.id);
      expect(l.cancelado).toBe(!primeiro);
      if (primeiro) {
        expect(l.acoesPermitidas).not.toContain("registrar_pagamento");
        await expect(p.individual()).rejects.toThrow(/cancele a conta/i);
        expect((await p.lote()).resultados).toEqual([expect.objectContaining({ ok: false, erro: expect.stringMatching(/cancele a conta/i) })]);
        const lista = await noFinanceiro(() => financeiro.listar(listarLancamentosQuerySchema.parse({ situacao: "pagar", busca: marca }), gerencia(), AGORA));
        expect(lista.itens.find((i) => i.id === l.id)?.pagamentoBloqueado).toBe(true);
        // Mesmo com os campos e o anexo completos, a ação vinda de uma tela velha não paga.
        await prisma.lancamento.update({ where: { id: l.id }, data: { forma: "pix", contaCorrenteId } });
        await como("admin", () => financeiro.registrarAnexo(l.id, "comprovante", { chave: randomUUID(), nome: "novo.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.admin, papel, AGORA));
        const lote = await noFinanceiro(() => financeiro.executarLote({ acao: "registrar_pagamento", ids: [l.id], pagoEm: p.dados.pagoEm }, pessoas.gerente, gerencia(), AGORA));
        expect(lote.resultados).toEqual([expect.objectContaining({ ok: false, erro: expect.stringMatching(/cancele a conta/i) })]);
        await cancelarConta(p.conta.id);
      }
      expect((await ficha(p.conta.id)).cancelado).toBe(true);
      expect(await prisma.eventLog.count({ where: { entityId: p.conta.id, eventName: "financeiro.lancamento.cancelado" } })).toBe(1);
    }, PRAZO_MS);

    it.each(["sem entrega", "parcial", "parcial cancelado", "concluido"])("regra com acesso exclusivo a pagar e pedido %s", async (caso) => {
      const p = await prepararPagamento();
      await p.pagar();
      if (caso !== "sem entrega") await entregar(p, caso === "concluido" ? "10" : "4");
      if (caso === "parcial cancelado") await cancelar(p.id, "comprador", true);
      await estornar(p.conta.id);
      const l = await ficha(p.conta.id);
      expect(l.acoesPermitidas).toContain("registrar_pagamento");
      if (caso === "sem entrega") {
        expect(l.acoesPermitidas).not.toContain("cancelar");
        await expect(cancelarConta(l.id)).rejects.toThrow(/Compras/);
        return;
      }
      expect(l.acoesPermitidas).toContain("cancelar");
      const membro = await noFinanceiro(() => financeiro.obter(l.id, papelNoFinanceiro(pessoas.contasAPagar.acesso), AGORA), "contasAPagar");
      expect(membro.acoesPermitidas).not.toContain("cancelar");
      await expect(cancelarConta(l.id, "  ")).rejects.toMatchObject({ codigo: "REQUISICAO_INVALIDA" });
      await expect(cancelarConta(l.id, motivo, "contasAPagar")).rejects.toMatchObject({ codigo: "ACESSO_NEGADO" });
      const pedido = () => prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id }, include: { recebimentos: { include: { linhas: true } }, notas: true, reservasDeEstoque: true } });
      const antes = await pedido();
      await cancelarConta(l.id);
      expect(await pedido()).toEqual(antes);
      expect((await ficha(l.id)).marcos.cancelado?.motivo).toBe(motivo);
      await expect(p.individual()).rejects.toThrow(/cancelado/);
      if (caso === "parcial") {
        expect(await quitada(p.id, "comprador")).toBe(false);
        await expect(entregar(p, "6")).rejects.toThrow(/pendente/);
        await cancelar(p.id, "comprador", true);
        expect((await pedido()).canceladoEm).not.toBeNull();
        expect((await pedido()).recebimentos).toEqual(antes.recebimentos);
      }
    }, PRAZO_MS);
  });

  it.each(["retirada", "concluido"])("estorno em %s mantém o pedido e o novo pagamento libera a retirada", async (etapa) => {
    const p = await prepararPagamento();
    await p.pagar();
    const receber = async () => p.agir({ acao: "confirmar_recebimento", ...await entregaCompleta(prisma, p.id), recebidoEm: "2026-11-23", valorFaturado: "110.00" });
    if (etapa === "concluido") await receber();
    const pedido = () => prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: p.id }, include: { etapas: true } });
    const antes = await pedido();
    expect(antes.etapa).toBe(etapa);
    expect(antes.baixaConfirmadaEm).not.toBeNull();
    const situacao = async () => situacaoFinanceira(await pedido(), (await como("admin", () => compras(true).detalhe(p.id))).contaAPagar, [], true);
    expect((await situacao()).pagamentoPendente).toBe(false);
    await estornar(p.conta.id);
    expect(await pedido()).toEqual(antes);
    expect((await situacao()).pagamentoPendente).toBe(true);
    expect(await quitada(p.id, "comprador")).toBe(etapa === "retirada" ? false : null);
    if (etapa === "retirada") await expect(receber()).rejects.toThrow(/pendente/);
    await como("admin", () => financeiro.registrarAnexo(p.conta.id, "comprovante", { chave: `${marca}/${randomUUID()}`, nome: "novo.pdf", tamanho: 10, tipo: "application/pdf" }, pessoas.admin, papel, AGORA));
    await p.individual();
    expect((await situacao()).pagamentoPendente).toBe(false);
    expect(await quitada(p.id, "comprador")).toBe(etapa === "retirada" ? true : null);
    expect(await pedido()).toEqual(antes);
    if (etapa === "retirada") await receber();
  }, PRAZO_MS);

  it("reconhece pagamento externo uma vez e bloqueia retirada se a conta reabrir", async () => {
    const p = await prepararPagamento();
    await expect(p.agir({ acao: "seguir_para_retirada" })).rejects.toThrow();
    await p.individual();
    await expect(p.agir({ acao: "seguir_para_retirada" })).resolves.toBe("reconhecimento");
    expect(await quitada(p.id, "comprador")).toBe(true);
    expect(await quitada(p.id, "outro")).toBeNull();
    expect(await prisma.eventLog.count({ where: { entityId: p.conta.id, eventName: "financeiro.lancamento.pago" } })).toBe(1);
    await estornar(p.conta.id);
    expect(await quitada(p.id, "comprador")).toBe(false);
    await expect(p.agir({ acao: "confirmar_recebimento", ...await entregaCompleta(prisma, p.id), recebidoEm: "2026-11-23", valorFaturado: "110.00" })).rejects.toThrow(/pendente/);
    await cancelar(p.id, "admin", true);
    expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).canceladoEm).not.toBeNull();
    expect(await quitada(p.id, "comprador")).toBeNull();
  }, PRAZO_MS);

  it("conta cancelada de pedido ainda em retirada não libera o recebimento", async () => {
    const p = await prepararPagamento();
    await p.pagar();
    await estornar(p.conta.id);
    await prisma.lancamento.update({ where: { id: p.conta.id }, data: { canceladoEm: AGORA, canceladoPorId: pessoas.admin.id, cancelamentoMotivo: "Teste" } });
    expect(await quitada(p.id, "comprador")).toBe(false);
    const antigo = await aprovado("admin", false);
    await prisma.pedidoDeCompra.update({ where: { id: antigo }, data: { etapa: "retirada" } });
    expect(await quitada(antigo, "comprador")).toBeNull();
  }, PRAZO_MS);

  it("exige comprovante vigente, data, conta da empresa e confirmação do valor corrigido, sem gravar pela metade", async () => {
    const p = await prepararPagamento();
    const outra = await prisma.contaCorrente.create({ data: { nome: marca + " outra", companyId: "waze" } });
    for (const mudanca of [{ comprovanteId: undefined }, { comprovanteId: randomUUID() }, { pagoEm: "2026-11-24" }, { contaCorrenteId: outra.id }, { anexoFinanceiroEsperado: null }]) {
      await expect(p.pagar(mudanca)).rejects.toThrow();
    }
    expect(await prisma.anexoDeLancamento.count({ where: { lancamentoId: p.conta.id } })).toBe(1);
    await como("admin", () => financeiro.executarAcao(p.conta.id, { acao: "corrigir_valor", valor: "90.00", motivo: "Correção" }, pessoas.admin, papel, AGORA));
    await expect(p.pagar()).rejects.toThrow(/valor/);
    await expect(p.pagar({ valorEsperado: "90.00" })).rejects.toThrow(/valor/);
    await p.pagar({ valorEsperado: "90.00", confirmaDiferenca: true });
    expect((await prisma.lancamento.findUniqueOrThrow({ where: { id: p.conta.id } })).valor.toFixed(2)).toBe("90.00");
  }, PRAZO_MS);

  it("a aprovação cria a conta: já aprovada, sem categoria, com o fornecedor e o valor da cotação e o vencimento no prazo do pagamento", async () => {
    const id = await aprovado("admin", true);
    const pedido = await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id }, select: { numero: true, etapas: { where: { etapa: "pagamento" }, select: { prazoEm: true } } } });
    const conta = await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: id } });
    expect(conta).toMatchObject({
      tipo: "saida", companyId: "plugga", fornecedorId, categoriaId: null, contaCorrenteId: null, etapa: "aprovada", forma: null,
      origem: "pedido_de_compra", criadoPorId: pessoas.admin.id, aprovadoPorId: pessoas.admin.id,
      descricao: `PC-${String(pedido.numero).padStart(4, "0")} · ${marca} cabos`,
    });
    expect(conta.valor.toFixed(2)).toBe("110.00");
    expect(conta.aprovadoEm).not.toBeNull();
    // O início do dia de Manaus (UTC-4) do fim do prazo da etapa de pagamento.
    const prazo = pedido.etapas[0]!.prazoEm;
    const diaEmManaus = new Date(prazo.getTime() - 4 * 3_600_000).toISOString().slice(0, 10);
    expect(conta.vencimento.toISOString()).toBe(`${diaEmManaus}T04:00:00.000Z`);
    // Sem categoria, nada vai ao OMIE ainda.
    expect(await prisma.omieEnvio.count({ where: { lancamentoId: conta.id } })).toBe(0);

    // A ficha de Compras vê a conta; a do Financeiro vê o pedido, com o valor original, e pede a categoria.
    const { contaAPagar } = await como("admin", () => compras(true).detalhe(id));
    expect(contaAPagar).toEqual({ id: conta.id, codigo: `CP-${String(conta.numero).padStart(4, "0")}`, etapa: "aprovada", cancelado: false });
    const ficha = await como("admin", () => financeiro.obter(conta.id, papel, AGORA));
    expect(ficha.origem).toEqual({ tipo: "pedido_de_compra", pedidoDeCompra: { id, numero: pedido.numero, valor: "110.00" } });
    expect(ficha.pendencias[0]).toEqual({ texto: "Classificar a categoria", feito: false });

    // Chamar de novo devolve a mesma conta.
    const [denovo] = await como("admin", () => prisma.comContexto((tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.financeiro_conta_da_compra(${id}::uuid)`));
    expect(denovo?.id).toBe(conta.id);
    expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: id } })).toBe(1);
    // Um evento de criação só, com o ator que aprovou, mesmo chamando de novo pela aplicação.
    await como("admin", () => prisma.comContexto((tx) => contaDaCompra.criarNaAprovacao(tx, id, pessoas.admin)));
    const eventos = await prisma.eventLog.findMany({ where: { entityId: conta.id, eventName: "financeiro.lancamento.created" }, select: { actorId: true, payload: true } });
    expect(eventos).toEqual([{ actorId: pessoas.admin.id, payload: { tipo: "saida", origem: "pedido_de_compra" } }]);
  }, PRAZO_MS);

  it("pelo pool da aplicação: quem só tem Compras cria e vê a conta pela função, sem ler lançamentos; quem não tem Compras nem Financeiro não vê", async () => {
    // Aprovado pelo comprador sem a conta (o pedido de antes do Financeiro), para a conta nascer aqui, como plugga_runtime.
    const id = await aprovado("comprador", false);
    const [criada] = await comoRuntime("comprador", (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.financeiro_conta_da_compra(${id}::uuid)`);
    expect(criada?.id).toEqual(expect.any(String));
    expect(await comoRuntime("comprador", (tx) => tx.lancamento.count({ where: { id: criada!.id } }))).toBe(0);
    expect(await comoRuntime("comprador", (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.contas_a_pagar_dos_pedidos(${[id]}::uuid[])`))
      .toEqual([{ id: criada!.id }]);
    expect(await comoRuntime("outro", (tx) => tx.$queryRaw`SELECT id FROM plugga_security.contas_a_pagar_dos_pedidos(${[id]}::uuid[])`)).toEqual([]);
    expect(await comoRuntime("outro", (tx) => tx.$queryRaw`SELECT id FROM plugga_security.pedidos_das_contas(${[id]}::uuid[])`)).toEqual([]);
  }, PRAZO_MS);

  it("cancelar o pedido aprovado cancela a conta junto, com o motivo e o evento; o Financeiro não cancela a conta de um pedido", async () => {
    const id = await aprovado("admin", true);
    const conta = await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: id }, select: { id: true } });
    await expect(como("admin", () => financeiro.executarAcao(conta.id, { acao: "cancelar", motivo: "x" }, pessoas.admin, papel, AGORA)))
      .rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: expect.stringMatching(/^Esta conta é do pedido PC-\d{4}: cancele o pedido em Compras/) });

    await cancelar(id, "admin", true);
    const cancelada = await prisma.lancamento.findUniqueOrThrow({ where: { id: conta.id } });
    expect(cancelada).toMatchObject({ canceladoPorId: pessoas.admin.id, cancelamentoMotivo: "Compra desistida" });
    expect(cancelada.canceladoEm).not.toBeNull();
    expect(await prisma.eventLog.findMany({ where: { entityId: conta.id, eventName: "financeiro.lancamento.cancelado" }, select: { payload: true } }))
      .toEqual([{ payload: { etapa: "aprovada", comMotivo: true, origem: "pedido_de_compra" } }]);
    expect((await como("admin", () => compras(true).detalhe(id))).contaAPagar).toMatchObject({ cancelado: true });
  }, PRAZO_MS);

  it("a conta já paga fica como está quando o pedido é cancelado; o pedido sem conta (de antes do Financeiro) cancela sem tocar em conta nenhuma", async () => {
    const pago = await aprovado("admin", true);
    const conta = await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: pago }, select: { id: true } });
    await como("admin", () => financeiro.registrarAnexo(conta.id, "comprovante", { chave: `${marca}/${randomUUID()}.pdf`, nome: "c.pdf", tamanho: 1, tipo: "application/pdf" }, pessoas.admin, papel, AGORA));
    await como("admin", () => financeiro.executarAcao(conta.id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId, pagoEm: "2026-11-23" }, pessoas.admin, papel, AGORA));
    await cancelar(pago, "admin", true);
    expect(await prisma.lancamento.findUniqueOrThrow({ where: { id: conta.id }, select: { etapa: true, canceladoEm: true } })).toEqual({ etapa: "paga", canceladoEm: null });

    const semConta = await aprovado("admin", false);
    await cancelar(semConta, "admin", false);
    expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: semConta } })).toBe(0);
    expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: semConta } })).canceladoEm).not.toBeNull();
  }, PRAZO_MS);

  it("pelo pool da aplicação: quem só tem Compras cancela a conta pela função; outra pessoa, ou pedido não cancelado, é recusado", async () => {
    const id = await aprovado("comprador", false);
    await comoRuntime("comprador", (tx) => tx.$queryRaw`SELECT id FROM plugga_security.financeiro_conta_da_compra(${id}::uuid)`);
    // Pedido ainda não cancelado: recusa.
    await expect(comoRuntime("comprador", (tx) => tx.$queryRaw`SELECT id FROM plugga_security.financeiro_cancelar_conta_da_compra(${id}::uuid, 'x')`))
      .rejects.toThrow(/CANCELAMENTO_DA_COMPRA_SO_COM_O_PEDIDO/);
    await cancelar(id, "comprador", false);
    await expect(comoRuntime("outro", (tx) => tx.$queryRaw`SELECT id FROM plugga_security.financeiro_cancelar_conta_da_compra(${id}::uuid, 'x')`))
      .rejects.toThrow(/CANCELAMENTO_DA_COMPRA_SO_COM_O_PEDIDO/);
    const canceladas = await comoRuntime("comprador", (tx) => tx.$queryRaw<{ etapa: string }[]>`SELECT etapa FROM plugga_security.financeiro_cancelar_conta_da_compra(${id}::uuid, 'Compra desistida')`);
    expect(canceladas).toEqual([{ etapa: "aprovada" }]);
    // De novo, nada: já está cancelada.
    expect(await comoRuntime("comprador", (tx) => tx.$queryRaw`SELECT etapa FROM plugga_security.financeiro_cancelar_conta_da_compra(${id}::uuid, 'x')`)).toEqual([]);
    // O reflexo do OMIE pela função do conector também vale para quem só tem Compras.
    const conta = await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: id }, select: { id: true } });
    await comoRuntime("comprador", (tx) => tx.$executeRaw`SELECT plugga_security.omie_reflexo_do_cancelamento(${conta.id}::uuid)`);
    // Quem não tem Compras nem o Financeiro não chama o reflexo.
    await expect(comoRuntime("outro", (tx) => tx.$executeRaw`SELECT plugga_security.omie_reflexo_do_cancelamento(${conta.id}::uuid)`)).rejects.toThrow(/REFLEXO_DO_CANCELAMENTO_SEM_ACESSO/);
  }, PRAZO_MS);

  it("a função só cria a conta do pedido recém-aprovado, e só para quem aprovou", async () => {
    const id = await aprovado("comprador", false);
    // Outra pessoa não cria a conta do pedido que não aprovou.
    await expect(comoRuntime("outro", (tx) => tx.$queryRaw`SELECT plugga_security.financeiro_conta_da_compra(${id}::uuid)`)).rejects.toThrow(/CONTA_DA_COMPRA_SO_NA_APROVACAO/);
    // Nem de pedido que não está aprovado.
    const emAndamento = await como("admin", () => compras(true).criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} ainda não`, destino: "interno", itens: [{ descricao: "Cabo", quantidade: "1" }], prazoEntregaDesejado: "2026-12-10",
    }), pessoas.admin, AGORA));
    await expect(comoRuntime("admin", (tx) => tx.$queryRaw`SELECT plugga_security.financeiro_conta_da_compra(${emAndamento}::uuid)`)).rejects.toThrow(/CONTA_DA_COMPRA_SO_NA_APROVACAO/);
    // Sem sessão, nada.
    await expect(prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
      return tx.$queryRaw`SELECT plugga_security.financeiro_conta_da_compra(${id}::uuid)`;
    })).rejects.toThrow(/CONTA_DA_COMPRA_SEM_SESSAO/);
    expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: { in: [id, emAndamento] } } })).toBe(0);
    // Pela aplicação, a recusa do cancelamento também vira 409 com mensagem clara.
    await expect(como("comprador", () => prisma.comContexto((tx) => contaDaCompra.cancelarComOPedido(tx, id, "x", pessoas.comprador))))
      .rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "Não foi possível cancelar a conta a pagar deste pedido; avise o Financeiro." });
    // Pela aplicação, a recusa vira um 409 com mensagem clara, e não um erro cru.
    await expect(como("admin", () => prisma.comContexto((tx) => contaDaCompra.criarNaAprovacao(tx, emAndamento, pessoas.admin))))
      .rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: "Não foi possível gerar a conta a pagar deste pedido; avise o Financeiro." });
  }, PRAZO_MS);

  it("a descrição da conta leva o código do pedido por inteiro: PC-0xxx com quatro dígitos e PC-10500 sem cortar o número", async () => {
    const descricaoDa = async (pedidoId: string) => (await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: pedidoId }, select: { descricao: true } })).descricao;
    // Faixa própria deste arquivo: os arquivos do test:financeiro rodam em paralelo no mesmo banco e `numero` é UNIQUE.
    // O centro-de-custo.integration.spec.ts fixa 9999, 10000 e 123456; aqui, 10500 e 654321. O número curto (3 dígitos, que pede o zero à esquerda)
    // é o primeiro livre da faixa 900-999, pois a sequência de um banco novo ainda não chegou lá.
    const [primeiroLivre] = await prisma.$queryRaw<{ livre: number }[]>`SELECT n AS livre FROM generate_series(900, 999) n WHERE NOT EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.numero = n) ORDER BY n LIMIT 1`;
    if (!primeiroLivre) throw new Error("Nenhum número livre na faixa 900-999 para o teste do código curto.");
    const { livre } = primeiroLivre;
    const numerar = (numero: number) => (pedidoId: string) => prisma.$executeRaw`UPDATE public.pedidos_de_compra SET numero = ${numero} WHERE id = ${pedidoId}::uuid`;
    const curto = await aprovado("admin", true, undefined, numerar(livre));
    const longo = await aprovado("admin", true, undefined, numerar(10500));
    const maior = await aprovado("admin", true, undefined, numerar(654321));
    expect(await descricaoDa(curto)).toBe(`PC-0${livre} · ${marca} cabos`);
    expect(await descricaoDa(longo)).toBe(`PC-10500 · ${marca} cabos`);
    expect(await descricaoDa(maior)).toBe(`PC-654321 · ${marca} cabos`);
  }, PRAZO_MS);

  describe("projeto da conta da compra (Centro de custo, PLU-362 F1)", () => {
    const contaDo = (pedidoId: string) => prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: pedidoId }, select: { id: true, obraId: true, companyId: true } });
    const mudarProjeto = (id: string, obraId: string | null) => prisma.$executeRaw`UPDATE public.lancamentos SET obra_id = ${obraId}::uuid WHERE id = ${id}::uuid`;
    /** O backfill da migration, lido do próprio arquivo: o que roda no deploy é o que o teste exercita. */
    const backfill = readFileSync(new URL("../prisma/migrations/20261129130000_vinculo_do_lancamento_ao_projeto/migration.sql", import.meta.url), "utf8")
      .match(/-- backfill:inicio\r?\n([\s\S]*?)-- backfill:fim/)![1]!;
    const rodarBackfill = () => prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      return tx.$executeRawUnsafe(backfill);
    });
    // A conta que existia antes da F1: sem projeto, como o banco a deixava. O gatilho do projeto fica de fora só nesta preparação.
    const comoAntesDaF1 = (contaId: string) => prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRaw`UPDATE public.lancamentos SET obra_id = NULL WHERE id = ${contaId}::uuid`;
    });

    it("a conta herda o projeto do pedido; pedido sem projeto dá conta sem projeto; chamar de novo não muda nada", async () => {
      const id = await aprovado("admin", true, obras.a);
      expect(await contaDo(id)).toMatchObject({ obraId: obras.a, companyId: "plugga" });
      const semProjeto = await aprovado("admin", true);
      expect((await contaDo(semProjeto)).obraId).toBeNull();
      const conta = await contaDo(id);
      const [denovo] = await como("admin", () => prisma.comContexto((tx) => tx.$queryRaw<{ id: string; criada: boolean }[]>`SELECT id, criada FROM plugga_security.financeiro_conta_da_compra(${id}::uuid)`));
      expect(denovo).toEqual({ id: conta.id, criada: false });
      expect((await contaDo(id)).obraId).toBe(obras.a);
    }, PRAZO_MS);

    it("a aprovação não falha porque o projeto foi desativado depois de o pedido ser criado: a conta nasce com o projeto", async () => {
      const id = await aprovado("admin", true, obras.b, () => prisma.obra.update({ where: { id: obras.b }, data: { ativa: false } }));
      expect((await contaDo(id)).obraId).toBe(obras.b);
      await prisma.obra.update({ where: { id: obras.b }, data: { ativa: true } });
    }, PRAZO_MS);

    it("backfill: a conta antiga ganha o projeto do pedido, a de pedido sem projeto fica como está, e repetir não muda nada", async () => {
      const comProjeto = await aprovado("admin", true, obras.a);
      const semProjeto = await aprovado("admin", true);
      await comoAntesDaF1((await contaDo(comProjeto)).id);
      expect((await contaDo(comProjeto)).obraId).toBeNull();
      await rodarBackfill();
      expect((await contaDo(comProjeto)).obraId).toBe(obras.a);
      expect((await contaDo(semProjeto)).obraId).toBeNull();
      const antes = await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [comProjeto, semProjeto] } }, orderBy: { id: "asc" } });
      await rodarBackfill();
      expect(await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [comProjeto, semProjeto] } }, orderBy: { id: "asc" } })).toEqual(antes);
    }, PRAZO_MS);

    it("backfill, com as FKs ligadas: o pedido da Plugga com projeto da Waze não aborta o deploy, a conta fica sem projeto e a de projeto da mesma empresa é vinculada", async () => {
      const projetoDaWaze = (await prisma.obra.create({ data: { companyId: "waze", nome: `${marca} projeto da Waze (130000)` } })).id;
      const coerente = await aprovado("admin", true, obras.a);
      const incoerente = await aprovado("admin", true);
      // O estado de antes do vínculo: só esta preparação roda em réplica (que desliga também as FKs).
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = ${projetoDaWaze}::uuid WHERE id = ${incoerente}::uuid`;
        await tx.$executeRaw`UPDATE public.lancamentos SET obra_id = NULL WHERE pedido_de_compra_id IN (${coerente}::uuid, ${incoerente}::uuid)`;
      });
      // No deploy o gatilho do projeto ainda não existe quando o backfill roda; aqui só ele sai do caminho, e as FKs ficam ligadas.
      const comFks = () => prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("ALTER TABLE public.lancamentos DISABLE TRIGGER lancamentos_projeto_na_troca");
        await tx.$executeRawUnsafe(backfill);
        await tx.$executeRawUnsafe("ALTER TABLE public.lancamentos ENABLE TRIGGER lancamentos_projeto_na_troca");
      });
      await expect(comFks()).resolves.not.toThrow();
      expect((await contaDo(coerente)).obraId).toBe(obras.a);
      expect((await contaDo(incoerente)).obraId).toBeNull();
      await comFks();
      expect((await contaDo(coerente)).obraId).toBe(obras.a);
      expect((await contaDo(incoerente)).obraId).toBeNull();
    }, PRAZO_MS);

    it("a conta da compra nunca troca de projeto: nem para outro, nem para nenhum, nem a sem projeto ganha um; pelo pool também", async () => {
      const id = await aprovado("admin", true, obras.a);
      const semProjeto = await aprovado("admin", true);
      const conta = await contaDo(id);
      const outra = await contaDo(semProjeto);
      await expect(mudarProjeto(conta.id, obras.b)).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
      await expect(mudarProjeto(conta.id, null)).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
      await expect(mudarProjeto(outra.id, obras.a)).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
      await expect(comoRuntime("admin", (tx) => tx.$executeRaw`UPDATE public.lancamentos SET obra_id = ${obras.b}::uuid WHERE id = ${conta.id}::uuid`))
        .rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
      expect((await contaDo(id)).obraId).toBe(obras.a);
      expect((await contaDo(semProjeto)).obraId).toBeNull();
      // O resto da conta segue editável como sempre (o gatilho só olha o projeto).
      await prisma.lancamento.update({ where: { id: conta.id }, data: { observacao: "classificada depois" } });
    }, PRAZO_MS);

    it("o INSERT direto de conta da compra só vale com o projeto do pedido: sem projeto, com outro ou em pedido sem projeto é recusado, pelo dono e pelo pool", async () => {
      const novoPedido = (titulo: string, obraId?: string) => como("admin", () => compras(true).criar(criarPedidoDeCompraSchema.parse({
        empresa: "plugga", titulo: `${marca} ${titulo}`, ...(obraId ? { destino: "obra", obraId } : { destino: "interno" }), itens: [{ descricao: "Cabo", quantidade: "1" }], prazoEntregaDesejado: "2026-12-10",
      }), pessoas.admin, AGORA));
      const dados = (pedidoDeCompraId: string, obraId: string | null) => ({
        tipo: "saida" as const, companyId: "plugga", fornecedorId, descricao: `${marca} conta avulsa do pedido`, valor: "1.00", vencimento: AGORA, etapa: "aberta" as const,
        origem: "pedido_de_compra" as const, pedidoDeCompraId, obraId,
      });
      const pedidoComProjeto = await novoPedido("insert direto com projeto", obras.a);
      const pedidoSemProjeto = await novoPedido("insert direto sem projeto");
      const RECUSA = /PROJETO_DA_CONTA_DA_COMPRA_E_O_DO_PEDIDO/;
      // Pelo dono: sem o projeto do pedido, com outro projeto, e projeto em pedido que não tem.
      await expect(prisma.lancamento.create({ data: dados(pedidoComProjeto, null) })).rejects.toThrow(RECUSA);
      await expect(prisma.lancamento.create({ data: dados(pedidoComProjeto, obras.b) })).rejects.toThrow(RECUSA);
      await expect(prisma.lancamento.create({ data: dados(pedidoSemProjeto, obras.a) })).rejects.toThrow(RECUSA);
      // Pelo pool da aplicação, em quem tem a tela do Financeiro.
      await expect(comoRuntime("admin", (tx) => tx.$executeRaw`
        INSERT INTO public.lancamentos (tipo, company_id, fornecedor_id, descricao, valor, vencimento, etapa, origem, pedido_de_compra_id, obra_id, updated_at)
        VALUES ('saida', 'plugga', ${fornecedorId}::uuid, 'x', 1, now(), 'aberta', 'pedido_de_compra', ${pedidoComProjeto}::uuid, NULL, now())`)).rejects.toThrow(RECUSA);
      expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: { in: [pedidoComProjeto, pedidoSemProjeto] } } })).toBe(0);
      // O projeto do pedido, e nenhum projeto no pedido sem, passam (mesmo com o projeto desativado depois do pedido).
      await prisma.obra.update({ where: { id: obras.a }, data: { ativa: false } });
      try {
        await expect(prisma.lancamento.create({ data: dados(pedidoComProjeto, obras.a), select: { id: true } })).resolves.toMatchObject({ id: expect.any(String) });
      } finally {
        await prisma.obra.update({ where: { id: obras.a }, data: { ativa: true } });
      }
      await expect(prisma.lancamento.create({ data: dados(pedidoSemProjeto, null), select: { id: true } })).resolves.toMatchObject({ id: expect.any(String) });
    }, PRAZO_MS);

    it("o INSERT direto de conta da compra só vale na empresa do pedido, mesmo sem projeto: conta da Waze para pedido interno da Plugga é recusada, pelo dono e pelo pool; a aprovação segue", async () => {
      const novoPedido = (titulo: string, obraId?: string) => como("admin", () => compras(true).criar(criarPedidoDeCompraSchema.parse({
        empresa: "plugga", titulo: `${marca} ${titulo}`, ...(obraId ? { destino: "obra", obraId } : { destino: "interno" }), itens: [{ descricao: "Cabo", quantidade: "1" }], prazoEntregaDesejado: "2026-12-10",
      }), pessoas.admin, AGORA));
      const dados = (companyId: string, pedidoDeCompraId: string, obraId: string | null) => ({
        tipo: "saida" as const, companyId, fornecedorId, descricao: `${marca} conta avulsa de outra empresa`, valor: "1.00", vencimento: AGORA, etapa: "aberta" as const,
        origem: "pedido_de_compra" as const, pedidoDeCompraId, obraId,
      });
      const RECUSA = /EMPRESA_DA_CONTA_DA_COMPRA_E_A_DO_PEDIDO/;
      const pedidoInterno = await novoPedido("insert direto de outra empresa, interno");
      const pedidoComProjeto = await novoPedido("insert direto de outra empresa, com projeto", obras.a);
      // Os dois sem projeto na conta (interno) ou com o projeto do pedido: só a empresa da conta é a errada.
      await expect(prisma.lancamento.create({ data: dados("waze", pedidoInterno, null) })).rejects.toThrow(RECUSA);
      await expect(prisma.lancamento.create({ data: dados("waze", pedidoComProjeto, obras.a) })).rejects.toThrow();
      // Pelo pool da aplicação, em quem tem Contas a pagar (o pool não lê o pedido: quem decide é o gatilho).
      await expect(comoRuntime("contasAPagar", (tx) => tx.$executeRaw`
        INSERT INTO public.lancamentos (tipo, company_id, fornecedor_id, descricao, valor, vencimento, etapa, origem, pedido_de_compra_id, obra_id, updated_at)
        VALUES ('saida', 'waze', ${fornecedorId}::uuid, 'x', 1, now(), 'aberta', 'pedido_de_compra', ${pedidoInterno}::uuid, NULL, now())`)).rejects.toThrow(RECUSA);
      expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: { in: [pedidoInterno, pedidoComProjeto] } } })).toBe(0);
      // A empresa do pedido passa; e a aprovação normal, que cria a conta pela função, também.
      await expect(prisma.lancamento.create({ data: dados("plugga", pedidoInterno, null), select: { id: true } })).resolves.toMatchObject({ id: expect.any(String) });
      const aprovada = await aprovado("admin", true, obras.a);
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: aprovada }, select: { companyId: true, obraId: true } }))).toEqual({ companyId: "plugga", obraId: obras.a });
    }, PRAZO_MS);
  });

  describe("pedido com conta não muda de destino, projeto nem empresa (Centro de custo, PLU-362)", () => {
    const MENSAGEM = "O destino, o projeto e a empresa do pedido não mudam depois que a conta a pagar dele foi gerada: ela já está no centro de custo do projeto.";
    const editar = (id: string, dados: unknown, comConta = true) =>
      como("admin", () => compras(comConta).editar(id, editarPedidoDeCompraSchema.parse(dados), pessoas.admin, AGORA));
    const doPedido = (id: string) => prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id }, select: { destino: true, obraId: true, companyId: true, titulo: true } });
    const pedidoDe = (obraId: string | undefined, titulo: string) => como("admin", () => compras(true).criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} ${titulo}`, ...(obraId ? { destino: "obra", obraId } : { destino: "interno" }), itens: [{ descricao: "Cabo", quantidade: "1" }], prazoEntregaDesejado: "2026-12-10",
    }), pessoas.admin, AGORA));

    it("antes da conta o pedido troca de projeto e de destino à vontade", async () => {
      const id = await pedidoDe(obras.a, "troca antes");
      await editar(id, { obraId: obras.b });
      expect(await doPedido(id)).toMatchObject({ destino: "obra", obraId: obras.b });
      await editar(id, { destino: "interno" });
      expect(await doPedido(id)).toMatchObject({ destino: "interno", obraId: null });
    }, PRAZO_MS);

    it("depois da conta, a API recusa trocar o projeto, o destino ou a empresa, com mensagem clara, e a conta e o pedido ficam como estão", async () => {
      const id = await aprovado("admin", true, obras.a);
      const antes = await doPedido(id);
      for (const dados of [{ obraId: obras.b }, { destino: "interno" }, { empresa: "waze" }]) {
        await expect(editar(id, dados), JSON.stringify(dados)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MENSAGEM });
      }
      expect(await doPedido(id)).toEqual(antes);
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: id } })).obraId).toBe(obras.a);
      // Repetir o mesmo valor e mudar o resto vale: o formulário reenvia o destino, e o título segue editável.
      await editar(id, { obraId: obras.a, destino: "obra", empresa: "plugga", titulo: `${marca} cabos renomeado` });
      expect(await doPedido(id)).toMatchObject({ destino: "obra", obraId: obras.a, companyId: "plugga", titulo: `${marca} cabos renomeado` });
    }, PRAZO_MS);

    it("o pedido de destino interno também fica: sem projeto, a conta nascida dele não pode virar conta de projeto por troca do pedido", async () => {
      const id = await aprovado("admin", true);
      await expect(editar(id, { destino: "obra", obraId: obras.a })).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MENSAGEM });
      expect(await doPedido(id)).toMatchObject({ destino: "interno", obraId: null });
    }, PRAZO_MS);

    it("mesmo que Compras não consulte o Financeiro, a conta que já existe segura o pedido do mesmo jeito (o aviso do banco vira a mesma resposta)", async () => {
      const id = await aprovado("admin", true, obras.a);
      await expect(editar(id, { obraId: obras.b }, false)).rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MENSAGEM });
      expect((await doPedido(id)).obraId).toBe(obras.a);
    }, PRAZO_MS);

    it("o pedido aprovado sem conta (de antes do Financeiro) ainda troca de projeto", async () => {
      const id = await aprovado("admin", false, obras.a);
      expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: id } })).toBe(0);
      await editar(id, { obraId: obras.b }, false);
      expect((await doPedido(id)).obraId).toBe(obras.b);
    }, PRAZO_MS);

    it("o banco recusa por qualquer caminho: dono, pool da aplicação e comprador só com Compras; o resto do pedido segue livre", async () => {
      const id = await aprovado("comprador", true, obras.a);
      await expect(prisma.pedidoDeCompra.update({ where: { id }, data: { obraId: obras.b } })).rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      await expect(prisma.pedidoDeCompra.update({ where: { id }, data: { companyId: "waze" } })).rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      await expect(prisma.pedidoDeCompra.update({ where: { id }, data: { destino: "interno", obraId: null } })).rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      await expect(comoRuntime("comprador", (tx) => tx.$executeRaw`UPDATE public.pedidos_de_compra SET obra_id = ${obras.b}::uuid WHERE id = ${id}::uuid`)).rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      expect((await doPedido(id)).obraId).toBe(obras.a);
      // O que a conta não herdou segue editável.
      await prisma.pedidoDeCompra.update({ where: { id }, data: { titulo: `${marca} só o título` } });
      expect((await doPedido(id)).titulo).toBe(`${marca} só o título`);
    }, PRAZO_MS);
  });

  describe("contas da compra antigas e o projeto (Centro de custo, PLU-362)", () => {
    /** O trecho de uma migration entre `-- <marca>:inicio` e `-- <marca>:fim`: o que roda no deploy é o que o teste exercita. */
    const trecho = (migration: string, nome: string) => {
      const sql = readFileSync(new URL(`../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8");
      const inicio = sql.indexOf(`-- ${nome}:inicio`);
      const fim = sql.indexOf(`-- ${nome}:fim`);
      if (inicio < 0 || fim < inicio) throw new Error(`trecho ${nome} não achado em ${migration}`);
      return sql.slice(sql.indexOf("\n", inicio) + 1, fim);
    };
    const refazerBackfill = trecho("20261129190000_projeto_das_contas_da_compra_na_mesma_empresa", "backfill");
    const desfazer = trecho("20261129200000_conta_da_compra_com_entrada_no_estoque_sai_do_projeto", "desfazer");
    /** Pelo dono, sem réplica: as FKs e os gatilhos ficam ligados, como no deploy. */
    const rodar = (sql: string) => prisma.$executeRawUnsafe(sql);
    const contaDe = (pedidoId: string) => prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: pedidoId } });
    const mudarProjeto = (id: string, obraId: string | null) => prisma.$executeRaw`UPDATE public.lancamentos SET obra_id = ${obraId}::uuid WHERE id = ${id}::uuid`;
    const semProjeto = async () => como("admin", () => prisma.comContexto((tx) => tx.$queryRaw<{ pedido_id: string; motivo: string; empresa: string; projeto_empresa: string }[]>`
      SELECT pedido_id, motivo, empresa, projeto_empresa FROM plugga_security.contas_da_compra_sem_projeto()`));
    /** O estado de antes do vínculo: o pedido com o projeto dado (se for dado) e a conta sem projeto, como o banco a deixava. Só esta preparação roda em réplica. */
    const comoAntes = (pedidoId: string, projetoDoPedido?: string) => prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      if (projetoDoPedido) await tx.$executeRaw`UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = ${projetoDoPedido}::uuid WHERE id = ${pedidoId}::uuid`;
      await tx.$executeRaw`UPDATE public.lancamentos SET obra_id = NULL WHERE pedido_de_compra_id = ${pedidoId}::uuid`;
    });

    it("o backfill refeito, com as FKs e os gatilhos ligados, vincula a conta de projeto da mesma empresa, deixa sem projeto (e listada) a de projeto de outra empresa, e repetir não muda nada", async () => {
      const projetoDaWaze = (await prisma.obra.create({ data: { companyId: "waze", nome: `${marca} projeto da Waze` } })).id;
      const coerente = await aprovado("admin", true);
      const incoerente = await aprovado("admin", true);
      await comoAntes(coerente, obras.a);
      // Pedido da Plugga com projeto da Waze: o `obra_id` do pedido não tem amarra de empresa, a conta tem.
      await comoAntes(incoerente, projetoDaWaze);
      expect((await contaDe(incoerente)).companyId).toBe("plugga");
      await expect(rodar(refazerBackfill)).resolves.not.toThrow();
      expect((await contaDe(coerente)).obraId).toBe(obras.a);
      expect((await contaDe(incoerente)).obraId).toBeNull();
      const lista = (await semProjeto()).filter((l) => [coerente, incoerente].includes(l.pedido_id));
      expect(lista).toEqual([{ pedido_id: incoerente, motivo: "projeto_de_outra_empresa", empresa: "plugga", projeto_empresa: "waze" }]);
      // Repetir não muda nada, e o gatilho do projeto voltou: a conta da compra segue imutável nele.
      const antes = await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [coerente, incoerente] } }, orderBy: { id: "asc" } });
      await rodar(refazerBackfill);
      expect(await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [coerente, incoerente] } }, orderBy: { id: "asc" } })).toEqual(antes);
      const [gatilho] = await prisma.$queryRaw<{ tgenabled: string }[]>`SELECT tgenabled::text FROM pg_trigger WHERE tgname = 'lancamentos_projeto_na_troca' AND tgrelid = 'public.lancamentos'::regclass`;
      expect(gatilho?.tgenabled).toBe("O");
      await expect(mudarProjeto((await contaDe(coerente)).id, obras.b)).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
      // A lista é de quem tem Contas a pagar ou o Centro de custo: quem só tem Compras não a lê.
      expect(await comoRuntime("comprador", (tx) => tx.$queryRaw`SELECT conta_id FROM plugga_security.contas_da_compra_sem_projeto()`)).toEqual([]);
      // Quem tem SÓ o Centro de custo não lê as contas sem projeto (número, valor, cancelamento): isso é de Contas a pagar.
      expect(await comoRuntime("soCentro", (tx) => tx.$queryRaw`SELECT conta_id FROM plugga_security.contas_da_compra_sem_projeto()`)).toEqual([]);
      expect((await comoRuntime("contasAPagar", (tx) => tx.$queryRaw<{ pedido_id: string }[]>`SELECT pedido_id FROM plugga_security.contas_da_compra_sem_projeto()`)).map((l) => l.pedido_id)).toContain(incoerente);
      expect((await comoRuntime("admin", (tx) => tx.$queryRaw<{ pedido_id: string }[]>`SELECT pedido_id FROM plugga_security.contas_da_compra_sem_projeto()`)).map((l) => l.pedido_id)).toContain(incoerente);
    }, PRAZO_MS);

    it("o diagnóstico separa o pedido de OUTRA empresa: pedido e conta de empresas diferentes é `pedido_de_outra_empresa`, mesmo com o projeto da empresa da conta; o backfill não as liga", async () => {
      const projetoDaWaze = (await prisma.obra.create({ data: { companyId: "waze", nome: `${marca} projeto da Waze (pedido de outra empresa)` } })).id;
      const peloProjeto = await aprovado("admin", true);
      const peloPedido = await aprovado("admin", true);
      const peloPedidoEPeloProjeto = await aprovado("admin", true);
      await comoAntes(peloProjeto, projetoDaWaze);
      // Pedido da Waze com o projeto da Plugga (a empresa da conta): o projeto não destoa da conta, o pedido sim.
      await comoAntes(peloPedido, obras.a);
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`UPDATE public.pedidos_de_compra SET company_id = 'waze' WHERE id = ${peloPedido}::uuid`;
      });
      await comoAntes(peloPedidoEPeloProjeto, projetoDaWaze);
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`UPDATE public.pedidos_de_compra SET company_id = 'waze' WHERE id = ${peloPedidoEPeloProjeto}::uuid`;
      });
      await expect(rodar(refazerBackfill)).resolves.not.toThrow();
      for (const pedido of [peloProjeto, peloPedido, peloPedidoEPeloProjeto]) expect((await contaDe(pedido)).obraId).toBeNull();
      const lista = (await semProjeto()).filter((l) => [peloProjeto, peloPedido, peloPedidoEPeloProjeto].includes(l.pedido_id));
      const motivo = (pedido: string) => lista.find((l) => l.pedido_id === pedido)?.motivo;
      expect(motivo(peloProjeto)).toBe("projeto_de_outra_empresa");
      expect(motivo(peloPedido)).toBe("pedido_de_outra_empresa");
      expect(motivo(peloPedidoEPeloProjeto)).toBe("pedido_de_outra_empresa");
      // Mesma exigência de antes: só quem tem Contas a pagar lê; quem só tem o Centro de custo ou só Compras, não.
      expect(await comoRuntime("soCentro", (tx) => tx.$queryRaw`SELECT conta_id FROM plugga_security.contas_da_compra_sem_projeto()`)).toEqual([]);
      expect(await comoRuntime("comprador", (tx) => tx.$queryRaw`SELECT conta_id FROM plugga_security.contas_da_compra_sem_projeto()`)).toEqual([]);
      expect((await comoRuntime("contasAPagar", (tx) => tx.$queryRaw<{ pedido_id: string }[]>`SELECT pedido_id FROM plugga_security.contas_da_compra_sem_projeto()`)).map((l) => l.pedido_id)).toContain(peloPedido);
    }, PRAZO_MS);

    it("a consulta de leitura pré-deploy do roteiro (ops/centro-de-custo-contas-sem-projeto.md), em transação somente leitura, conta e lista os três motivos", async () => {
      const roteiro = readFileSync(new URL("../../../ops/centro-de-custo-contas-sem-projeto.md", import.meta.url), "utf8").split(String.fromCharCode(13)).join("");
      const delimitador = "`".repeat(3);
      const inicio = roteiro.indexOf(delimitador + "sql", roteiro.indexOf("## Antes do deploy"));
      const bloco = roteiro.slice(roteiro.indexOf("\n", inicio) + 1, roteiro.indexOf(delimitador, inicio + 3));
      expect(bloco.startsWith("BEGIN READ ONLY;")).toBe(true);
      expect(bloco.trimEnd().endsWith("ROLLBACK;")).toBe(true);
      expect(bloco).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|TRUNCATE)\b/i);
      // O que roda é o trecho do meio, dentro de uma transação somente leitura (o BEGIN e o ROLLBACK são do psql).
      const [contagemSql, listaSql] = bloco.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n")
        .replace("BEGIN READ ONLY;", "").replace("ROLLBACK;", "").split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
      expect(listaSql).toBeDefined();

      const projetoDaWaze = (await prisma.obra.create({ data: { companyId: "waze", nome: `${marca} projeto da Waze (pré-deploy)` } })).id;
      const item = await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `W4-${marca.slice(3).toUpperCase()}`, nome: `${marca} cabo do estoque (pré-deploy)`, categoria: "outros", unidade: "un" } });
      const legado = (pedidoId: string, parcial: { obraId?: string; companyId?: string }) => prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.pedidoDeCompra.update({ where: { id: pedidoId }, data: { destino: "obra", ...(parcial.obraId ? { obraId: parcial.obraId } : {}), ...(parcial.companyId ? { companyId: parcial.companyId } : {}) } });
      });
      const comEntrada = await aprovado("admin", true, obras.a);
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.movimentacaoDeEstoque.create({ data: { itemId: item.id, tipo: "entrada", origem: "compra", pedidoId: comEntrada, data: AGORA, quantidade: "10", saldoDepois: "10", registradaPorId: pessoas.admin.id, registradaEm: AGORA } });
      });
      const doProjetoDeOutraEmpresa = await aprovado("admin", true);
      await legado(doProjetoDeOutraEmpresa, { obraId: projetoDaWaze });
      const doPedidoDeOutraEmpresa = await aprovado("admin", true);
      await legado(doPedidoDeOutraEmpresa, { obraId: obras.a, companyId: "waze" });
      const normal = await aprovado("admin", true, obras.a);
      const numeroDe = async (id: string) => (await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id }, select: { numero: true } })).numero;

      const { contagem, lista } = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const contagem = await tx.$queryRawUnsafe<Record<string, bigint>[]>(contagemSql!);
        const lista = await tx.$queryRawUnsafe<{ conta: number; pedido: number; empresa_da_conta: string; empresa_do_pedido: string; empresa_do_projeto: string; motivo: string }[]>(listaSql!);
        return { contagem: contagem[0]!, lista };
      });
      const nossos = await Promise.all([comEntrada, doProjetoDeOutraEmpresa, doPedidoDeOutraEmpresa, normal].map(numeroDe));
      const daLista = (n: number) => lista.find((l) => l.pedido === n);
      expect(daLista(nossos[0]!)).toMatchObject({ motivo: "entrada_no_estoque", empresa_da_conta: "plugga", empresa_do_pedido: "plugga", empresa_do_projeto: "plugga" });
      expect(daLista(nossos[1]!)).toMatchObject({ motivo: "projeto_de_outra_empresa", empresa_da_conta: "plugga", empresa_do_pedido: "plugga", empresa_do_projeto: "waze" });
      expect(daLista(nossos[2]!)).toMatchObject({ motivo: "pedido_de_outra_empresa", empresa_da_conta: "plugga", empresa_do_pedido: "waze", empresa_do_projeto: "plugga" });
      expect(daLista(nossos[3]!)).toBeUndefined();
      // A contagem é a da lista, motivo a motivo, e a soma dos três grupos é o tamanho dela.
      const quantos = (motivo: string) => lista.filter((l) => l.motivo === motivo).length;
      expect(Number(contagem.a_com_entrada_no_estoque)).toBe(quantos("entrada_no_estoque"));
      expect(Number(contagem.b_pedido_de_outra_empresa)).toBe(quantos("pedido_de_outra_empresa"));
      expect(Number(contagem.c_projeto_de_outra_empresa)).toBe(quantos("projeto_de_outra_empresa"));
      expect(Number(contagem.a_com_entrada_e_saida_do_mesmo_item_para_o_projeto)).toBeLessThanOrEqual(Number(contagem.a_com_entrada_no_estoque));
      expect(Number(contagem.a_com_entrada_no_estoque) + Number(contagem.b_pedido_de_outra_empresa) + Number(contagem.c_projeto_de_outra_empresa)).toBe(lista.length);
    }, PRAZO_MS);

    it("a conta de pedido que deu entrada no estoque sai do projeto (com o motivo na linha do tempo), a outra fica, repetir não muda nada e o backfill não a revincula", async () => {
      const item = await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `W3-${marca.slice(3).toUpperCase()}`, nome: `${marca} cabo do estoque`, categoria: "outros", unidade: "un" } });
      // O legado: a entrada por compra em pedido de projeto, que hoje o banco recusa (só a preparação roda em réplica).
      const entradaPorCompra = (pedidoId: string) => prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.movimentacaoDeEstoque.create({ data: { itemId: item.id, tipo: "entrada", origem: "compra", pedidoId, data: AGORA, quantidade: "10", saldoDepois: "10", registradaPorId: pessoas.admin.id, registradaEm: AGORA } });
      });
      const duplicada = await aprovado("admin", true, obras.a);
      const normal = await aprovado("admin", true, obras.a);
      const internaComEntrada = await aprovado("admin", true);
      await entradaPorCompra(duplicada);
      await entradaPorCompra(internaComEntrada);
      expect((await contaDe(duplicada)).obraId).toBe(obras.a);

      await rodar(desfazer);
      expect((await contaDe(duplicada)).obraId).toBeNull();
      expect((await contaDe(normal)).obraId).toBe(obras.a);
      expect((await contaDe(internaComEntrada)).obraId).toBeNull();
      // O pedido segue no projeto; a conta, não.
      expect((await prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id: duplicada }, select: { obraId: true } })).obraId).toBe(obras.a);
      // O motivo na linha do tempo da conta, e só nas desfeitas.
      const conta = await contaDe(duplicada);
      const eventos = await prisma.historicoDeLancamento.findMany({ where: { lancamentoId: { in: [conta.id, (await contaDe(normal)).id] }, tipo: "projeto_alterado" } });
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toMatchObject({ lancamentoId: conta.id, porId: null, dados: { de: { id: obras.a, nome: `${marca} projeto A` }, para: null, motivo: "entrada_no_estoque" },
        texto: "O pedido desta conta deu entrada no estoque; a conta saiu do projeto para conferência." });
      const ficha = await como("admin", () => financeiro.obter(conta.id, papel, AGORA));
      expect(ficha.linhaDoTempo.find((e) => e.tipo === "projeto_alterado")?.resumo).toBe(`Projeto retirado: ${marca} projeto A`);
      // A equipe as acha pela consulta, com o motivo.
      const faltam = (await semProjeto()).filter((l) => [duplicada, normal, internaComEntrada].includes(l.pedido_id));
      expect(faltam).toEqual([{ pedido_id: duplicada, motivo: "entrada_no_estoque", empresa: "plugga", projeto_empresa: "plugga" }]);
      // O projeto não soma mais a conta (o material segue pela saída do estoque), e o pedido dela aparece sem conta no projeto.
      const noProjeto = (await como("admin", () => prisma.comContexto((tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.centro_de_custo_lancamentos(${obras.a}::uuid)`)))
        .map((l) => l.id);
      expect(noProjeto).toContain((await contaDe(normal)).id);
      expect(noProjeto).not.toContain(conta.id);
      const compras = await como("admin", () => prisma.comContexto((tx) => tx.$queryRaw<{ id: string; conta_numero: number | null }[]>`SELECT id, conta_numero FROM plugga_security.centro_de_custo_compras(${obras.a}::uuid)`));
      expect(compras.find((c) => c.id === duplicada)?.conta_numero).toBeNull();
      expect(compras.find((c) => c.id === normal)?.conta_numero).toBe((await contaDe(normal)).numero);

      // Repetir não muda nada (nem repete o item da linha do tempo), o backfill refeito não a revincula, e o gatilho voltou.
      const antes = await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [duplicada, normal, internaComEntrada] } }, orderBy: { id: "asc" } });
      await rodar(desfazer);
      await rodar(refazerBackfill);
      expect(await prisma.lancamento.findMany({ where: { pedidoDeCompraId: { in: [duplicada, normal, internaComEntrada] } }, orderBy: { id: "asc" } })).toEqual(antes);
      expect(await prisma.historicoDeLancamento.count({ where: { lancamentoId: conta.id, tipo: "projeto_alterado" } })).toBe(1);
      const [gatilho] = await prisma.$queryRaw<{ tgenabled: string }[]>`SELECT tgenabled::text FROM pg_trigger WHERE tgname = 'lancamentos_projeto_na_troca' AND tgrelid = 'public.lancamentos'::regclass`;
      expect(gatilho?.tgenabled).toBe("O");
      await expect(mudarProjeto((await contaDe(normal)).id, obras.b)).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA/);
    }, PRAZO_MS);
  });

  describe("entrada no estoque e conta da compra contra a edição do pedido (Centro de custo, PLU-362, re-revisão)", () => {
    const MENSAGEM_DA_ENTRADA = "Este pedido já deu entrada no estoque e não pode virar pedido de projeto: o material já está no estoque e a conta a pagar dele contaria de novo no projeto. Para destinar a um projeto, abra um novo pedido.";
    const novoPedido = (titulo: string, obraId?: string) => como("admin", () => compras(true).criar(criarPedidoDeCompraSchema.parse({
      empresa: "plugga", titulo: `${marca} ${titulo}`, ...(obraId ? { destino: "obra", obraId } : { destino: "interno" }), itens: [{ descricao: "Cabo", quantidade: "1" }], prazoEntregaDesejado: "2026-12-10",
    }), pessoas.admin, AGORA));
    const doPedido = (id: string) => prisma.pedidoDeCompra.findUniqueOrThrow({ where: { id }, select: { destino: true, obraId: true } });
    type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
    let itemId: string;
    const entradaPorCompra = (cliente: Tx | PrismaService, pedidoId: string) =>
      cliente.movimentacaoDeEstoque.create({ data: { itemId, tipo: "entrada", origem: "compra", pedidoId, data: AGORA, quantidade: "10", saldoDepois: "10", registradaPorId: pessoas.admin.id, registradaEm: AGORA } });
    const esperar = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));
    /** Uma transação que faz o que `fazer` e segura a trava até `soltar()`; devolve quando já fez. */
    const segurando = async (fazer: (tx: Tx) => Promise<unknown>) => {
      let soltar!: () => void;
      const solta = new Promise<void>((resolver) => { soltar = resolver; });
      let feito!: () => void;
      const fez = new Promise<void>((resolver) => { feito = resolver; });
      const termino = prisma.$transaction(async (tx) => { await fazer(tx); feito(); await solta; }, { timeout: 30_000 });
      termino.catch(() => feito());
      await fez;
      return { soltar, termino };
    };
    /** Roda `outra` com a trava segura e confere que ela ESPEROU (não acabou antes de soltar). */
    const esperaAtePoder = async <T>(segurada: { soltar: () => void; termino: Promise<unknown> }, outra: () => Promise<T>) => {
      let acabou = false;
      const resultado = outra().then((r) => { acabou = true; return r; }, (e: unknown) => { acabou = true; throw e; });
      resultado.catch(() => undefined);
      await esperar(700);
      expect(acabou, "a segunda operação devia esperar a trava da primeira").toBe(false);
      segurada.soltar();
      await segurada.termino;
      return resultado;
    };

    beforeAll(async () => {
      itemId = (await prisma.itemDeEstoque.create({ data: { companyId: "plugga", codigo: `RR-${marca.slice(3).toUpperCase()}`, nome: `${marca} cabo da re-revisão`, categoria: "outros", unidade: "un" } })).id;
    }, PRAZO_MS);

    it("o pedido interno que já deu entrada no estoque não vira pedido de projeto (API 409 em português); sem entrada, vira", async () => {
      const comEntrada = await novoPedido("interno com entrada");
      const semEntrada = await novoPedido("interno sem entrada");
      await entradaPorCompra(prisma, comEntrada);
      await expect(como("admin", () => compras(true).editar(comEntrada, editarPedidoDeCompraSchema.parse({ destino: "obra", obraId: obras.a }), pessoas.admin, AGORA)))
        .rejects.toMatchObject({ codigo: "CONFLITO_ESTADO", message: MENSAGEM_DA_ENTRADA });
      expect(await doPedido(comEntrada)).toMatchObject({ destino: "interno", obraId: null });
      // O banco recusa por si, para quem escreve por fora da aplicação.
      await expect(prisma.$executeRaw`UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = ${obras.a}::uuid WHERE id = ${comEntrada}::uuid`).rejects.toThrow(/PEDIDO_COM_ENTRADA_NAO_VIRA_PROJETO/);
      // Título e outros campos seguem editáveis, e o pedido sem entrada vira projeto como sempre.
      await como("admin", () => compras(true).editar(comEntrada, editarPedidoDeCompraSchema.parse({ titulo: `${marca} interno com entrada, renomeado` }), pessoas.admin, AGORA));
      await como("admin", () => compras(true).editar(semEntrada, editarPedidoDeCompraSchema.parse({ destino: "obra", obraId: obras.a }), pessoas.admin, AGORA));
      expect(await doPedido(semEntrada)).toMatchObject({ destino: "obra", obraId: obras.a });
    }, PRAZO_MS);

    it("concorrência: a entrada em curso segura a troca do destino, que é recusada quando a entrada confirma", async () => {
      const id = await novoPedido("entrada primeiro");
      const entrada = await segurando(async (tx) => { await entradaPorCompra(tx, id); });
      await expect(esperaAtePoder(entrada, () => prisma.$executeRaw`UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = ${obras.a}::uuid WHERE id = ${id}::uuid`))
        .rejects.toThrow(/PEDIDO_COM_ENTRADA_NAO_VIRA_PROJETO/);
      expect(await doPedido(id)).toMatchObject({ destino: "interno", obraId: null });
      expect(await prisma.movimentacaoDeEstoque.count({ where: { pedidoId: id } })).toBe(1);
    }, PRAZO_MS);

    it("concorrência: a troca do destino em curso segura a entrada, que é recusada quando a troca confirma", async () => {
      const id = await novoPedido("troca primeiro");
      const troca = await segurando(async (tx) => { await tx.$executeRaw`UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = ${obras.a}::uuid WHERE id = ${id}::uuid`; });
      await expect(esperaAtePoder(troca, () => entradaPorCompra(prisma, id))).rejects.toThrow(/ENTRADA_EM_PEDIDO_DE_PROJETO/);
      expect(await doPedido(id)).toMatchObject({ destino: "obra", obraId: obras.a });
      expect(await prisma.movimentacaoDeEstoque.count({ where: { pedidoId: id } })).toBe(0);
    }, PRAZO_MS);

    const contaDireta = (pedidoDeCompraId: string, obraId: string | null) => ({
      tipo: "saida" as const, companyId: "plugga", fornecedorId, descricao: `${marca} conta direta concorrente`, valor: "1.00", vencimento: AGORA, etapa: "aberta" as const,
      origem: "pedido_de_compra" as const, pedidoDeCompraId, obraId,
    });

    it("concorrência: o INSERT da conta em curso segura a troca do projeto do pedido, que é recusada quando a conta confirma", async () => {
      const id = await novoPedido("conta primeiro", obras.a);
      const conta = await segurando(async (tx) => { await tx.lancamento.create({ data: contaDireta(id, obras.a) }); });
      await expect(esperaAtePoder(conta, () => prisma.$executeRaw`UPDATE public.pedidos_de_compra SET obra_id = ${obras.b}::uuid WHERE id = ${id}::uuid`))
        .rejects.toThrow(/DESTINO_DO_PEDIDO_COM_CONTA/);
      expect(await doPedido(id)).toMatchObject({ obraId: obras.a });
      expect((await prisma.lancamento.findUniqueOrThrow({ where: { pedidoDeCompraId: id } })).obraId).toBe(obras.a);
    }, PRAZO_MS);

    it("concorrência: a troca do projeto do pedido em curso segura o INSERT da conta, que relê o projeto novo e recusa o antigo", async () => {
      const id = await novoPedido("troca de projeto primeiro", obras.a);
      const troca = await segurando(async (tx) => { await tx.$executeRaw`UPDATE public.pedidos_de_compra SET obra_id = ${obras.b}::uuid WHERE id = ${id}::uuid`; });
      await expect(esperaAtePoder(troca, () => prisma.lancamento.create({ data: contaDireta(id, obras.a) }))).rejects.toThrow(/PROJETO_DA_CONTA_DA_COMPRA_E_O_DO_PEDIDO/);
      expect(await prisma.lancamento.count({ where: { pedidoDeCompraId: id } })).toBe(0);
      // Com o projeto novo, a conta nasce.
      await expect(prisma.lancamento.create({ data: contaDireta(id, obras.b), select: { id: true } })).resolves.toMatchObject({ id: expect.any(String) });
    }, PRAZO_MS);
  });
});
