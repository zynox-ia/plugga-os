import { randomBytes, randomUUID } from "node:crypto";

import { acaoDoLancamentoSchema, criarCobrancaSchema, criarContaAPagarSchema, editarLancamentoSchema, listarLancamentosQuerySchema, quadroFinanceiroQuerySchema } from "@plugga/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { AcessoNegado, Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { papelNoFinanceiro } from "../src/financeiro/financeiro.rules.js";
import { ReflexosDoLancamento } from "../src/financeiro/reflexo-do-lancamento.js";
import { PrismaFinanceiroRepository } from "../src/financeiro/prisma-financeiro.repository.js";
import { contextoBanco } from "../src/prisma/contexto-banco.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/**
 * Financeiro (PLU-336) contra o Postgres de verdade: numeração por tipo, guardas
 * do banco (categoria e conta da mesma empresa, campos imutáveis, uma cobrança
 * por competência), aprovação concorrente, cancelamento, filtros, metric cards e
 * quadro. O RLS por tipo fica em rls-permissoes.
 *
 *     pnpm --filter @plugga/api test:financeiro
 */
const HABILITADO = process.env.RUN_FINANCEIRO_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;
// 23/11/2026, 10h em Manaus.
const AGORA = new Date("2026-11-23T14:00:00Z");

describe.skipIf(!HABILITADO)("financeiro: lançamentos no Postgres", () => {
  const prisma = new PrismaService();
  const repositorio = new PrismaFinanceiroRepository(prisma, new AuditAppender());
  const marca = `fin-${randomUUID().slice(0, 8)}`;
  let principal: AuthPrincipal;
  // Sessão de verdade: as funções do banco que dão nome e UCs de cliente ao Financeiro conferem a tela pela sessão.
  const sessao = randomBytes(32).toString("hex");
  const comoAdmin = <T>(fazer: () => Promise<T>) => contextoBanco.run({ sessionHash: sessao, agentHash: undefined }, fazer);
  const papel = papelNoFinanceiro({ plataforma: "admin", departamentos: [] });
  const ids = { fornecedor: "", cliente: "", despesaPlugga: "", despesaWaze: "", receitaPlugga: "", contaPlugga: "", contaWaze: "", obra: "", obraWaze: "", obraInativa: "", obraOutra: "" };
  const comoRuntime = <T>(fazer: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE plugga_runtime");
    await tx.$executeRaw`SELECT set_config('plugga.session_hash', ${sessao}, true)`;
    return fazer(tx);
  });

  const novaConta = (dados: Record<string, unknown> = {}) => repositorio.criarContaAPagar(criarContaAPagarSchema.parse({
    empresa: "plugga", fornecedorId: ids.fornecedor, categoriaId: ids.despesaPlugga, contaCorrenteId: ids.contaPlugga,
    descricao: `${marca} conta`, valor: "100.00", vencimento: "2026-11-30", forma: "boleto", ...dados,
  }), principal);
  // A NF da cobrança é uma nota: as funções do banco que dão o cliente a ela conferem a tela pela sessão.
  const agir = (id: string, acao: unknown) => comoAdmin(() => repositorio.executarAcao(id, acaoDoLancamentoSchema.parse(acao), principal, papel, AGORA));
  const novaCobranca = async (competencia: string) => (await prisma.lancamento.create({
    data: { tipo: "entrada", companyId: "plugga", clientId: ids.cliente, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança ${competencia}`, valor: 50, vencimento: AGORA, competencia, etapa: "gerada", origem: "cobranca_manual" },
    select: { id: true },
  })).id;
  const listar = (q: Record<string, unknown> = {}) => repositorio.listar(listarLancamentosQuerySchema.parse({ busca: marca, ...q }), papel, AGORA);

  beforeAll(async () => {
    await prisma.$connect();
    const admin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    for (const id of ["plugga", "waze"]) await prisma.company.upsert({ where: { id }, create: { id, name: id }, update: {} });
    const pessoa = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: `${marca} Pessoa`, platformRoles: { create: { roleId: admin.id } } } });
    principal = { id: pessoa.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
    await prisma.session.create({ data: { userId: pessoa.id, tokenHash: sessao, expiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000) } });
    ids.fornecedor = (await prisma.fornecedor.create({ data: { nome: `${marca} Fornecedor`, categoria: "servico" } })).id;
    ids.cliente = (await prisma.client.create({ data: { name: `${marca} Cliente` } })).id;
    const categoria = (companyId: string, codigo: string, tipo: "receita" | "despesa") => prisma.categoriaFinanceira.create({
      data: { companyId, codigo, nome: `${marca} ${codigo}`, tipo, natureza: tipo === "receita" ? "receita" : "servico", grupoNome: "Teste" },
    });
    // Códigos com a marca no último nível, para não colidir com o seed.
    const sufixo = String(parseInt(marca.slice(4), 16) % 100_000);
    ids.despesaPlugga = (await categoria("plugga", `9.01.${sufixo}`, "despesa")).id;
    ids.despesaWaze = (await categoria("waze", `9.01.${sufixo}`, "despesa")).id;
    ids.receitaPlugga = (await categoria("plugga", `9.02.${sufixo}`, "receita")).id;
    ids.contaPlugga = (await prisma.contaCorrente.create({ data: { companyId: "plugga", omieCodigo: `${marca}-p`, nome: `${marca} conta P` } })).id;
    ids.contaWaze = (await prisma.contaCorrente.create({ data: { companyId: "waze", omieCodigo: `${marca}-w`, nome: `${marca} conta W` } })).id;
    // Projetos (obras) do centro de custo: dois ativos na Plugga, um na Waze e um inativo.
    const obra = (companyId: string, nome: string, ativa = true) => prisma.obra.create({ data: { companyId, nome: `${marca} ${nome}`, ativa } }).then((o) => o.id);
    ids.obra = await obra("plugga", "projeto A");
    ids.obraOutra = await obra("plugga", "projeto B");
    ids.obraWaze = await obra("waze", "projeto W");
    ids.obraInativa = await obra("plugga", "projeto inativo", false);
  }, PRAZO_MS);

  afterAll(async () => {
    // Lançamento não se apaga pela aplicação; o teardown, como dono do banco de teste, apaga o que criou.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      const lancamentos = { lancamento: { descricao: { startsWith: marca } } };
      // As NFs das cobranças são notas (PLU-361): saem antes dos lançamentos que elas citam.
      await tx.$executeRaw`DELETE FROM public.historico_de_nota_fiscal WHERE nota_fiscal_id IN (SELECT n.id FROM public.notas_fiscais n JOIN public.lancamentos l ON l.id = n.lancamento_id WHERE l.descricao LIKE ${`${marca}%`})`;
      await tx.$executeRaw`DELETE FROM public.notas_fiscais WHERE lancamento_id IN (SELECT id FROM public.lancamentos WHERE descricao LIKE ${`${marca}%`})`;
      await tx.omieEnvio.deleteMany({ where: lancamentos });
      await tx.omieLancamento.deleteMany({ where: lancamentos });
      await tx.anexoDeLancamento.deleteMany({ where: lancamentos });
      await tx.historicoDeLancamento.deleteMany({ where: lancamentos });
      await tx.ucDeLancamento.deleteMany({ where: lancamentos });
      await tx.consumerUnit.deleteMany({ where: { code: { startsWith: marca } } });
      await tx.baixaDoLancamento.deleteMany({ where: { lancamento: { descricao: { startsWith: marca } } } });
      await tx.lancamento.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.transferencia.deleteMany({ where: { descricao: { startsWith: marca } } });
      await tx.pedidoDeCompra.deleteMany({ where: { titulo: { startsWith: marca } } });
      await tx.obra.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.categoriaFinanceira.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.contaCorrente.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.fornecedor.deleteMany({ where: { nome: { startsWith: marca } } });
      await tx.client.deleteMany({ where: { name: { startsWith: marca } } });
    });
    await prisma.session.deleteMany({ where: { tokenHash: sessao } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  it("conta avulsa nasce aberta, com número da sequência da saída e evento sem texto livre", async () => {
    const a = await repositorio.obter(await novaConta(), papel, AGORA);
    const b = await repositorio.obter(await novaConta(), papel, AGORA);
    expect(a).toMatchObject({ tipo: "saida", etapa: "aberta", origem: { tipo: "avulsa", pedidoDeCompra: null }, valor: "100.00", vencimento: "2026-11-30" });
    // A sequência é global da saída: outra suíte no mesmo banco pode criar uma no meio.
    expect(Number(b.codigo.slice(3))).toBeGreaterThan(Number(a.codigo.slice(3)));
    expect(a.codigo).toMatch(/^CP-\d{4,}$/);
    expect(a.acoesPermitidas).toEqual(["aprovar", "cancelar", "recusar", "corrigir_valor"]);
    const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: a.id, eventName: "financeiro.lancamento.created" } });
    expect(evento.payload).toEqual({ tipo: "saida", origem: "avulsa" });
  }, PRAZO_MS);

  it("categoria e conta têm de ser da empresa e do tipo certos", async () => {
    await expect(novaConta({ categoriaId: ids.despesaWaze })).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(novaConta({ contaCorrenteId: ids.contaWaze })).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(novaConta({ categoriaId: ids.receitaPlugga })).rejects.toBeInstanceOf(RequisicaoInvalida);
  }, PRAZO_MS);

  it("o banco recusa categoria de outra empresa mesmo sem passar pela aplicação", async () => {
    await expect(prisma.lancamento.create({
      data: { tipo: "saida", companyId: "plugga", fornecedorId: ids.fornecedor, categoriaId: ids.despesaWaze, descricao: `${marca} x`, valor: 1, vencimento: AGORA, etapa: "aberta", origem: "avulsa" },
    })).rejects.toThrow();
  }, PRAZO_MS);

  it("conta sem categoria (CC14): nasce, aparece na lista e na ficha pedindo a classificação, é aprovada, e classificar é editar", async () => {
    const id = await novaConta({ categoriaId: undefined, descricao: `${marca} sem categoria` });
    const ficha = await repositorio.obter(id, papel, AGORA);
    expect(ficha.categoria).toBeNull();
    expect(ficha.pendencias[0]).toEqual({ texto: "Classificar a categoria", feito: false });
    expect((await listar({ busca: `${marca} sem categoria` })).itens.map((i) => [i.id, i.categoria])).toEqual([[id, null]]);
    await agir(id, { acao: "aprovar" });
    await repositorio.editar(id, { categoriaId: ids.despesaPlugga }, principal, papel);
    const classificada = await repositorio.obter(id, papel, AGORA);
    expect(classificada.categoria?.id).toBe(ids.despesaPlugga);
    expect(classificada.pendencias.map((p) => p.texto)).not.toContain("Classificar a categoria");
    // A categoria de outra empresa segue recusada na classificação.
    const outra = await novaConta({ categoriaId: undefined });
    await expect(repositorio.editar(outra, { categoriaId: ids.despesaWaze }, principal, papel)).rejects.toBeInstanceOf(RequisicaoInvalida);
  }, PRAZO_MS);

  it("a despesa pode ficar sem categoria (CC14); a cobrança não", async () => {
    const despesa = await novaConta();
    await prisma.$executeRaw`UPDATE public.lancamentos SET categoria_id = NULL WHERE id = ${despesa}::uuid`;
    // Classificar de novo vale; e a categoria de outra empresa segue recusada pela chave composta.
    await expect(prisma.$executeRaw`UPDATE public.lancamentos SET categoria_id = ${ids.despesaWaze}::uuid WHERE id = ${despesa}::uuid`).rejects.toThrow();
    await prisma.$executeRaw`UPDATE public.lancamentos SET categoria_id = ${ids.despesaPlugga}::uuid WHERE id = ${despesa}::uuid`;
    const cobranca = await novaCobranca("2026-09");
    await expect(prisma.$executeRaw`UPDATE public.lancamentos SET categoria_id = NULL WHERE id = ${cobranca}::uuid`).rejects.toThrow(/lancamentos_entrada_com_categoria/);
  }, PRAZO_MS);

  it("tipo, número, empresa e origem não mudam", async () => {
    const id = await novaConta();
    await expect(prisma.lancamento.update({ where: { id }, data: { numero: 999_999 } })).rejects.toThrow();
    await expect(prisma.lancamento.update({ where: { id }, data: { companyId: "waze", categoriaId: ids.despesaWaze, contaCorrenteId: ids.contaWaze } })).rejects.toThrow();
  }, PRAZO_MS);

  it("duas aprovações simultâneas: uma passa, a outra é conflito, e há um evento só", async () => {
    const id = await novaConta();
    const resultados = await Promise.allSettled([agir(id, { acao: "aprovar" }), agir(id, { acao: "aprovar" })]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultados.find((r) => r.status === "rejected")).toMatchObject({ reason: expect.any(EstadoInvalido) });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe.etapa).toBe("aprovada");
    expect(detalhe.marcos.aprovado?.por?.id).toBe(principal.id);
    expect(await prisma.eventLog.count({ where: { entityId: id, eventName: "financeiro.lancamento.aprovado" } })).toBe(1);
  }, PRAZO_MS);

  it("cancelar guarda o motivo e a etapa em que parou; o evento não leva o motivo", async () => {
    const id = await novaConta();
    await agir(id, { acao: "aprovar" });
    await agir(id, { acao: "cancelar", motivo: "Fatura duplicada" });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe).toMatchObject({ cancelado: true, etapa: "aprovada", prazo: null, acoesPermitidas: [], podeEditar: false });
    expect(detalhe.marcos.cancelado?.motivo).toBe("Fatura duplicada");
    const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.cancelado" } });
    expect(JSON.stringify(evento.payload)).not.toContain("duplicada");
    await expect(agir(id, { acao: "cancelar", motivo: "de novo" })).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(repositorio.editar(id, { descricao: `${marca} nova` }, principal, papel)).rejects.toBeInstanceOf(EstadoInvalido);
  }, PRAZO_MS);

  it("recusar a despesa cancela com o motivo digitado, e sem motivo é 400; a receita não se recusa; cancelar sem motivo guarda o texto padrão", async () => {
    const id = await novaConta();
    expect(() => acaoDoLancamentoSchema.parse({ acao: "recusar" })).toThrow();
    expect((await repositorio.obter(id, papel, AGORA)).cancelado).toBe(false);
    await agir(id, { acao: "recusar", motivo: "Fatura duplicada" });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe).toMatchObject({ cancelado: true, etapa: "aberta", acoesPermitidas: [], podeEditar: false });
    expect(detalhe.marcos.cancelado?.motivo).toBe("Fatura duplicada");
    // A recusa segue as regras do cancelamento: de novo, não.
    await expect(agir(id, { acao: "recusar", motivo: "de novo" })).rejects.toBeInstanceOf(EstadoInvalido);
    // Aprovada em outra aba: a recusa atrasada não cancela, e a gerência ainda pode cancelar.
    const aprovada = await novaConta();
    await agir(aprovada, { acao: "aprovar" });
    await expect(agir(aprovada, { acao: "recusar", motivo: "Tarde demais" })).rejects.toThrow("já foi aprovada");
    expect(await repositorio.obter(aprovada, papel, AGORA)).toMatchObject({ cancelado: false, etapa: "aprovada" });
    expect((await repositorio.obter(aprovada, papel, AGORA)).acoesPermitidas).not.toContain("recusar");
    expect((await repositorio.obter(aprovada, papel, AGORA)).acoesPermitidas).toContain("cancelar");
    // O motivo recusado entra nas opções da janela, como o do cancelamento.
    expect((await comoAdmin(() => repositorio.opcoes(papel))).motivosDeRecusa).toContain("Fatura duplicada");
    // Cancelar a despesa sem motivo (Centro de custo) segue valendo e grava o texto padrão, que as opções não oferecem.
    const outra = await novaConta();
    await agir(outra, { acao: "cancelar" });
    expect((await repositorio.obter(outra, papel, AGORA)).marcos.cancelado?.motivo).toBe("Cancelada sem motivo informado.");
    expect((await comoAdmin(() => repositorio.opcoes(papel))).motivosDeRecusa).not.toContain("Cancelada sem motivo informado.");
  }, PRAZO_MS);

  it("membro não aprova nem troca o fornecedor da conta aprovada (403, não 409)", async () => {
    const membro = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] });
    const id = await novaConta();
    await expect(repositorio.executarAcao(id, acaoDoLancamentoSchema.parse({ acao: "aprovar" }), principal, membro, AGORA)).rejects.toBeInstanceOf(AcessoNegado);
    await agir(id, { acao: "aprovar" });
    const outro = (await prisma.fornecedor.create({ data: { nome: `${marca} Outro`, categoria: "servico" } })).id;
    await expect(repositorio.editar(id, { fornecedorId: outro }, principal, membro)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(repositorio.editar(id, { vencimento: "2026-12-20" }, principal, membro)).rejects.toBeInstanceOf(AcessoNegado);
    // A ficha pode reenviar o formulário inteiro: o que não muda de valor não conta.
    await repositorio.editar(id, { fornecedorId: ids.fornecedor, contaCorrenteId: ids.contaPlugga, forma: "boleto", vencimento: "2026-11-30", descricao: `${marca} só o texto` }, principal, membro);
    const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.updated" }, orderBy: { occurredAt: "desc" } });
    expect(evento.payload).toEqual({ campos: ["descricao"] });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect([detalhe.favorecido.id, detalhe.vencimento, detalhe.etapa]).toEqual([ids.fornecedor, "2026-11-30", "aprovada"]);
    await repositorio.editar(id, { fornecedorId: outro }, principal, papel);
    expect((await repositorio.obter(id, papel, AGORA)).favorecido.id).toBe(outro);
  }, PRAZO_MS);

  let relogioDosAnexos = AGORA.getTime();
  const anexar = (id: string, tipo: "comprovante" | "nf" | "boleto" | "documento", baixa?: { paraBaixa: "pagamento" | "recebimento"; saldoEsperado?: string }) =>
    repositorio.registrarAnexo(id, tipo, { chave: `${marca}/${randomUUID()}.pdf`, nome: `${tipo}.pdf`, tamanho: 10, tipo: "application/pdf" }, principal, papel, new Date((relogioDosAnexos += 1_000)), baixa);

  it("anexo é escrita na tela do tipo: quem só consulta Contas a pagar não troca o comprovante, mesmo editando Contas a receber", async () => {
    const id = await novaConta();
    const soReceber = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", permissoes: { "financeiro.pagar": [] } }] });
    await expect(repositorio.registrarAnexo(id, "comprovante", { chave: `${marca}/${randomUUID()}.pdf`, nome: "c.pdf", tamanho: 10, tipo: "application/pdf" }, principal, soReceber, AGORA)).rejects.toBeInstanceOf(AcessoNegado);
    expect(await prisma.anexoDeLancamento.count({ where: { lancamentoId: id } })).toBe(0);
  }, PRAZO_MS);

  const pagarDespesa = () => ({ acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaPlugga, pagoEm: "2026-11-23" });
  const estorno = (pagamentoVisto: string) => ({ acao: "estornar_pagamento", pagamentoVisto, motivo: "  Conta errada  " });
  async function despesaPaga() {
    const id = await novaConta();
    await agir(id, { acao: "aprovar" });
    await anexar(id, "comprovante");
    await agir(id, pagarDespesa());
    return repositorio.obter(id, papel, AGORA);
  }

  it("estorno recusa despesa em aberto, cancelada, entrada e registro de pagamento incompleto", async () => {
    const id = await novaConta();
    const acao = estorno("antigo");
    await expect(agir(id, acao)).rejects.toThrow(/não está paga/);
    await agir(id, { acao: "aprovar" });
    await expect(agir(id, acao)).rejects.toThrow(/não está paga/);
    await agir(id, { acao: "cancelar" });
    await expect(agir(id, acao)).rejects.toThrow(/cancelado/);
    await expect(agir(await novaCobranca("2044-01"), acao)).rejects.toThrow(/despesa/);
    const incompleta = await novaConta();
    await prisma.lancamento.update({ where: { id: incompleta }, data: { etapa: "paga", aprovadoEm: AGORA } });
    expect((await repositorio.obter(incompleta, papel, AGORA)).acoesPermitidas).not.toContain(acao.acao);
    await expect(agir(incompleta, acao)).rejects.toBeInstanceOf(EstadoInvalido);
  }, PRAZO_MS);

  it.each(["tarifa_bancaria", "conciliacao"] as const)("estorno não reabre saída nascida no extrato (%s)", async (origem) => {
    const { id } = await prisma.lancamento.create({ data: {
      tipo: "saida", etapa: "paga", companyId: "plugga", fornecedorId: ids.fornecedor, categoriaId: ids.despesaPlugga,
      contaCorrenteId: ids.contaPlugga, origem, valor: 10, descricao: `${marca} extrato`, vencimento: AGORA, pagoEm: AGORA, pagamentoRegistradoEm: AGORA,
    } });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe.acoesPermitidas).not.toContain("estornar_pagamento");
    await expect(agir(id, estorno("antigo"))).rejects.toThrow(/extrato/);
  }, PRAZO_MS);

  it("estorno da despesa criada paga conserva a aprovação e reverte tudo se o reflexo falha", async () => {
    const id = await repositorio.criarContaAPagar(criarContaAPagarSchema.parse({
      empresa: "plugga", fornecedorId: ids.fornecedor, categoriaId: ids.despesaPlugga, contaCorrenteId: ids.contaPlugga,
      descricao: `${marca} nasceu paga`, valor: "27.43", vencimento: "2026-11-30", forma: "pix", status: "pago",
    }), principal, { id: randomUUID(), agora: AGORA, jaLiquidado: true, comprovante: { chave: `${marca}/${randomUUID()}`, nome: "c.pdf", tamanho: 1, tipo: "application/pdf" } });
    const antes = await repositorio.obter(id, papel, AGORA);
    expect(antes.marcos.aprovado?.por?.id).toBe(principal.id);
    const acao = estorno(antes.pagamentoVisto!);
    const reflexos = new ReflexosDoLancamento();
    reflexos.inscrever({ async aoMudar(tx, fato) {
      expect(fato).toMatchObject({ etapaAntes: "paga", mudanca: "pagamento_estornado" });
      expect((await tx.lancamento.findUniqueOrThrow({ where: { id } })).etapa).toBe("aprovada");
      throw new Error("Falha simulada");
    } });
    const comFalha = new PrismaFinanceiroRepository(prisma, new AuditAppender(), reflexos);
    await expect(comFalha.executarAcao(id, acaoDoLancamentoSchema.parse(acao), principal, papel, AGORA)).rejects.toThrow("Falha simulada");
    expect(await repositorio.obter(id, papel, AGORA)).toEqual(antes);
    expect(await prisma.eventLog.count({ where: { entityId: id, eventName: "financeiro.lancamento.pagamento_estornado" } })).toBe(0);
    await agir(id, acao);
    expect((await repositorio.obter(id, papel, AGORA)).marcos.aprovado).toEqual(antes.marcos.aprovado);
  }, PRAZO_MS);

  it("estorno de pagamento preserva a aprovação, o histórico e o arquivo, mas exige novo comprovante", async () => {
    const paga = await despesaPaga();
    const { id, pagamentoVisto } = paga;
    expect(paga.acoesPermitidas).toContain("estornar_pagamento");
    expect(pagamentoVisto).toBeTruthy();
    expect((await listar()).itens.find((l) => l.id === id)?.pagamentoVisto).toBe(pagamentoVisto);
    const acao = estorno(pagamentoVisto!);
    for (const dados of [{ motivo: "  " }, { motivo: undefined }, { pagamentoVisto: undefined }, { baixaId: randomUUID() }]) {
      expect(acaoDoLancamentoSchema.safeParse({ ...acao, ...dados }).success).toBe(false);
    }
    const membro = { ...papel, gerente: false };
    const detalhe = await repositorio.obter(id, membro, AGORA);
    expect(detalhe.acoesPermitidas).not.toContain(acao.acao);
    expect(detalhe.pagamentoVisto).toBeUndefined();
    for (const semPermissao of [membro, { ...papel, saidas: false }, { ...papel, soLe: ["saida" as const] }]) {
      await expect(repositorio.executarAcao(id, acaoDoLancamentoSchema.parse(acao), principal, semPermissao, AGORA)).rejects.toBeInstanceOf(AcessoNegado);
    }
    await agir(id, acao);
    const reaberta = await repositorio.obter(id, papel, AGORA);
    expect(reaberta).toMatchObject({ etapa: "aprovada", saldoEmAberto: "100.00", liquidadoEm: null, comprovanteAtual: null,
      marcos: { aprovado: paga.marcos.aprovado, pago: null } });
    expect(reaberta.linhaDoTempo).toContainEqual(expect.objectContaining({ tipo: "pagamento_estornado", texto: "Conta errada" }));
    const comprovanteId = paga.comprovanteAtual!.id;
    expect(await repositorio.arquivoDoAnexo(id, comprovanteId, papel)).toBeTruthy();
    expect(await prisma.historicoDeLancamento.findFirstOrThrow({ where: { lancamentoId: id, tipo: "pagamento_estornado" } })).toMatchObject({
      porId: principal.id, texto: "Conta errada", dados: { pagoEm: "2026-11-23", forma: "pix", valor: "100.00", contaCorrenteId: ids.contaPlugga, pagamentoRegistradoPorId: principal.id, comprovanteId },
    });
    expect((await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.pagamento_estornado" } })).payload).toEqual({ comMotivo: true });
    await expect(agir(id, { acao: "corrigir_valor", valor: "50.00", motivo: "Correção antiga" })).rejects.toBeInstanceOf(EstadoInvalido);
    await expect(agir(id, pagarDespesa())).rejects.toThrow(/comprovante/);
    await anexar(id, "comprovante");
    await agir(id, pagarDespesa());
    await expect(agir(id, acao)).rejects.toThrow(/atualize a página/i);
    expect((await repositorio.obter(id, papel, AGORA)).arquivos.find((a) => a.id === comprovanteId)?.nomePadronizado).toBeNull();
    expect((await repositorio.obter(id, papel, AGORA)).etapa).toBe("paga");
  }, PRAZO_MS);

  it.each(["estorno", "correção"])("estorno de pagamento concorrente com %s tem um vencedor", async (tipo) => {
    const { id, pagamentoVisto } = await despesaPaga();
    const acao = estorno(pagamentoVisto!);
    const outra = tipo === "estorno" ? acao : { acao: "corrigir_valor", saldoEsperado: "0.00", valor: "101.00", motivo: "Juros" };
    const resultado = await Promise.allSettled([agir(id, acao), agir(id, outra)]);
    expect(resultado.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultado.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(EstadoInvalido);
  }, PRAZO_MS);

  it("pagar exige o comprovante já anexado; trocar o comprovante guarda o anterior", async () => {
    const id = await novaConta();
    await agir(id, { acao: "aprovar" });
    const pagar = { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaPlugga, pagoEm: "2026-11-23" };
    await expect(agir(id, pagar)).rejects.toMatchObject({ detalhes: [{ campo: "comprovante" }] });
    await anexar(id, "comprovante");
    await anexar(id, "comprovante");
    await agir(id, pagar);
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe).toMatchObject({ etapa: "paga", liquidadoEm: "2026-11-23", marcos: { pago: { pagoEm: "2026-11-23" } }, anexos: 1 });
    expect(detalhe.arquivos?.map((a) => a.substituido === null)).toEqual([true, false]);
    // O download avulso do comprovante também sai com o nome padronizado.
    expect((await repositorio.arquivoDoAnexo(id, detalhe.comprovanteAtual!.id, papel)).nome).toBe(detalhe.comprovanteAtual!.nomePadronizado);
    expect(detalhe.comprovanteAtual?.nomePadronizado).toMatch(/^2026-11-23 · CP-\d{4,} · .* · R\$ 100,00\.pdf$/);
    expect(detalhe.linhaDoTempo?.map((e) => e.tipo)).toEqual(expect.arrayContaining(["pago", "anexo_substituido", "anexo_enviado", "aprovado", "criado"]));
    expect(detalhe.pendencias?.filter((p) => !p.feito).map((p) => p.texto)).toEqual(["Conciliar com o extrato"]);
    // O banco não deixa apagar nem alterar o anexo além de marcar a substituição.
    const anexo = await prisma.anexoDeLancamento.findFirstOrThrow({ where: { lancamentoId: id, substituidoEm: null } });
    await expect(prisma.anexoDeLancamento.delete({ where: { id: anexo.id } })).rejects.toThrow();
    await expect(prisma.anexoDeLancamento.update({ where: { id: anexo.id }, data: { arquivoNome: "x.pdf" } })).rejects.toThrow();
  }, PRAZO_MS);

  it("o comprovante enviado para pagar não troca o de uma conta que outra aba já pagou; a troca pela ficha segue valendo", async () => {
    const id = await novaConta();
    await agir(id, { acao: "aprovar" });
    await anexar(id, "comprovante");
    await agir(id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaPlugga, pagoEm: "2026-11-23" });
    const pago = (await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id;
    await expect(anexar(id, "comprovante", { paraBaixa: "pagamento" })).rejects.toMatchObject({ mensagemParaUsuario: "A conta já foi paga. O comprovante não foi enviado." });
    expect((await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id).toBe(pago);
    await anexar(id, "comprovante");
    expect((await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id).not.toBe(pago);
  }, PRAZO_MS);

  it("o comprovante enviado para receber não entra na cobrança já recebida, nem na que teve outra baixa depois de vista", async () => {
    const id = await novaCobranca("2031-07");
    await prisma.lancamento.update({ where: { id }, data: { etapa: "enviada" } });
    const receber = (valor: string, saldoEsperado: string) => agir(id, { acao: "registrar_recebimento", contaCorrenteId: ids.contaPlugga, recebidoEm: "2026-11-23", valor, saldoEsperado, ...(valor === saldoEsperado ? {} : { diferenca: { tipo: "falta_receber" } }) });
    await anexar(id, "comprovante", { paraBaixa: "recebimento", saldoEsperado: "50.00" });
    await receber("20.00", "50.00");
    const daPrimeira = (await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id;
    await expect(anexar(id, "comprovante", { paraBaixa: "recebimento", saldoEsperado: "50.00" })).rejects.toMatchObject({ mensagemParaUsuario: expect.stringContaining("O saldo desta cobrança mudou para") });
    expect((await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id).toBe(daPrimeira);
    await receber("30.00", "30.00");
    await expect(anexar(id, "comprovante", { paraBaixa: "recebimento", saldoEsperado: "30.00" })).rejects.toMatchObject({ mensagemParaUsuario: "A cobrança já foi recebida. O comprovante não foi enviado." });
    expect((await repositorio.obter(id, papel, AGORA)).comprovanteAtual!.id).toBe(daPrimeira);
  }, PRAZO_MS);

  it("corrigir o valor guarda o motivo na linha do tempo; o evento não leva o texto", async () => {
    const id = await novaConta();
    await agir(id, { acao: "corrigir_valor", valor: "120.00", motivo: "Frete incluído" });
    await expect(agir(id, { acao: "corrigir_valor", valor: "120.00", motivo: "de novo" })).rejects.toBeInstanceOf(RequisicaoInvalida);
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe.valor).toBe("120.00");
    expect(detalhe.linhaDoTempo?.find((e) => e.tipo === "valor_corrigido")).toMatchObject({ resumo: "Valor corrigido de R$ 100,00 para R$ 120,00", texto: "Frete incluído" });
    const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.valor_corrigido" } });
    expect(JSON.stringify(evento.payload)).not.toContain("Frete");
  }, PRAZO_MS);

  it("cobrança manual: uma por cliente e competência, UCs do cliente, sugestão pela anterior", async () => {
    const outro = (await prisma.client.create({ data: { name: `${marca} Outro` } })).id;
    const ucDoCliente = (await prisma.consumerUnit.create({ data: { clientId: ids.cliente, code: `${marca}-UC1`, distributor: "Sintética" } })).id;
    const ucDeOutro = (await prisma.consumerUnit.create({ data: { clientId: outro, code: `${marca}-UC2`, distributor: "Sintética" } })).id;
    const cobranca = (dados: Record<string, unknown>) => comoAdmin(() => repositorio.criarCobranca(criarCobrancaSchema.parse({
      empresa: "plugga", clientId: ids.cliente, competencia: "2027-05", categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança manual`,
      valor: "4850.00", vencimento: "2027-06-10", ...dados,
    }), principal));
    await expect(cobranca({ ucIds: [ucDeOutro] })).rejects.toBeInstanceOf(RequisicaoInvalida);
    await expect(cobranca({ categoriaId: ids.despesaPlugga })).rejects.toBeInstanceOf(RequisicaoInvalida);
    const id = await cobranca({ ucIds: [ucDoCliente] });
    const detalhe = await comoAdmin(() => repositorio.obter(id, papel, AGORA));
    expect(detalhe).toMatchObject({ tipo: "entrada", etapa: "gerada", origem: { tipo: "cobranca_manual" }, competencia: "2027-05", favorecido: { nome: `${marca} Cliente` } });
    expect(detalhe.ucs).toEqual([{ id: ucDoCliente, codigo: `${marca}-UC1` }]);
    const repetida = await cobranca({ valor: "1.00" }).catch((e: unknown) => e);
    expect(repetida).toBeInstanceOf(Conflito);
    expect((repetida as Conflito).extras).toEqual({ existente: { id, codigo: detalhe.codigo } });
    expect(await repositorio.sugestaoDeCobranca("plugga", ids.cliente, "2027-06")).toEqual({ valor: "4850.00", competencia: "2027-05", codigo: detalhe.codigo });
    expect(await repositorio.sugestaoDeCobranca("waze", ids.cliente, "2027-06")).toEqual({ valor: null, competencia: null, codigo: null });
    expect((await comoAdmin(() => repositorio.buscarClientesComUcs(`${marca} Clien`))).find((c) => c.id === ids.cliente)?.ucs).toEqual([{ id: ucDoCliente, codigo: `${marca}-UC1` }]);
    // O cliente inativo, mesmo com cobrança antiga, não ganha cobrança nova.
    await prisma.client.update({ where: { id: ids.cliente }, data: { active: false } });
    try {
      await expect(cobranca({ competencia: "2027-08" })).rejects.toMatchObject({ detalhes: [{ campo: "clientId" }] });
    } finally {
      await prisma.client.update({ where: { id: ids.cliente }, data: { active: true } });
    }
    // A barra invertida na busca é literal, não escapa o caractere seguinte do ILIKE.
    const comBarra = (await prisma.client.create({ data: { name: `${marca} Ltda\\x` } })).id;
    const semBarra = (await prisma.client.create({ data: { name: `${marca} Ltda%x` } })).id;
    const achados = (await comoAdmin(() => repositorio.buscarClientesComUcs(`${marca} Ltda\\`))).map((c) => c.id);
    expect(achados).toContain(comBarra);
    expect(achados).not.toContain(semBarra);
  }, PRAZO_MS);

  it("depois do boleto, corrigir o valor exige o boleto novo; os comprovantes do período saem com o nome padronizado", async () => {
    const id = await novaCobranca("2027-07");
    await agir(id, { acao: "registrar_nf", numero: "7" });
    await anexar(id, "boleto");
    await agir(id, { acao: "registrar_boleto" });
    // O relógio dos anexos deste teste anda à frente do das ações: o registro do boleto vem depois do anexo.
    await prisma.lancamento.update({ where: { id }, data: { boletoRegistradoEm: new Date(relogioDosAnexos + 60_000) } });
    await expect(agir(id, { acao: "corrigir_valor", valor: "60.00", motivo: "Reajuste" })).rejects.toMatchObject({ detalhes: [{ campo: "boleto" }] });
    relogioDosAnexos += 120_000;
    await anexar(id, "boleto");
    await agir(id, { acao: "corrigir_valor", valor: "60.00", motivo: "Reajuste" });
    expect((await repositorio.obter(id, papel, AGORA)).valor).toBe("60.00");

    await anexar(id, "comprovante");
    await agir(id, { acao: "registrar_recebimento", contaCorrenteId: ids.contaPlugga, recebidoEm: "2026-11-22", valor: "60.00" });
    const { total, itens } = await comoAdmin(() => repositorio.comprovantesDoPeriodo({ de: "2026-11-22", ate: "2026-11-22", tipos: ["entrada"] }, 500));
    const deste = itens.filter((i) => i.nomePadronizado.includes(`${marca} Cliente`));
    expect(total).toBeGreaterThanOrEqual(1);
    expect(deste).toHaveLength(1);
    expect(deste[0]!.nomePadronizado).toMatch(/^2026-11-22 · CR-\d{4,} · .* · R\$ 60,00\.pdf$/);
    expect((await repositorio.comprovantesDoPeriodo({ de: "2026-11-22", ate: "2026-11-22", tipos: ["saida"] }, 500)).itens.filter((i) => i.nomePadronizado.includes(`${marca} Cliente`))).toHaveLength(0);
  }, PRAZO_MS);

  it("o ZIP do período inclui o comprovante liquidado às 23:59 do último dia, e não o do dia seguinte (PLU-337)", async () => {
    const id = await novaCobranca("2027-08");
    await agir(id, { acao: "registrar_nf", numero: "8" });
    await anexar(id, "boleto");
    await agir(id, { acao: "registrar_boleto" });
    await anexar(id, "comprovante");
    await agir(id, { acao: "registrar_recebimento", contaCorrenteId: ids.contaPlugga, recebidoEm: "2026-11-20", valor: "50.00" });
    // Dado legado ou importado, com hora: 20/11 às 23:59:30 em Manaus (03:59:30Z do dia 21).
    await prisma.$executeRaw`UPDATE public.lancamentos SET recebido_em = '2026-11-21 03:59:30+00' WHERE id = ${id}::uuid`;
    const doDia = (dia: string) => comoAdmin(() => repositorio.comprovantesDoPeriodo({ de: dia, ate: dia, tipos: ["entrada"] }, 500));
    const nomes = (r: Awaited<ReturnType<typeof doDia>>) => r.itens.filter((i) => i.nomePadronizado.includes(`${marca} Cliente`) && i.nomePadronizado.includes(" · R$ 50,00") && i.nomePadronizado.startsWith("2026-11-20"));
    expect(nomes(await doDia("2026-11-20"))).toHaveLength(1);
    expect(nomes(await doDia("2026-11-21"))).toHaveLength(0);
  }, PRAZO_MS);

  it("a cobrança anda NF → boleto (com o anexo) → envio → cobrança → recebimento", async () => {
    const id = await novaCobranca("2027-03");
    await agir(id, { acao: "registrar_nf", numero: "402" });
    await expect(agir(id, { acao: "registrar_boleto" })).rejects.toMatchObject({ detalhes: [{ campo: "boleto" }] });
    await anexar(id, "boleto");
    await agir(id, { acao: "registrar_boleto" });
    await agir(id, { acao: "registrar_envio", canal: "E-mail" });
    await agir(id, { acao: "registrar_cobranca", canal: "WhatsApp", nota: "Pediu a 2ª via" });
    // O valor menor que o cobrado não quita em silêncio: diz o que é a diferença.
    const menor = { acao: "registrar_recebimento" as const, contaCorrenteId: ids.contaPlugga, recebidoEm: "2026-11-23", valor: "48.00" };
    await expect(agir(id, menor)).rejects.toMatchObject({ detalhes: [{ campo: "valor" }] });
    await agir(id, { ...menor, diferenca: { tipo: "desconto", motivo: "Pontualidade" }, saldoEsperado: "50.00" });
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect(detalhe).toMatchObject({ etapa: "recebida", nf: { numero: "402" }, envio: { canal: "E-mail" }, marcos: { recebido: { valor: "48.00" } } });
    expect(detalhe.cobrancas).toEqual([expect.objectContaining({ canal: "WhatsApp", nota: "Pediu a 2ª via" })]);
    // O canal é texto livre: fica no lançamento e na linha do tempo, nunca no evento.
    const eventos = await prisma.eventLog.findMany({ where: { entityId: id }, select: { payload: true } });
    expect(JSON.stringify(eventos)).not.toMatch(/WhatsApp|E-mail|2ª via/);
  }, PRAZO_MS);

  it("editar grava só os campos enviados; sem campo, nada muda", async () => {
    const id = await novaConta();
    await repositorio.editar(id, {}, principal, papel);
    expect(await prisma.eventLog.count({ where: { entityId: id, eventName: "financeiro.lancamento.updated" } })).toBe(0);
    await repositorio.editar(id, { vencimento: "2026-12-05", descricao: `${marca} editada` }, principal, papel);
    const detalhe = await repositorio.obter(id, papel, AGORA);
    expect([detalhe.vencimento, detalhe.descricao]).toEqual(["2026-12-05", `${marca} editada`]);
    const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.updated" } });
    expect(evento.payload).toEqual({ campos: ["descricao", "vencimento"] });
  }, PRAZO_MS);

  it("uma cobrança por cliente, empresa e competência, fora as canceladas", async () => {
    const cobranca = (competencia: string) => prisma.lancamento.create({
      data: { tipo: "entrada", companyId: "plugga", clientId: ids.cliente, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança`, valor: 50, vencimento: AGORA, competencia, etapa: "gerada", origem: "cobranca_manual" },
    });
    const primeira = await cobranca("2026-10");
    await expect(cobranca("2026-10")).rejects.toThrow();
    await prisma.lancamento.update({ where: { id: primeira.id }, data: { canceladoEm: AGORA, cancelamentoMotivo: "teste" } });
    await expect(cobranca("2026-10")).resolves.toMatchObject({ tipo: "entrada" });
    expect((await cobranca("2026-11")).numero).toBeGreaterThan(0);
  }, PRAZO_MS);

  it("filtros, busca pelo código, metric cards e o dia liquidado", async () => {
    const vencida = await novaConta({ vencimento: "2026-11-20", valor: "40.00" });
    const hoje = await novaConta({ vencimento: "2026-11-23", valor: "60.00" });
    const paga = await novaConta({ vencimento: "2026-11-21", valor: "70.00" });
    await prisma.lancamento.update({
      where: { id: paga },
      data: { etapa: "paga", aprovadoEm: AGORA, pagoEm: new Date("2026-11-22T04:00:00Z"), pagamentoRegistradoEm: AGORA },
    });

    const vencidos = await listar({ situacao: "vencidos" });
    expect(vencidos.itens.map((i) => i.id)).toContain(vencida);
    expect(vencidos.itens.map((i) => i.id)).not.toContain(paga);
    expect((await listar({ vencimento: "hoje", tipo: "saida" })).itens.map((i) => i.id)).toEqual([hoje]);

    const lista = await listar();
    const pagaNaLista = lista.itens.find((i) => i.id === paga)!;
    expect(pagaNaLista).toMatchObject({ liquidadoEm: "2026-11-22", prazo: null, coluna: "liquidado" });
    // Em aberto primeiro, por vencimento; depois os liquidados.
    expect(lista.itens.findIndex((i) => i.id === vencida)).toBeLessThan(lista.itens.findIndex((i) => i.id === paga));
    expect(lista.itens.some((i) => i.cancelado)).toBe(false);

    const codigo = lista.itens.find((i) => i.id === hoje)!.codigo;
    const peloCodigo = await repositorio.listar(listarLancamentosQuerySchema.parse({ busca: codigo }), papel, AGORA);
    expect(peloCodigo.itens.map((i) => i.id)).toEqual([hoje]);

    expect(lista.resumo.ate).toBe("2026-11-30");
    expect(Number(lista.resumo.vencidos.aPagar)).toBeGreaterThanOrEqual(40);
    expect(lista.alcance).toEqual({ saidas: true, entradas: true });
  }, PRAZO_MS);

  it("clientId lista só as entradas do cliente, com a forma de pagamento no resumo", async () => {
    const outroCliente = (await prisma.client.create({ data: { name: `${marca} Cliente do filtro` } })).id;
    const entrada = (clientId: string, competencia: string, forma: "pix" | null) => prisma.lancamento.create({
      data: { tipo: "entrada", companyId: "plugga", clientId, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança do filtro ${competencia}`, valor: 80, vencimento: AGORA, competencia, etapa: "gerada", origem: "cobranca_manual", forma },
    });
    const doCliente = await entrada(outroCliente, "2033-01", "pix");
    const semForma = await entrada(outroCliente, "2033-02", null);
    const deOutro = await entrada(ids.cliente, "2033-03", "pix");
    const saida = await novaConta({ vencimento: "2026-11-23", valor: "10.00" });

    const lista = await repositorio.listar(listarLancamentosQuerySchema.parse({ clientId: outroCliente }), papel, AGORA);
    expect(lista.itens.map((i) => i.id).sort()).toEqual([doCliente.id, semForma.id].sort());
    expect(lista.itens.find((i) => i.id === doCliente.id)).toMatchObject({ tipo: "entrada", forma: "pix", favorecido: { tipo: "cliente", id: outroCliente } });
    expect(lista.itens.find((i) => i.id === semForma.id)?.forma).toBeNull();
    expect(lista.itens.map((i) => i.id)).not.toContain(deOutro.id);
    expect(lista.itens.map((i) => i.id)).not.toContain(saida);
    expect(lista.total).toBe(2);
    // Quem só tem Contas a pagar não enxerga entradas: o filtro não abre essa porta.
    const soPagar = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] });
    expect((await repositorio.listar(listarLancamentosQuerySchema.parse({ clientId: outroCliente }), soPagar, AGORA)).itens).toEqual([]);
    expect(() => listarLancamentosQuerySchema.parse({ clientId: "nao-e-uuid" })).toThrow();
  }, PRAZO_MS);

  it("quem só tem Contas a pagar não vê entradas nem o a receber", async () => {
    const soPagar = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar"] }] });
    const resposta = await repositorio.listar(listarLancamentosQuerySchema.parse({ busca: marca }), soPagar, AGORA);
    expect(resposta.itens.every((i) => i.tipo === "saida")).toBe(true);
    expect(resposta.resumo).toMatchObject({ aReceber: null, saldoProjetado: null, vencidos: { aReceber: null } });
    expect(resposta.alcance).toEqual({ saidas: true, entradas: false });
    // O modo só-resumo devolve os mesmos metric cards da lista. Os dois somam o banco
    // inteiro, e os outros arquivos do test:financeiro gravam em paralelo: compara um par
    // lido sem escrita no meio (a mesma leitura antes e depois), até 5 tentativas.
    let par: [unknown, unknown] = [null, undefined];
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const antes = await repositorio.resumo(soPagar, undefined, AGORA);
      const daLista = (await repositorio.listar(listarLancamentosQuerySchema.parse({}), soPagar, AGORA)).resumo;
      const depois = await repositorio.resumo(soPagar, undefined, AGORA);
      par = [antes, daLista];
      if (JSON.stringify(antes) === JSON.stringify(depois)) break;
    }
    expect(par[0]).toEqual(par[1]);
    const entrada = await novaCobranca("2027-01");
    await expect(repositorio.obter(entrada, soPagar, AGORA)).rejects.toBeInstanceOf(NaoEncontrado);
    // Com Conciliação o RLS deixa alterar a entrada; quem barra é a aplicação, que opera só o tipo da tela.
    const pagarEConciliar = papelNoFinanceiro({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas: ["financeiro.pagar", "financeiro.conciliacao"] }] });
    await expect(repositorio.executarAcao(entrada, acaoDoLancamentoSchema.parse({ acao: "cancelar", motivo: "x" }), principal, pagarEConciliar, AGORA)).rejects.toBeInstanceOf(NaoEncontrado);
    await expect(repositorio.editar(entrada, { descricao: `${marca} y` }, principal, pagarEConciliar)).rejects.toBeInstanceOf(NaoEncontrado);
  }, PRAZO_MS);

  it("o quadro tem as quatro colunas, totais por tipo e deixa os cancelados de fora", async () => {
    await novaConta();
    await novaCobranca("2027-02");
    const quadro = await repositorio.quadro(quadroFinanceiroQuerySchema.parse({ busca: marca }), papel, AGORA);
    expect(quadro.colunas.map((c) => c.id)).toEqual(["para_aprovar", "em_aberto", "pago", "conciliado"]);
    const todos = quadro.colunas.flatMap((c) => c.itens);
    expect(todos.some((i) => i.cancelado)).toBe(false);
    // A despesa aberta espera a Gerente; a cobrança gerada está em aberto. O quadro novo não muda a `coluna` do resumo (as outras telas a usam).
    const paraAprovar = quadro.colunas[0]!;
    const emAberto = quadro.colunas[1]!;
    expect(paraAprovar.itens.every((i) => i.tipo === "saida" && i.etapa === "aberta")).toBe(true);
    expect(emAberto.itens.some((i) => i.tipo === "entrada" && i.etapa === "gerada")).toBe(true);
    expect(Number(paraAprovar.totalSaidas)).toBeGreaterThan(0);
    expect(Number(paraAprovar.totalEntradas)).toBe(0);
    expect(Number(emAberto.totalEntradas)).toBeGreaterThan(0);
    expect(todos.every((i) => ["preparo", "aberto", "liquidado", "conciliado"].includes(i.coluna))).toBe(true);
  }, PRAZO_MS);

  describe("projeto do lançamento (Centro de custo, PLU-362 F1)", () => {
    const projetoDe = async (id: string) => (await prisma.lancamento.findUniqueOrThrow({ where: { id }, select: { obraId: true } })).obraId;
    const gravarProjeto = (id: string, obraId: string | null) => comoRuntime((tx) => tx.$executeRaw`UPDATE public.lancamentos SET obra_id = ${obraId}::uuid WHERE id = ${id}::uuid`);
    const contaPaga = async () => {
      const id = await novaConta();
      await agir(id, { acao: "aprovar" });
      await anexar(id, "comprovante");
      await agir(id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaPlugga, pagoEm: "2026-11-23" });
      return id;
    };
    const saidaNova = (obraId: string | null, companyId = "plugga") => prisma.lancamento.create({
      data: { tipo: "saida", companyId, fornecedorId: ids.fornecedor, descricao: `${marca} com projeto`, valor: 10, vencimento: AGORA, etapa: "aberta", origem: "avulsa", obraId },
      select: { id: true },
    }).then((l) => l.id);

    it("nasce com o projeto da mesma empresa e sem projeto por padrão; a cobrança também leva projeto", async () => {
      expect(await projetoDe(await novaConta())).toBeNull();
      expect(await projetoDe(await saidaNova(ids.obra))).toBe(ids.obra);
      const cobranca = await prisma.lancamento.create({
        data: { tipo: "entrada", companyId: "plugga", clientId: ids.cliente, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança com projeto`, valor: 50, vencimento: AGORA, competencia: "2031-03", etapa: "gerada", origem: "cobranca_manual", obraId: ids.obra },
        select: { id: true, obraId: true },
      });
      expect(cobranca.obraId).toBe(ids.obra);
    }, PRAZO_MS);

    it("o banco recusa projeto de outra empresa, na criação e na troca", async () => {
      await expect(saidaNova(ids.obraWaze)).rejects.toThrow(/lancamentos_obra_da_empresa_fkey/);
      const id = await saidaNova(ids.obra);
      await expect(gravarProjeto(id, ids.obraWaze)).rejects.toThrow(/lancamentos_obra_da_empresa_fkey/);
      expect(await projetoDe(id)).toBe(ids.obra);
    }, PRAZO_MS);

    it("o banco recusa projeto inativo, na criação e na troca, mas deixa tirar o projeto e manter o já vinculado", async () => {
      await expect(saidaNova(ids.obraInativa)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_INATIVO/);
      const id = await saidaNova(ids.obra);
      await expect(gravarProjeto(id, ids.obraInativa)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_INATIVO/);
      // Desativar o projeto depois não bloqueia o lançamento já vinculado, nem editar outro campo dele.
      const velho = await saidaNova(ids.obraOutra);
      await prisma.obra.update({ where: { id: ids.obraOutra }, data: { ativa: false } });
      await prisma.lancamento.update({ where: { id: velho }, data: { observacao: "segue valendo" } });
      expect(await projetoDe(velho)).toBe(ids.obraOutra);
      await expect(gravarProjeto(id, ids.obraOutra)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_INATIVO/);
      await gravarProjeto(velho, null);
      expect(await projetoDe(velho)).toBeNull();
      await prisma.obra.update({ where: { id: ids.obraOutra }, data: { ativa: true } });
    }, PRAZO_MS);

    it("transferência entre contas não tem projeto, nem ao criar a perna nem depois", async () => {
      const outraConta = (await prisma.contaCorrente.create({ data: { companyId: "plugga", omieCodigo: `${marca}-t`, nome: `${marca} conta T` } })).id;
      const transferencia = await prisma.transferencia.create({
        data: { companyId: "plugga", contaOrigemId: ids.contaPlugga, contaDestinoId: outraConta, valor: 10, dia: AGORA, descricao: `${marca} transferência` },
      });
      const perna = (obraId: string | null) => prisma.lancamento.create({
        data: { tipo: "saida", companyId: "plugga", transferenciaId: transferencia.id, contaCorrenteId: ids.contaPlugga, descricao: `${marca} perna`, valor: 10, vencimento: AGORA, etapa: "paga", origem: "transferencia", pagoEm: AGORA, pagamentoRegistradoEm: AGORA, obraId },
        select: { id: true },
      });
      await expect(perna(ids.obra)).rejects.toThrow(/lancamentos_transferencia_sem_projeto/);
      const { id } = await perna(null);
      await expect(gravarProjeto(id, ids.obra)).rejects.toThrow(/lancamentos_transferencia_sem_projeto/);
      expect(await projetoDe(id)).toBeNull();
    }, PRAZO_MS);

    it("B3: o projeto se vincula, troca e tira com o lançamento já pago, e só o projeto muda", async () => {
      const id = await contaPaga();
      const antes = await prisma.lancamento.findUniqueOrThrow({ where: { id } });
      await gravarProjeto(id, ids.obra);
      expect(await projetoDe(id)).toBe(ids.obra);
      await gravarProjeto(id, ids.obraOutra);
      expect(await projetoDe(id)).toBe(ids.obraOutra);
      await gravarProjeto(id, null);
      await gravarProjeto(id, ids.obra);
      const depois = await prisma.lancamento.findUniqueOrThrow({ where: { id } });
      expect({ ...depois, obraId: null }).toEqual({ ...antes, obraId: null });
      expect(depois.obraId).toBe(ids.obra);
      // A mesma coisa vale para a cobrança já recebida: o projeto não depende da etapa.
      const recebida = await prisma.lancamento.create({
        data: { tipo: "entrada", companyId: "plugga", clientId: ids.cliente, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança recebida`, valor: 50, vencimento: AGORA, competencia: "2031-04", etapa: "recebida", origem: "cobranca_manual", recebidoEm: AGORA, valorRecebido: 50, recebimentoRegistradoEm: AGORA },
        select: { id: true },
      });
      await gravarProjeto(recebida.id, ids.obra);
      expect(await projetoDe(recebida.id)).toBe(ids.obra);
    }, PRAZO_MS);

    it("B3: lançamento cancelado não troca de projeto, nem vincula, nem tira", async () => {
      const comProjeto = await saidaNova(ids.obra);
      const semProjeto = await novaConta();
      for (const id of [comProjeto, semProjeto]) await agir(id, { acao: "cancelar", motivo: "Lançada por engano" });
      await expect(gravarProjeto(comProjeto, ids.obraOutra)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_CANCELADO/);
      await expect(gravarProjeto(comProjeto, null)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_CANCELADO/);
      await expect(gravarProjeto(semProjeto, ids.obra)).rejects.toThrow(/PROJETO_DO_LANCAMENTO_CANCELADO/);
      expect(await projetoDe(comProjeto)).toBe(ids.obra);
      expect(await projetoDe(semProjeto)).toBeNull();
      // Cancelar e mudar o projeto no mesmo comando também é recusado.
      const aberta = await saidaNova(ids.obra);
      await expect(comoRuntime((tx) => tx.$executeRaw`UPDATE public.lancamentos SET obra_id = ${ids.obraOutra}::uuid, cancelado_em = now(), cancelamento_motivo = 'x' WHERE id = ${aberta}::uuid`))
        .rejects.toThrow(/PROJETO_DO_LANCAMENTO_CANCELADO/);
    }, PRAZO_MS);
  });

  describe("projeto do lançamento pela API (Centro de custo, PLU-362 F5)", () => {
    const projetoDe = async (id: string) => (await prisma.lancamento.findUniqueOrThrow({ where: { id }, select: { obraId: true } })).obraId;
    const ficha = (id: string) => comoAdmin(() => repositorio.obter(id, papel, AGORA));
    const editar = (id: string, dados: Record<string, unknown>) => comoAdmin(() => repositorio.editar(id, editarLancamentoSchema.parse(dados), principal, papel));
    const cobranca = (competencia: string, dados: Record<string, unknown> = {}) => comoAdmin(() => repositorio.criarCobranca(criarCobrancaSchema.parse({
      empresa: "plugga", clientId: ids.cliente, competencia, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança ${competencia}`,
      valor: "80.00", vencimento: "2032-06-10", ...dados,
    }), principal));
    const contaPaga = async (dados: Record<string, unknown> = {}) => {
      const id = await novaConta(dados);
      await agir(id, { acao: "aprovar" });
      await anexar(id, "comprovante");
      await agir(id, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: ids.contaPlugga, pagoEm: "2026-11-23" });
      return id;
    };
    const mensagem = (promessa: Promise<unknown>) => promessa.then(() => null, (e: Error) => e.message);

    it("a conta a pagar e a cobrança nascem com o projeto, que sai no resumo e na ficha; sem projeto, é nulo", async () => {
      const comProjeto = await novaConta({ projetoId: ids.obra });
      const resumo = (await listar({ busca: `${marca} conta` })).itens.find((i) => i.id === comProjeto);
      expect(resumo?.projeto).toEqual({ id: ids.obra, nome: `${marca} projeto A` });
      expect((await ficha(comProjeto)).projeto).toEqual({ id: ids.obra, nome: `${marca} projeto A` });
      expect(await projetoDe(comProjeto)).toBe(ids.obra);
      expect((await ficha(await novaConta({ projetoId: null }))).projeto).toBeNull();
      expect((await ficha(await novaConta())).projeto).toBeNull();
      const entrada = await cobranca("2032-01", { projetoId: ids.obra });
      expect(await projetoDe(entrada)).toBe(ids.obra);
      expect((await ficha(entrada)).projeto).toEqual({ id: ids.obra, nome: `${marca} projeto A` });
      expect(await projetoDe(await cobranca("2032-02"))).toBeNull();
    }, PRAZO_MS);

    it("as opções devolvem só os projetos ativos, com a empresa", async () => {
      const { projetos } = await comoAdmin(() => repositorio.opcoes(papel));
      const meus = (projetos ?? []).filter((p) => p.nome.startsWith(marca));
      expect(meus.map((p) => p.id).sort()).toEqual([ids.obra, ids.obraOutra, ids.obraWaze].sort());
      expect(meus.find((p) => p.id === ids.obraWaze)).toEqual({ id: ids.obraWaze, nome: `${marca} projeto W`, empresa: "waze" });
      expect(meus.some((p) => p.id === ids.obraInativa)).toBe(false);
    }, PRAZO_MS);

    it("recusa, com a mensagem certa, projeto de outra empresa, inexistente ou inativo, na criação", async () => {
      expect(await mensagem(novaConta({ projetoId: ids.obraWaze }))).toBe("O projeto é de outra empresa.");
      expect(await mensagem(novaConta({ projetoId: ids.obraInativa }))).toBe("O projeto está inativo.");
      expect(await mensagem(novaConta({ projetoId: randomUUID() }))).toBe("Escolha um projeto da empresa.");
      expect(await mensagem(cobranca("2032-03", { projetoId: ids.obraWaze }))).toBe("O projeto é de outra empresa.");
      expect(await mensagem(cobranca("2032-03", { projetoId: ids.obraInativa }))).toBe("O projeto está inativo.");
      expect(await prisma.lancamento.count({ where: { descricao: `${marca} cobrança 2032-03` } })).toBe(0);
      await expect(novaConta({ projetoId: ids.obraWaze })).rejects.toMatchObject({ detalhes: [{ campo: "projetoId" }] });
    }, PRAZO_MS);

    it("edita o projeto da conta aberta, troca e tira, e cada troca vai à linha do tempo com os nomes", async () => {
      const id = await novaConta();
      await editar(id, { projetoId: ids.obra });
      expect((await ficha(id)).projeto?.id).toBe(ids.obra);
      await editar(id, { projetoId: ids.obraOutra });
      await editar(id, { projetoId: null });
      expect(await projetoDe(id)).toBeNull();
      const resumos = (await ficha(id)).linhaDoTempo.filter((e) => e.tipo === "projeto_alterado").map((e) => e.resumo);
      expect(resumos).toHaveLength(3);
      expect(resumos).toEqual(expect.arrayContaining([
        `Projeto vinculado: ${marca} projeto A`,
        `Projeto alterado de ${marca} projeto A para ${marca} projeto B`,
        `Projeto retirado: ${marca} projeto B`,
      ]));
      // Enviar o mesmo projeto de novo não grava nem registra.
      await editar(id, { projetoId: null });
      expect((await ficha(id)).linhaDoTempo.filter((e) => e.tipo === "projeto_alterado")).toHaveLength(3);
      // Junto com outro campo: o "editado" leva só o outro campo, e a troca tem o item próprio.
      await editar(id, { projetoId: ids.obra, observacao: "com projeto" });
      const historico = await prisma.historicoDeLancamento.findMany({ where: { lancamentoId: id, tipo: "editado" } });
      expect(historico.map((h) => h.dados)).toEqual([{ campos: ["observacao"] }]);
      const evento = await prisma.eventLog.findFirstOrThrow({ where: { entityId: id, eventName: "financeiro.lancamento.updated" }, orderBy: { occurredAt: "desc" } });
      expect(JSON.stringify(evento.payload)).toContain("projetoId");
    }, PRAZO_MS);

    it("B3: troca o projeto de um lançamento já pago e de uma cobrança já recebida, só o projeto", async () => {
      const id = await contaPaga({ projetoId: ids.obra });
      const antes = await prisma.lancamento.findUniqueOrThrow({ where: { id } });
      await editar(id, { projetoId: ids.obraOutra });
      expect(await projetoDe(id)).toBe(ids.obraOutra);
      const depois = await prisma.lancamento.findUniqueOrThrow({ where: { id } });
      expect({ ...depois, obraId: null, updatedAt: null }).toEqual({ ...antes, obraId: null, updatedAt: null });
      const f = await ficha(id);
      expect(f).toMatchObject({ etapa: "paga", podeEditar: false, podeEditarProjeto: true, projeto: { id: ids.obraOutra } });
      expect(f.linhaDoTempo.some((e) => e.tipo === "projeto_alterado" && e.resumo === `Projeto alterado de ${marca} projeto A para ${marca} projeto B`)).toBe(true);
      // Pago, só o projeto muda: outro campo, sozinho ou junto, segue recusado.
      expect(await mensagem(editar(id, { descricao: `${marca} outra` }))).toBe("Lançamento pago, recebido ou cancelado não se edita.");
      expect(await mensagem(editar(id, { projetoId: ids.obra, descricao: `${marca} outra` }))).toBe("Depois de pago ou recebido, só o projeto muda.");
      expect(await projetoDe(id)).toBe(ids.obraOutra);
      await editar(id, { projetoId: null });
      expect(await projetoDe(id)).toBeNull();
      // O projeto de outra empresa e o inativo seguem recusados também no lançamento pago.
      expect(await mensagem(editar(id, { projetoId: ids.obraWaze }))).toBe("O projeto é de outra empresa.");
      expect(await mensagem(editar(id, { projetoId: ids.obraInativa }))).toBe("O projeto está inativo.");

      const recebida = (await prisma.lancamento.create({
        data: { tipo: "entrada", companyId: "plugga", clientId: ids.cliente, categoriaId: ids.receitaPlugga, descricao: `${marca} cobrança recebida F5`, valor: 50, vencimento: AGORA, competencia: "2032-04", etapa: "recebida", origem: "cobranca_manual", recebidoEm: AGORA, valorRecebido: 50, recebimentoRegistradoEm: AGORA },
        select: { id: true },
      })).id;
      await editar(recebida, { projetoId: ids.obra });
      expect(await projetoDe(recebida)).toBe(ids.obra);
      expect((await ficha(recebida)).podeEditarProjeto).toBe(true);
    }, PRAZO_MS);

    it("recusa projeto na transferência, na conta da compra e no cancelado", async () => {
      const outraConta = (await prisma.contaCorrente.create({ data: { companyId: "plugga", omieCodigo: `${marca}-f5`, nome: `${marca} conta F5` } })).id;
      const transferencia = await prisma.transferencia.create({ data: { companyId: "plugga", contaOrigemId: ids.contaPlugga, contaDestinoId: outraConta, valor: 10, dia: AGORA, descricao: `${marca} transferência F5` } });
      const perna = (await prisma.lancamento.create({
        data: { tipo: "saida", companyId: "plugga", transferenciaId: transferencia.id, contaCorrenteId: ids.contaPlugga, descricao: `${marca} perna F5`, valor: 10, vencimento: AGORA, etapa: "paga", origem: "transferencia", pagoEm: AGORA, pagamentoRegistradoEm: AGORA },
        select: { id: true },
      })).id;
      expect(await mensagem(editar(perna, { projetoId: ids.obra }))).toBe("Transferência entre contas não tem projeto.");
      await expect(agir(perna, estorno("antigo"))).rejects.toThrow(/transferência/);
      expect((await ficha(perna)).podeEditarProjeto).toBe(false);
      expect(await projetoDe(perna)).toBeNull();

      // Conta da compra: o projeto vem do pedido.
      const pedido = await prisma.pedidoDeCompra.create({ data: { companyId: "plugga", titulo: `${marca} pedido F5`, destino: "obra", obraId: ids.obra, solicitanteId: principal.id, prazoEntregaDesejado: AGORA }, select: { id: true } });
      const daCompra = (await prisma.lancamento.create({
        data: { tipo: "saida", companyId: "plugga", fornecedorId: ids.fornecedor, descricao: `${marca} conta da compra F5`, valor: 10, vencimento: AGORA, etapa: "aprovada", origem: "pedido_de_compra", pedidoDeCompraId: pedido.id, aprovadoEm: AGORA, obraId: ids.obra },
        select: { id: true },
      })).id;
      for (const projetoId of [ids.obraOutra, null]) {
        expect(await mensagem(editar(daCompra, { projetoId }))).toBe("O projeto desta conta vem do pedido de compra e não muda aqui.");
      }
      expect(await projetoDe(daCompra)).toBe(ids.obra);
      expect((await ficha(daCompra)).podeEditarProjeto).toBe(false);

      // Cancelado: nem vincula, nem troca, nem tira.
      const comProjeto = await novaConta({ projetoId: ids.obra });
      const semProjeto = await novaConta();
      for (const id of [comProjeto, semProjeto]) await agir(id, { acao: "cancelar", motivo: "Lançada por engano" });
      for (const [id, projetoId] of [[comProjeto, ids.obraOutra], [comProjeto, null], [semProjeto, ids.obra]] as const) {
        expect(await mensagem(editar(id, { projetoId }))).toBe("Lançamento cancelado não muda de projeto.");
      }
      expect(await projetoDe(comProjeto)).toBe(ids.obra);
      expect(await projetoDe(semProjeto)).toBeNull();
      expect((await ficha(comProjeto)).podeEditarProjeto).toBe(false);
      expect(await prisma.historicoDeLancamento.count({ where: { lancamentoId: { in: [comProjeto, semProjeto, daCompra, perna] }, tipo: "projeto_alterado" } })).toBe(0);
    }, PRAZO_MS);
  });
});
