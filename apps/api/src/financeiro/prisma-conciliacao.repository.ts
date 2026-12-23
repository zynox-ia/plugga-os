import { Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CompanyKey,
  Conciliar,
  MotivoDeForaDoLote,
  SugeridosConciliados,
  CriarLancamentoDoExtrato,
  CriarTarifa,
  EscopoDaConciliacao,
  ExtratoImportado,
  LancamentoNaConciliacao,
  LancamentoCriadoNaConciliacao,
  ListarMovimentosDoExtratoQuery,
  MovimentoDoExtrato,
  MovimentosDoExtratoResposta,
  NomeDeEventoDoCatalogo,
  PainelDaConciliacao,
  SugestaoDaTarifa,
  TransferenciaCriada,
  TransferenciaDoExtrato,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { Conflito, ErroDeDominio, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { assentarCobranca, gravarRecebimento, semRecusa, lerBaixasDosLancamentos } from "./baixas-da-cobranca";
import { planejarBaixa, contextoDaCorrecao } from "./baixas.rules";
import { montarPainel, pareceTarifa, problemaDaLinhaParaCriar, problemaDoPar, valorEmReais, JANELA_DA_SUGESTAO_DIAS, type LancamentoParaConciliar, type MovimentoParaConciliar } from "./conciliacao.rules";
import { conteudoDoMovimento, type ExtratoLido, type MovimentoLido } from "./extrato-ofx";
import { codigoDaTransferencia, codigoDoLancamento, estaLiquidado } from "./financeiro.rules";
import { ReflexosDoLancamento } from "./reflexo-do-lancamento";

const DIA_MS = 86_400_000;
const RECEBIMENTO_MUDOU = "O recebimento mudou: atualize a página.";
const SELECAO_DO_LANCAMENTO = {
  id: true, tipo: true, numero: true, companyId: true, contaCorrenteId: true, etapa: true, canceladoEm: true, liquidadoEm: true,
  valor: true, valorRecebido: true, valorAbatido: true, recebidoAMenorLegado: true, descricao: true, clientId: true, conciliacaoMarcada: true, origem: true,
  fornecedor: { select: { nome: true } },
  transferencia: { select: { contaOrigem: { select: { nome: true } }, contaDestino: { select: { nome: true } } } },
} satisfies Prisma.LancamentoSelect;
type LinhaDoLancamento = Prisma.LancamentoGetPayload<{ select: typeof SELECAO_DO_LANCAMENTO }>;
type LinhaDoMovimento = Prisma.MovimentoDoExtratoGetPayload<object>;

const paraMovimento = (m: LinhaDoMovimento): MovimentoDoExtrato => ({
  id: m.id, contaCorrenteId: m.contaCorrenteId, dia: diaEmManaus(m.dia), valor: m.valor.toFixed(2), descricao: m.descricao,
  estado: m.estado as MovimentoDoExtrato["estado"],
  pareceTarifa: pareceTarifa({ valor: m.valor.toFixed(2), tipoNoBanco: m.tipoNoBanco, descricao: m.descricao }),
});
const paraRegraDoMovimento = (m: LinhaDoMovimento): MovimentoParaConciliar => ({
  id: m.id, contaCorrenteId: m.contaCorrenteId, dia: diaEmManaus(m.dia), valor: m.valor.toFixed(2), estado: m.estado as MovimentoParaConciliar["estado"], lancamentoId: m.lancamentoId,
});
/** O recebimento da cobrança que casa com uma linha do extrato. */
const SELECAO_DO_RECEBIMENTO = { id: true, contaCorrenteId: true, dia: true, valor: true, conciliadaEm: true, conciliacaoMarcada: true } satisfies Prisma.BaixaDoLancamentoSelect;
type LinhaDoRecebimento = Prisma.BaixaDoLancamentoGetPayload<{ select: typeof SELECAO_DO_RECEBIMENTO }>;
/** Por recebimento: quanto a cobrança espera dele numa correção e se ela tem abatimento a manter. */
type CorrecaoDoLado = { esperado: Prisma.Decimal; jurosAcimaDe: Prisma.Decimal; comAbatimento: boolean };
/** O que a cobrança ainda tem a receber; a quitada (e a recebida a menor de antes das baixas) e a saída não têm saldo. */
const saldoEmAberto = (l: LinhaDoLancamento): string =>
  l.tipo === "saida" || estaLiquidado(l.etapa) ? "0.00" : Prisma.Decimal.max(0, l.valor.sub(l.valorRecebido ?? 0).sub(l.valorAbatido)).toFixed(2);
/** O que se concilia com uma linha do extrato: a saída paga inteira, ou UM recebimento da cobrança. */
type LadoDoPlugga = { l: LinhaDoLancamento; baixa: LinhaDoRecebimento | null };
const chaveDoLado = ({ l, baixa }: LadoDoPlugga): string => baixa?.id ?? l.id;
const paraRegraDoLado = ({ l, baixa }: LadoDoPlugga): LancamentoParaConciliar => baixa
  ? {
      id: baixa.id, tipo: l.tipo, contaCorrenteId: baixa.contaCorrenteId, etapa: baixa.conciliadaEm ? "conciliada" : "recebida", cancelado: l.canceladoEm !== null,
      liquidadoEm: diaEmManaus(baixa.dia), valorLiquidado: baixa.valor.toFixed(2), marcado: baixa.conciliacaoMarcada,
    }
  : {
      id: l.id, tipo: l.tipo, contaCorrenteId: l.contaCorrenteId, etapa: l.etapa, cancelado: l.canceladoEm !== null,
      liquidadoEm: l.liquidadoEm ? diaEmManaus(l.liquidadoEm) : null, valorLiquidado: l.valor.toFixed(2), marcado: l.conciliacaoMarcada,
    };

export type ContaDoExtrato = { id: string; companyId: CompanyKey; nome: string; numero: string | null };
export type ArquivoDoExtrato = { chave: string; nome: string; tamanho: number; sha256: string; origem: "ofx" | "csv" };

type LinhaDoExtrato = Prisma.ExtratoBancarioGetPayload<object>;
const paraExtrato = (e: LinhaDoExtrato, repetidos: number): ExtratoImportado => ({
  id: e.id,
  contaCorrenteId: e.contaCorrenteId,
  origem: e.origem as ExtratoImportado["origem"],
  arquivoNome: e.arquivoNome,
  periodo: { de: diaEmManaus(e.periodoDe), ate: diaEmManaus(e.periodoAte) },
  saldoInformado: e.saldoInformado && e.saldoInformadoEm ? { valor: e.saldoInformado.toFixed(2), em: diaEmManaus(e.saldoInformadoEm) } : null,
  movimentos: e.movimentos,
  novos: e.novos,
  repetidos,
  importadoEm: e.importadoEm.toISOString(),
});

/** 409 da receita guiada numa competência que já tem a cobrança do cliente, com a existente (como na cobrança manual). */
const jaHaCobranca = (existente: { id: string; codigo: string } | null, competencia: string | null): Conflito => {
  const mes = competencia ? ` em ${competencia.slice(5)}/${competencia.slice(0, 4)}` : " nesta competência";
  return new Conflito(
    `Já existe a cobrança ${existente ? `${existente.codigo} ` : ""}deste cliente${mes}: concilie a linha com ela (ou registre o recebimento nela).`,
    [{ campo: "competencia", problema: "Uma cobrança por cliente e competência." }],
    existente ? { existente } : undefined,
  );
};

/**
 * A conciliação (PLU-339): o extrato bancário importado e os movimentos dele. Quem tem a
 * tela Conciliação lê e importa (RLS); nada se apaga. A descrição dos movimentos é dado
 * bancário: não vai a evento nem a log.
 */
@Injectable()
export class PrismaConciliacaoRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
    @Optional() @Inject(ReflexosDoLancamento) private readonly reflexos: ReflexosDoLancamento = new ReflexosDoLancamento(),
  ) {}

  async conta(id: string): Promise<ContaDoExtrato> {
    const conta = await this.prisma.comContexto((tx) => tx.contaCorrente.findUnique({ where: { id }, select: { id: true, companyId: true, nome: true, numero: true } }));
    if (!conta) throw new NaoEncontrado("Conta corrente não encontrada.");
    return { ...conta, companyId: conta.companyId as CompanyKey };
  }

  /**
   * O extrato e os movimentos novos, numa transação, com a conta travada (duas importações
   * ao mesmo tempo não duplicam nada). O mesmo arquivo na mesma conta é recusado; o
   * movimento que já entrou por outro arquivo conta como repetido.
   */
  async importar(conta: ContaDoExtrato, arquivo: ArquivoDoExtrato, lido: ExtratoLido, principal: AuthPrincipal, agora: Date): Promise<ExtratoImportado> {
    return this.prisma.comContexto(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extrato.${conta.id}`}))`;
      const mesmo = await tx.extratoBancario.findUnique({ where: { contaCorrenteId_arquivoSha256: { contaCorrenteId: conta.id, arquivoSha256: arquivo.sha256 } }, select: { id: true, importadoEm: true } });
      if (mesmo) {
        throw new Conflito(`Este arquivo já foi importado nesta conta em ${diaEmManaus(mesmo.importadoEm).split("-").reverse().join("/")}.`, undefined, { existente: { id: mesmo.id } });
      }
      const novos = await this.movimentosNovos(tx, conta.id, lido.movimentos);

      const extrato = await tx.extratoBancario.create({
        data: {
          companyId: conta.companyId,
          contaCorrenteId: conta.id,
          origem: arquivo.origem,
          arquivoChave: arquivo.chave,
          arquivoNome: arquivo.nome,
          arquivoTamanho: arquivo.tamanho,
          arquivoSha256: arquivo.sha256,
          periodoDe: inicioDoDiaEmManaus(lido.periodo!.de),
          periodoAte: inicioDoDiaEmManaus(lido.periodo!.ate),
          saldoInformado: lido.saldo ? new Prisma.Decimal(lido.saldo.valor) : null,
          saldoInformadoEm: lido.saldo ? inicioDoDiaEmManaus(lido.saldo.em) : null,
          movimentos: lido.movimentos.length,
          novos: novos.length,
          importadoPorId: principal.kind === "user" ? principal.id : null,
          importadoEm: agora,
        },
      });
      if (novos.length > 0) {
        // O INSERT do runtime não inclui `estado`: o padrão do banco é 'pendente', e o
        // Prisma mandaria o default na lista de colunas, o que a concessão de coluna recusa.
        const linhas = novos.map((m) => Prisma.sql`(
          ${conta.companyId}, ${conta.id}::uuid, ${extrato.id}::uuid, ${inicioDoDiaEmManaus(m.dia)},
          ${m.valor}::numeric, ${m.descricao}, ${m.identificador}, ${m.tipoNoBanco}
        )`);
        await tx.$executeRaw`
          INSERT INTO public.movimentos_do_extrato
            (company_id, conta_corrente_id, extrato_id, dia, valor, descricao, identificador, tipo_no_banco)
          VALUES ${Prisma.join(linhas)}`;
      }
      // Só contagens: o conteúdo do extrato é dado bancário.
      await this.auditoria.append(tx, {
        eventName: "financeiro.extrato.importado",
        entityType: "extrato_bancario",
        entityId: extrato.id,
        companyId: conta.companyId,
        actorType: principal.kind === "user" ? "user" : "agent",
        actorId: principal.id,
        payload: { origem: arquivo.origem, movimentos: lido.movimentos.length, novos: novos.length },
        occurredAt: agora,
      });
      return paraExtrato(extrato, lido.movimentos.length - novos.length);
    });
  }

  /**
   * Os movimentos do arquivo que ainda não entraram na conta. Repetido é só o de mesmo
   * identificador E mesmo conteúdo (dia, valor e descrição). Há bancos que repetem o FITID:
   * com outro conteúdo, no arquivo ou contra o que já entrou, o movimento entra com o
   * identificador sufixado pelo conteúdo, e nada some em silêncio.
   */
  private async movimentosNovos(tx: Prisma.TransactionClient, contaId: string, movimentos: readonly MovimentoLido[]): Promise<MovimentoLido[]> {
    const sufixado = (m: MovimentoLido) => `${m.identificador}~${m.conteudo}`;
    const candidatos = [...new Set(movimentos.flatMap((m) => [m.identificador, sufixado(m)]))];
    const ja = await tx.$queryRaw<{ identificador: string; dia: Date; valor: Prisma.Decimal; descricao: string }[]>`
      SELECT identificador, dia, valor, descricao FROM public.movimentos_do_extrato
      WHERE conta_corrente_id = ${contaId}::uuid AND identificador = ANY(${candidatos}::text[])`;
    const existentes = new Map(ja.map((m) => [m.identificador, conteudoDoMovimento(diaEmManaus(m.dia), m.valor.toFixed(2), m.descricao)]));
    const doArquivo = new Map<string, string>();
    const novos: MovimentoLido[] = [];
    for (const m of movimentos) {
      const conflita = (conteudo: string | undefined) => conteudo !== undefined && conteudo !== m.conteudo;
      const identificador = conflita(existentes.get(m.identificador)) || conflita(doArquivo.get(m.identificador)) ? sufixado(m) : m.identificador;
      if (existentes.get(identificador) === m.conteudo || doArquivo.get(identificador) === m.conteudo) continue;
      doArquivo.set(identificador, m.conteudo);
      novos.push({ ...m, identificador });
    }
    return novos;
  }

  async listar(query: ListarMovimentosDoExtratoQuery): Promise<MovimentosDoExtratoResposta> {
    const de = inicioDoDiaEmManaus(query.de);
    const ate = inicioDoDiaEmManaus(query.ate);
    return this.prisma.comContexto(async (tx) => {
      const [movimentos, extratos] = await Promise.all([
        tx.movimentoDoExtrato.findMany({
          where: { contaCorrenteId: query.contaCorrenteId, dia: { gte: de, lte: ate } },
          orderBy: [{ dia: "desc" }, { identificador: "asc" }],
        }),
        tx.extratoBancario.findMany({
          where: { contaCorrenteId: query.contaCorrenteId, periodoDe: { lte: ate }, periodoAte: { gte: de } },
          orderBy: { importadoEm: "desc" },
        }),
      ]);
      return {
        itens: movimentos.map(paraMovimento),
        extratos: extratos.map((e) => paraExtrato(e, e.movimentos - e.novos)),
      };
    });
  }

  // ------------------------------------------------------------ conciliar (C3)

  async painel(escopo: EscopoDaConciliacao): Promise<PainelDaConciliacao> {
    return this.prisma.comContexto((tx) => this.painelNaTx(tx, escopo));
  }

  /** Concilia o par, com o mesmo valor; senão, 409 com a mensagem pronta. */
  async conciliar(movimentoId: string, lancamentoId: string, principal: AuthPrincipal, agora: Date, baixaId?: string): Promise<void> {
    await this.prisma.comContexto((tx) => this.conciliarNaTx(tx, movimentoId, lancamentoId, principal, agora, baixaId));
  }

  /**
   * Concilia os sugeridos do escopo, recalculados aqui (a lista da tela não vale); o par que mudou no meio do caminho fica. `vistos`
   * são os que a tela mostrava: dos que não foram, volta o motivo, para a pessoa saber que ficaram de fora.
   */
  async conciliarSugeridos(escopo: EscopoDaConciliacao, principal: AuthPrincipal, agora: Date, vistos?: readonly Conciliar[]): Promise<SugeridosConciliados> {
    return this.prisma.comContexto(async (tx) => {
      const painel = await this.painelNaTx(tx, escopo);
      const feitos = new Set<string>();
      // Só o que a pessoa viu: o par escondido pela busca, ou que chegou depois, continua sugerido.
      const naTela = vistos && new Map(vistos.map((v) => [`${v.movimentoId}:${v.lancamentoId}`, v.baixaId]));
      for (const par of painel.sugeridos) {
        const chave = `${par.movimento.id}:${par.lancamento.id}`;
        if (naTela && !naTela.has(chave)) continue;
        // O recebimento também é o que a pessoa viu: outro da mesma cobrança não entra no lugar dele.
        const baixaVista = naTela?.get(chave);
        if (baixaVista && baixaVista !== par.lancamento.baixaId) continue;
        try {
          await this.conciliarNaTx(tx, par.movimento.id, par.lancamento.id, principal, agora, par.lancamento.baixaId ?? undefined);
          feitos.add(par.movimento.id);
        } catch (erro) {
          if (!(erro instanceof EstadoInvalido)) throw erro;
        }
      }
      const deFora: SugeridosConciliados["deFora"] = [];
      for (const visto of vistos ?? []) {
        if (feitos.has(visto.movimentoId)) continue;
        deFora.push({ movimentoId: visto.movimentoId, lancamentoId: visto.lancamentoId, motivo: await this.porQueFicouDeFora(tx, visto) });
      }
      return { conciliados: feitos.size, deFora };
    });
  }

  /** Lê o estado de agora do par que a tela mostrava e que não foi conciliado. */
  private async porQueFicouDeFora(tx: Prisma.TransactionClient, { movimentoId, lancamentoId, baixaId }: Conciliar): Promise<MotivoDeForaDoLote> {
    const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId } });
    const lancamento = await tx.lancamento.findUnique({ where: { id: lancamentoId }, select: SELECAO_DO_LANCAMENTO });
    if (!movimento || !lancamento) return "lancamento_mudou";
    if (movimento.estado === "conciliado" || lancamento.etapa === "conciliada") return "ja_conciliado";
    if (lancamento.canceladoEm || (lancamento.tipo === "saida" && lancamento.etapa !== "paga")) return "lancamento_mudou";
    try {
      const { lado, problema } = await this.ladoDoPar(tx, lancamento, movimento, baixaId);
      if (lado.baixa?.conciliadaEm) return "ja_conciliado";
      return problema ? "lancamento_mudou" : "deixou_de_ser_sugerido";
    } catch (erro) {
      if (erro instanceof EstadoInvalido) return "lancamento_mudou";
      throw erro;
    }
  }

  /** Desfaz o par (a gerência confere no serviço): o lançamento volta a pago ou recebido, com o motivo na linha do tempo. */
  async desfazer(movimentoId: string, motivo: string, principal: AuthPrincipal, agora: Date): Promise<void> {
    await this.prisma.comContexto(async (tx) => {
      const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId }, select: { lancamentoId: true } });
      if (!movimento) throw new NaoEncontrado("Linha do extrato não encontrada.");
      if (!movimento.lancamentoId) throw new EstadoInvalido("Esta linha do extrato não está conciliada.");
      const lancamento = await this.travar(tx, movimento.lancamentoId, movimentoId);
      const atual = await tx.movimentoDoExtrato.findUniqueOrThrow({ where: { id: movimentoId }, select: { lancamentoId: true, baixaId: true } });
      if (atual.lancamentoId !== lancamento.id) throw new EstadoInvalido("A conciliação desta linha mudou: abra a conciliação de novo.");
      await tx.movimentoDoExtrato.update({ where: { id: movimentoId }, data: { estado: "pendente", lancamentoId: null, baixaId: null, conciliadoEm: null, conciliadoPorId: null } });
      if (atual.baixaId) {
        // Só este recebimento volta a sem extrato; a cobrança quitada volta a recebida, e a recebida em parte fica onde está.
        await tx.baixaDoLancamento.update({ where: { id: atual.baixaId }, data: { conciliadaEm: null, conciliadaPorId: null }, select: { id: true } });
        await assentarCobranca(tx, lancamento.id, { legado: lancamento.recebidoAMenorLegado });
      } else {
        await tx.lancamento.update({ where: { id: lancamento.id }, data: { etapa: "paga", conciliadoEm: null, conciliadoPorId: null } });
      }
      await tx.historicoDeLancamento.create({ data: { lancamentoId: lancamento.id, tipo: "conciliado", porId: principal.id, dados: { acao: "desfeito" }, texto: motivo, em: agora } });
      await this.registrar(tx, "financeiro.lancamento.conciliacao_desfeita", lancamento.id, lancamento.companyId, principal, agora, { comMotivo: true });
      await this.reflexos.aoMudar(tx, { lancamentoId: lancamento.id, empresa: lancamento.companyId, tipo: lancamento.tipo, etapaAntes: "conciliada", mudanca: "desconciliado", porId: principal.id });
    });
  }

  /** "Marcar pendente" e "Retomar": da linha do extrato (pendente ⇄ marcado) ou do lançamento pago sem extrato. */
  async marcar(alvo: { movimentoId: string } | { lancamentoId: string; baixaId?: string }, marcado: boolean): Promise<void> {
    await this.prisma.comContexto(async (tx) => {
      if ("movimentoId" in alvo) {
        const feito = await tx.movimentoDoExtrato.updateMany({ where: { id: alvo.movimentoId, estado: { in: ["pendente", "marcado"] } }, data: { estado: marcado ? "marcado" : "pendente" } });
        if (feito.count === 0) throw new EstadoInvalido("Esta linha do extrato já está conciliada ou não existe.");
        return;
      }
      const recebimentos = await tx.baixaDoLancamento.updateMany({
        where: { lancamentoId: alvo.lancamentoId, tipo: "recebimento", estornadaEm: null, conciliadaEm: null, ...(alvo.baixaId ? { id: alvo.baixaId } : {}) },
        data: { conciliacaoMarcada: marcado },
      });
      if (recebimentos.count > 0) return;
      if (alvo.baixaId && !(await tx.baixaDoLancamento.findFirst({ where: { id: alvo.baixaId, lancamentoId: alvo.lancamentoId, tipo: "recebimento", estornadaEm: null }, select: { id: true } }))) {
        throw new EstadoInvalido(RECEBIMENTO_MUDOU);
      }
      const feito = await tx.lancamento.updateMany({ where: { id: alvo.lancamentoId, tipo: "saida", etapa: "paga", canceladoEm: null }, data: { conciliacaoMarcada: marcado } });
      if (feito.count === 0) throw new EstadoInvalido("Só se marca o lançamento pago ou recebido que ainda não foi conciliado.");
    });
  }

  // ------------------------------------------------------------ criar na conciliação (C5)

  /** O que o diálogo "Criar tarifa" já traz: a categoria marcada da empresa e o fornecedor da última tarifa da conta. */
  async sugestaoDaTarifa(movimentoId: string): Promise<SugestaoDaTarifa> {
    return this.prisma.comContexto(async (tx) => {
      const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId } });
      if (!movimento) throw new NaoEncontrado("Linha do extrato não encontrada.");
      const sugestao = await this.sugestaoNaTx(tx, movimento);
      return { movimento: paraMovimento(movimento), ...sugestao };
    });
  }

  /** A tarifa de uma linha de débito: paga e conciliada com ela, numa transação. */
  async criarTarifa(input: CriarTarifa, principal: AuthPrincipal, agora: Date): Promise<LancamentoCriadoNaConciliacao> {
    return this.prisma.comContexto((tx) => this.criarTarifaNaTx(tx, input, principal, agora));
  }

  /**
   * "Criar as N tarifas": uma transação por linha, para a que falha não desfazer as outras nem
   * ficar pela metade. A sugestão da linha (categoria marcada, fornecedor da última tarifa da
   * conta) vem antes; o fornecedor e a categoria do pedido só preenchem o que falta.
   */
  async criarTarifas(movimentoIds: readonly string[], padrao: { fornecedorId?: string; categoriaId?: string }, principal: AuthPrincipal, agora: Date): Promise<{ criadas: number; recusadas: { movimentoId: string; mensagem: string }[] }> {
    let criadas = 0;
    const recusadas: { movimentoId: string; mensagem: string }[] = [];
    for (const movimentoId of movimentoIds) {
      try {
        await this.prisma.comContexto(async (tx) => {
          const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId } });
          if (!movimento) throw new NaoEncontrado("Linha do extrato não encontrada.");
          const sugestao = await this.sugestaoNaTx(tx, movimento);
          const fornecedorId = sugestao.fornecedor?.id ?? padrao.fornecedorId;
          if (!fornecedorId) throw new RequisicaoInvalida("Escolha o fornecedor da tarifa: esta conta ainda não tem tarifa anterior.", [{ campo: "fornecedorId", problema: "Escolha o fornecedor." }]);
          await this.criarTarifaNaTx(tx, { movimentoId, fornecedorId, categoriaId: sugestao.categoria?.id ?? padrao.categoriaId }, principal, agora);
        });
        criadas += 1;
      } catch (erro) {
        if (!(erro instanceof ErroDeDominio)) throw erro;
        recusadas.push({ movimentoId, mensagem: erro.message });
      }
    }
    return { criadas, recusadas };
  }

  /**
   * A criação guiada de uma linha sem par: a despesa (débito; a gerência confere no serviço) ou a
   * receita (crédito), no dia e na conta da linha, já paga ou recebida. Com o valor da linha,
   * conciliada com ela; com outro valor, só com `conciliar: false`, e a linha fica sem par. A receita cobrada acima da linha
   * recebeu a menor: pede a `diferenca`, recebe o da linha e pode conciliar.
   */
  async criarLancamento(input: CriarLancamentoDoExtrato, principal: AuthPrincipal, agora: Date): Promise<LancamentoCriadoNaConciliacao> {
    try {
      return await this.criarLancamentoNaTx(input, principal, agora);
    } catch (erro) {
      // A corrida com outra cobrança da mesma competência: o índice único decide, e a resposta é a mesma.
      if (input.tipo === "entrada" && erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
        const movimento = await this.prisma.comContexto((tx) => tx.movimentoDoExtrato.findUnique({ where: { id: input.movimentoId }, select: { companyId: true, dia: true } }));
        const existente = movimento && await this.prisma.comContexto((tx) => this.cobrancaDaCompetencia(tx, movimento.companyId, input.clienteId, input.competencia ?? diaEmManaus(movimento.dia).slice(0, 7)));
        throw jaHaCobranca(existente ?? null, input.competencia ?? (movimento ? diaEmManaus(movimento.dia).slice(0, 7) : null));
      }
      throw erro;
    }
  }

  private async criarLancamentoNaTx(input: CriarLancamentoDoExtrato, principal: AuthPrincipal, agora: Date): Promise<LancamentoCriadoNaConciliacao> {
    return this.prisma.comContexto(async (tx) => {
      const movimento = await this.linhaParaCriar(tx, input.movimentoId, input.tipo);
      const daLinha = movimento.valor.abs();
      const valor = input.valor === undefined ? daLinha : new Prisma.Decimal(input.valor);
      const aMenor = input.tipo === "entrada" && valor.gt(daLinha);
      if (aMenor && !input.diferenca) {
        const problema = `O valor cobrado é maior que o da linha do extrato (${valorEmReais(daLinha.toFixed(2))}). Informe se o restante continua a receber ou se é desconto ou imposto retido.`;
        throw new RequisicaoInvalida(problema, [{ campo: "valor", problema }]);
      }
      if (input.conciliar && !valor.equals(daLinha) && !aMenor) {
        throw new EstadoInvalido(`O valor é diferente do da linha do extrato (${valorEmReais(daLinha.toFixed(2))}): use o valor da linha, ou crie sem conciliar.`, [{ campo: "valor", problema: "Diferente do da linha." }]);
      }
      const dia = movimento.dia;
      // Os campos da janela Novo lançamento: o responsável (padrão, quem cria), o centro de custo da empresa da conta e a observação.
      if (input.projetoId) await this.garantirProjeto(tx, input.projetoId, movimento.companyId);
      const responsavelId = await this.garantirResponsavel(tx, input.responsavelId ?? undefined, principal);
      const comum = {
        companyId: movimento.companyId, contaCorrenteId: movimento.contaCorrenteId, descricao: input.descricao, valor, vencimento: dia,
        origem: "conciliacao" as const, criadoPorId: principal.id, responsavelId, obraId: input.projetoId ?? null, observacao: input.observacao ?? null,
      };
      let criado: { id: string; numero: number };
      if (input.tipo === "saida") {
        await this.garantirFornecedor(tx, input.fornecedorId);
        if (input.categoriaId) await this.garantirCategoria(tx, input.categoriaId, movimento.companyId, "despesa");
        criado = await tx.lancamento.create({
          data: {
            ...comum, tipo: "saida", fornecedorId: input.fornecedorId, categoriaId: input.categoriaId ?? null, forma: input.forma ?? null, etapa: "paga",
            pagoEm: dia, pagamentoRegistradoEm: agora, pagamentoRegistradoPorId: principal.id,
          },
          select: { id: true, numero: true },
        });
        await this.registrarCriacao(tx, criado.id, movimento.companyId, principal, agora, "saida", "conciliacao", input.forma ?? null);
      } else {
        await this.garantirCliente(tx, input.clienteId);
        await this.garantirCategoria(tx, input.categoriaId, movimento.companyId, "receita");
        const competencia = input.competencia ?? diaEmManaus(dia).slice(0, 7);
        // Uma cobrança por cliente e competência: o caso comum é o cliente ter pago a cobrança do mês
        // e a linha ter ficado sem par (outro valor ou fora da janela). Quem resolve é a existente.
        const existente = await this.cobrancaDaCompetencia(tx, movimento.companyId, input.clienteId, competencia);
        if (existente) throw jaHaCobranca(existente, competencia);
        const plano = semRecusa(planejarBaixa(valor, valor, aMenor ? daLinha : valor, input.diferenca));
        criado = await tx.lancamento.create({
          data: {
            ...comum, tipo: "entrada", clientId: input.clienteId, categoriaId: input.categoriaId, competencia,
            // Recebida por inteiro nasce quitada, e o banco grava a baixa. Com diferença, nasce em aberto e recebe logo abaixo.
            ...(aMenor ? { etapa: "gerada" } : { etapa: "recebida", recebidoEm: dia, valorRecebido: valor, recebimentoRegistradoEm: agora, recebimentoRegistradoPorId: principal.id }),
          },
          select: { id: true, numero: true },
        });
        if (aMenor) await gravarRecebimento(tx, plano, { lancamentoId: criado.id, empresa: movimento.companyId, contaCorrenteId: movimento.contaCorrenteId, dia, porId: principal.id, agora });
        await this.registrarCriacao(tx, criado.id, movimento.companyId, principal, agora, "entrada", "conciliacao", null, input.diferenca?.tipo);
      }
      await this.gravarOrigem(tx, criado.id, movimento.id);
      if (input.conciliar) await this.conciliarNaTx(tx, movimento.id, criado.id, principal, agora);
      return { lancamento: { id: criado.id, codigo: codigoDoLancamento(input.tipo, criado.numero) }, conciliado: input.conciliar };
    });
  }

  private async criarTarifaNaTx(tx: Prisma.TransactionClient, input: CriarTarifa, principal: AuthPrincipal, agora: Date): Promise<LancamentoCriadoNaConciliacao> {
    const movimento = await this.linhaParaCriar(tx, input.movimentoId, "saida", true);
    const marcada = await tx.categoriaFinanceira.findFirst({ where: { companyId: movimento.companyId, tarifaBancaria: true }, select: { id: true, codigo: true, nome: true } });
    // Sem a categoria de tarifas na empresa, a tarifa não nasce "para classificar": a pessoa escolhe.
    if (marcada && input.categoriaId && input.categoriaId !== marcada.id) {
      const problema = `A tarifa usa a categoria de tarifas da empresa (${marcada.codigo} · ${marcada.nome}). Para usar outra, troque a marca em Configurações › Categorias.`;
      throw new RequisicaoInvalida(problema, [{ campo: "categoriaId", problema }]);
    }
    const categoriaId = marcada?.id ?? input.categoriaId;
    if (!categoriaId) {
      const problema = "Escolha a categoria da tarifa: a empresa ainda não tem a categoria de tarifas bancárias (Configurações › Categorias).";
      throw new RequisicaoInvalida(problema, [{ campo: "categoriaId", problema }]);
    }
    if (!marcada) await this.garantirCategoria(tx, categoriaId, movimento.companyId, "despesa");
    await this.garantirFornecedor(tx, input.fornecedorId);
    const criado = await tx.lancamento.create({
      data: {
        tipo: "saida", companyId: movimento.companyId, contaCorrenteId: movimento.contaCorrenteId, fornecedorId: input.fornecedorId, categoriaId,
        descricao: input.descricao ?? "Tarifa bancária", valor: movimento.valor.abs(), vencimento: movimento.dia, forma: "debito_automatico",
        etapa: "paga", origem: "tarifa_bancaria", criadoPorId: principal.id,
        pagoEm: movimento.dia, pagamentoRegistradoEm: agora, pagamentoRegistradoPorId: principal.id,
      },
      select: { id: true, numero: true },
    });
    await this.registrarCriacao(tx, criado.id, movimento.companyId, principal, agora, "saida", "tarifa_bancaria", "debito_automatico");
    await this.gravarOrigem(tx, criado.id, movimento.id);
    await this.conciliarNaTx(tx, movimento.id, criado.id, principal, agora);
    return { lancamento: { id: criado.id, codigo: codigoDoLancamento("saida", criado.numero) }, conciliado: true };
  }

  // ------------------------------------------------------------ transferência entre contas (C6)

  /**
   * A transferência e as duas pernas, numa transação: a saída na origem, paga, e a entrada no
   * destino, recebida, com o mesmo valor e dia (o banco confere). Não pede nada aos conectores:
   * não é título nem pagamento a terceiro.
   */
  async criarTransferencia(
    dados: { contaOrigemId: string; contaDestinoId: string; valor: string; dia: string; descricao?: string },
    principal: AuthPrincipal,
    agora: Date,
  ): Promise<TransferenciaCriada> {
    return this.prisma.comContexto((tx) => this.criarTransferenciaNaTx(tx, dados, principal, agora));
  }

  /** De uma linha sem par: débito, a conta da linha é a origem; crédito, o destino. A perna da linha nasce conciliada. */
  async transferenciaDoExtrato(input: TransferenciaDoExtrato, principal: AuthPrincipal, agora: Date): Promise<TransferenciaCriada> {
    return this.prisma.comContexto(async (tx) => {
      await tx.$queryRaw`SELECT id FROM public.movimentos_do_extrato WHERE id = ${input.movimentoId}::uuid FOR UPDATE`;
      const sinal = await tx.movimentoDoExtrato.findUnique({ where: { id: input.movimentoId }, select: { valor: true } });
      if (!sinal) throw new NaoEncontrado("Linha do extrato não encontrada.");
      const debito = sinal.valor.isNegative();
      const movimento = await this.linhaParaCriar(tx, input.movimentoId, debito ? "saida" : "entrada");
      const daLinha = movimento.contaCorrenteId;
      const criada = await this.criarTransferenciaNaTx(tx, {
        contaOrigemId: debito ? daLinha : input.outraContaId,
        contaDestinoId: debito ? input.outraContaId : daLinha,
        valor: movimento.valor.abs().toFixed(2),
        dia: diaEmManaus(movimento.dia),
        descricao: input.descricao,
        doExtrato: true,
      }, principal, agora);
      const pernaDaLinha = debito ? criada.saida.id : criada.entrada.id;
      await this.gravarOrigem(tx, pernaDaLinha, movimento.id);
      await this.conciliarNaTx(tx, movimento.id, pernaDaLinha, principal, agora);
      return { ...criada, conciliado: true };
    });
  }

  private async criarTransferenciaNaTx(
    tx: Prisma.TransactionClient,
    dados: { contaOrigemId: string; contaDestinoId: string; valor: string; dia: string; descricao?: string; doExtrato?: boolean },
    principal: AuthPrincipal,
    agora: Date,
  ): Promise<TransferenciaCriada> {
    if (dados.contaOrigemId === dados.contaDestinoId) {
      throw new RequisicaoInvalida("Escolha duas contas diferentes.", [{ campo: "contaDestinoId", problema: "A mesma conta da origem." }]);
    }
    const contas = await tx.contaCorrente.findMany({ where: { id: { in: [dados.contaOrigemId, dados.contaDestinoId] } }, select: { id: true, companyId: true, nome: true, ativa: true } });
    const origem = contas.find((c) => c.id === dados.contaOrigemId);
    const destino = contas.find((c) => c.id === dados.contaDestinoId);
    const problema = (c: typeof origem): string | null =>
      !c ? "Escolha uma conta corrente." : !c.ativa ? `A conta ${c.nome} está inativa.` : null;
    for (const [campo, c] of [["contaOrigemId", origem], ["contaDestinoId", destino]] as const) {
      const p = problema(c);
      if (p) throw new RequisicaoInvalida(p, [{ campo, problema: p }]);
    }
    if (origem!.companyId !== destino!.companyId) {
      throw new RequisicaoInvalida("A transferência é entre contas da mesma empresa.", [{ campo: "contaDestinoId", problema: "Conta de outra empresa." }]);
    }
    // O dia da linha do extrato é o do banco; o informado à mão não pode ser futuro.
    if (!dados.doExtrato && dados.dia > diaEmManaus(agora)) throw new RequisicaoInvalida("O dia da transferência não pode ser futuro.", [{ campo: "dia", problema: "Dia futuro." }]);

    const dia = inicioDoDiaEmManaus(dados.dia);
    const valor = new Prisma.Decimal(dados.valor);
    const empresa = origem!.companyId;
    const descricao = dados.descricao ?? `Transferência de ${origem!.nome} para ${destino!.nome}`;
    const t = await tx.transferencia.create({
      data: { companyId: empresa, contaOrigemId: origem!.id, contaDestinoId: destino!.id, valor, dia, descricao, criadaPorId: principal.kind === "user" ? principal.id : null },
      select: { id: true, numero: true },
    });
    const perna = { companyId: empresa, descricao, valor, vencimento: dia, origem: "transferencia" as const, transferenciaId: t.id, criadoPorId: principal.id };
    const saida = await tx.lancamento.create({
      data: { ...perna, tipo: "saida", contaCorrenteId: origem!.id, forma: "transferencia", etapa: "paga", pagoEm: dia, pagamentoRegistradoEm: agora, pagamentoRegistradoPorId: principal.id },
      select: { id: true },
    });
    const entrada = await tx.lancamento.create({
      data: { ...perna, tipo: "entrada", contaCorrenteId: destino!.id, etapa: "recebida", recebidoEm: dia, valorRecebido: valor, recebimentoRegistradoEm: agora, recebimentoRegistradoPorId: principal.id },
      select: { id: true },
    });
    // Sem o valor nem os nomes das contas no evento: as pernas e o sentido bastam.
    for (const [id, tipo] of [[saida.id, "saida"], [entrada.id, "entrada"]] as const) {
      await this.auditoria.append(tx, {
        eventName: "financeiro.lancamento.created", entityType: "lancamento", entityId: id, companyId: empresa,
        actorType: principal.kind === "user" ? "user" : "agent", actorId: principal.id, payload: { tipo, origem: "transferencia", transferencia: t.id }, occurredAt: agora,
      });
    }
    return {
      transferencia: { id: t.id, codigo: codigoDaTransferencia(t.numero) },
      saida: { id: saida.id, codigo: codigoDoLancamento("saida", t.numero, "transferencia") },
      entrada: { id: entrada.id, codigo: codigoDoLancamento("entrada", t.numero, "transferencia") },
      conciliado: false,
    };
  }

  /** A linha travada, se ainda pode virar um lançamento do tipo pedido; senão, 409 com quem chegou antes. */
  private async linhaParaCriar(tx: Prisma.TransactionClient, movimentoId: string, tipo: "saida" | "entrada", tarifa = false): Promise<LinhaDoMovimento> {
    await tx.$queryRaw`SELECT id FROM public.movimentos_do_extrato WHERE id = ${movimentoId}::uuid FOR UPDATE`;
    const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId }, include: { conciliadoPor: { select: { name: true } } } });
    if (!movimento) throw new NaoEncontrado("Linha do extrato não encontrada.");
    if (movimento.estado === "conciliado") throw new EstadoInvalido(`Esta linha já foi conciliada${movimento.conciliadoPor ? ` por ${movimento.conciliadoPor.name}` : ""}.`);
    const problema = problemaDaLinhaParaCriar({ valor: movimento.valor.toFixed(2), estado: movimento.estado }, tipo, tarifa);
    if (problema) throw new EstadoInvalido(problema);
    // A linha "sem conciliar" (outro valor) fica pendente: o reenvio não cria um segundo lançamento.
    const criado = await this.criadoDaLinha(tx, movimentoId);
    if (criado) {
      throw new Conflito(`Esta linha do extrato já gerou ${criado.codigo}: concilie a linha com ele (ou corrija o valor dele).`, [{ campo: "movimentoId", problema: "A linha já gerou um lançamento." }], { existente: criado });
    }
    return movimento;
  }

  /** O lançamento vivo que já nasceu desta linha, com o código e o tipo para a tela abrir (ou não oferecer). */
  private async criadoDaLinha(tx: Prisma.TransactionClient, movimentoId: string): Promise<{ id: string; codigo: string; tipo: "saida" | "entrada" } | null> {
    const [l] = await tx.$queryRaw<{ id: string; tipo: "saida" | "entrada"; numero: number; origem: string; numeroDaTransferencia: number | null }[]>`
      SELECT l.id::text AS id, l.tipo::text AS tipo, l.numero::int AS numero, l.origem::text AS origem, t.numero::int AS "numeroDaTransferencia"
      FROM public.lancamentos l LEFT JOIN public.transferencias t ON t.id = l.transferencia_id
      WHERE l.movimento_de_origem_id = ${movimentoId}::uuid AND l.cancelado_em IS NULL
      LIMIT 1`;
    if (!l) return null;
    const transferencia = l.origem === "transferencia" && l.numeroDaTransferencia !== null;
    return { id: l.id, tipo: l.tipo, codigo: transferencia ? codigoDoLancamento(l.tipo, l.numeroDaTransferencia!, "transferencia") : codigoDoLancamento(l.tipo, l.numero) };
  }

  /**
   * A linha de origem no lançamento recém-criado (migration 20261127150339). Pelo SQL: o client do
   * Prisma pode ainda não ter a coluna. O índice parcial segura a corrida que escapar da trava da linha.
   */
  private async gravarOrigem(tx: Prisma.TransactionClient, lancamentoId: string, movimentoId: string): Promise<void> {
    try {
      await tx.$executeRaw`UPDATE public.lancamentos SET movimento_de_origem_id = ${movimentoId}::uuid WHERE id = ${lancamentoId}::uuid`;
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && /23505|lancamentos_um_por_movimento_de_origem/.test(`${erro.code} ${JSON.stringify(erro.meta ?? {})}`)) {
        throw new Conflito("Esta linha do extrato já gerou um lançamento: abra a conciliação de novo.");
      }
      throw erro;
    }
  }

  private async sugestaoNaTx(tx: Prisma.TransactionClient, movimento: LinhaDoMovimento): Promise<Omit<SugestaoDaTarifa, "movimento">> {
    const [categoria, ultima] = await Promise.all([
      tx.categoriaFinanceira.findFirst({ where: { companyId: movimento.companyId, tarifaBancaria: true }, select: { id: true, codigo: true, nome: true } }),
      tx.lancamento.findFirst({
        where: { contaCorrenteId: movimento.contaCorrenteId, origem: "tarifa_bancaria" },
        orderBy: { createdAt: "desc" },
        select: { fornecedor: { select: { id: true, nome: true, ativo: true } } },
      }),
    ]);
    const f = ultima?.fornecedor;
    return { categoria, fornecedor: f?.ativo ? { id: f.id, nome: f.nome } : null };
  }

  /** O evento da criação e o do pagamento (ou recebimento), e os conectores na mesma ordem: criado, depois liquidado. */
  private async registrarCriacao(
    tx: Prisma.TransactionClient, id: string, empresa: string, principal: AuthPrincipal, agora: Date,
    tipo: "saida" | "entrada", origem: "tarifa_bancaria" | "conciliacao", forma: string | null, diferenca?: string,
  ): Promise<void> {
    const evento = (eventName: NomeDeEventoDoCatalogo, payload: Record<string, unknown>) => this.auditoria.append(tx, {
      eventName, entityType: "lancamento", entityId: id, companyId: empresa,
      actorType: principal.kind === "user" ? "user" : "agent", actorId: principal.id, payload, occurredAt: agora,
    });
    await evento("financeiro.lancamento.created", { tipo, origem });
    await evento(tipo === "saida" ? "financeiro.lancamento.pago" : "financeiro.lancamento.recebido", tipo === "saida" ? { forma } : diferenca ? { diferenca } : {});
    // O título vai aos conectores como qualquer outro: criado e, em seguida, pago ou recebido (a baixa).
    const etapaAntes = tipo === "saida" ? "aberta" : "gerada";
    await this.reflexos.aoMudar(tx, { lancamentoId: id, empresa, tipo, etapaAntes, mudanca: "criado", porId: principal.id });
    await this.reflexos.aoMudar(tx, { lancamentoId: id, empresa, tipo, etapaAntes, mudanca: tipo === "saida" ? "pago" : diferenca === "falta_receber" ? "recebido_em_parte" : "recebido", porId: principal.id });
  }

  private async garantirFornecedor(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const f = await tx.fornecedor.findUnique({ where: { id }, select: { ativo: true } });
    if (!f) throw new RequisicaoInvalida("Fornecedor não encontrado.", [{ campo: "fornecedorId", problema: "Escolha um fornecedor do cadastro." }]);
    if (!f.ativo) throw new RequisicaoInvalida("Fornecedor inativo.", [{ campo: "fornecedorId", problema: "O fornecedor está inativo." }]);
  }

  private async garantirCategoria(tx: Prisma.TransactionClient, id: string, empresa: string, tipo: "despesa" | "receita"): Promise<void> {
    const c = await tx.categoriaFinanceira.findUnique({ where: { id }, select: { companyId: true, tipo: true, ativa: true } });
    const problema = !c ? "Escolha uma categoria da empresa."
      : c.companyId !== empresa ? "A categoria é de outra empresa."
      : c.tipo !== tipo ? (tipo === "despesa" ? "A despesa usa categoria de despesa." : "A receita usa categoria de receita.")
      : !c.ativa ? "A categoria está inativa." : null;
    if (problema) throw new RequisicaoInvalida(problema, [{ campo: "categoriaId", problema }]);
  }

  /**
   * O responsável do lançamento criado da linha: sem escolha, quem cria; outra pessoa tem de ser ativa e do Financeiro
   * (a lista que o campo oferece). Quem cria sempre vale, mesmo sendo Admin, que não está na lista do departamento.
   */
  private async garantirResponsavel(tx: Prisma.TransactionClient, escolhido: string | undefined, principal: AuthPrincipal): Promise<string> {
    if (!escolhido || escolhido === principal.id) return principal.id;
    const [achado] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.pessoas_de_tarefas('financeiro', NULL::uuid[]) WHERE id = ${escolhido}::uuid`;
    if (!achado) throw new RequisicaoInvalida("Responsável precisa ser uma pessoa ativa do Financeiro.", [{ campo: "responsavelId", problema: "Escolha uma pessoa do Financeiro." }]);
    return escolhido;
  }

  /** O centro de custo do lançamento: existe, está ativo e é da empresa da conta da linha (a regra da criação normal). */
  private async garantirProjeto(tx: Prisma.TransactionClient, id: string, empresa: string): Promise<void> {
    const p = await tx.obra.findUnique({ where: { id }, select: { companyId: true, ativa: true } });
    const problema = !p ? "Escolha um projeto da empresa."
      : p.companyId !== empresa ? "O projeto é de outra empresa."
      : !p.ativa ? "O projeto está inativo." : null;
    if (problema) throw new RequisicaoInvalida(problema, [{ campo: "projetoId", problema }]);
  }

  private async cobrancaDaCompetencia(tx: Prisma.TransactionClient, empresa: string, clienteId: string, competencia: string): Promise<{ id: string; codigo: string } | null> {
    const l = await tx.lancamento.findFirst({ where: { tipo: "entrada", companyId: empresa, clientId: clienteId, competencia, canceladoEm: null }, select: { id: true, numero: true } });
    return l ? { id: l.id, codigo: codigoDoLancamento("entrada", l.numero) } : null;
  }

  /** O cliente pela função do Financeiro (que não lê `clients`): existe e a pessoa alcança. */
  private async garantirCliente(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const achados = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.clientes_para_financeiro(NULL, ${[id]}::uuid[])`;
    if (achados.length === 0) throw new RequisicaoInvalida("Cliente não encontrado.", [{ campo: "clienteId", problema: "Escolha um cliente do cadastro." }]);
  }

  private async painelNaTx(tx: Prisma.TransactionClient, escopo: EscopoDaConciliacao): Promise<PainelDaConciliacao> {
    const de = inicioDoDiaEmManaus(escopo.de);
    const ate = inicioDoDiaEmManaus(escopo.ate);
    const daConta = { ...(escopo.contaCorrenteId ? { contaCorrenteId: escopo.contaCorrenteId } : {}), ...(escopo.empresa ? { companyId: escopo.empresa } : {}) };
    const [movimentos, extratos] = await Promise.all([
      tx.movimentoDoExtrato.findMany({ where: { ...daConta, dia: { gte: de, lte: ate } }, include: { conciliadoPor: { select: { id: true, name: true } } }, orderBy: [{ dia: "desc" }, { identificador: "asc" }] }),
      tx.extratoBancario.findMany({ where: { ...daConta, periodoDe: { lte: ate }, periodoAte: { gte: de } }, orderBy: { importadoEm: "desc" } }),
    ]);
    // As contas pagas e os recebimentos da janela (o período com a folga da sugestão) e os já conciliados com estas linhas. A
    // cobrança entra uma vez por recebimento, mesmo recebida em parte: cada um tem o seu dia, a sua conta e a sua linha no banco.
    const janelaDe = new Date(de.getTime() - JANELA_DA_SUGESTAO_DIAS * DIA_MS);
    const janelaAte = new Date(ate.getTime() + JANELA_DA_SUGESTAO_DIAS * DIA_MS);
    const conciliadosIds = movimentos.map((m) => m.lancamentoId).filter((id): id is string => id !== null);
    const baixasConciliadas = movimentos.map((m) => m.baixaId).filter((id): id is string => id !== null);
    const [saidas, recebimentos] = await Promise.all([
      tx.lancamento.findMany({
        where: {
          ...daConta,
          tipo: "saida",
          contaCorrenteId: escopo.contaCorrenteId ?? { not: null },
          canceladoEm: null,
          OR: [{ etapa: "paga", liquidadoEm: { gte: janelaDe, lte: janelaAte } }, { id: { in: conciliadosIds } }],
        },
        select: SELECAO_DO_LANCAMENTO,
      }),
      tx.baixaDoLancamento.findMany({
        where: {
          ...daConta,
          tipo: "recebimento",
          contaCorrenteId: escopo.contaCorrenteId ?? { not: null },
          estornadaEm: null,
          OR: [{ conciliadaEm: null, dia: { gte: janelaDe, lte: janelaAte } }, { id: { in: baixasConciliadas } }],
        },
        select: { ...SELECAO_DO_RECEBIMENTO, lancamento: { select: SELECAO_DO_LANCAMENTO } },
      }),
    ]);
    const lados: LadoDoPlugga[] = [...saidas.map((l) => ({ l, baixa: null })), ...recebimentos.map(({ lancamento, ...baixa }) => ({ l: lancamento, baixa }))];
    const clientes = await this.nomesDeClientes(tx, lados.map(({ l }) => l.clientId));
    const porChave = new Map(lados.map((lado) => [chaveDoLado(lado), lado]));
    const correcoes = await this.correcoesDe(tx, recebimentos);
    const corrigidos = new Set((await tx.historicoDeLancamento.findMany({ where: { lancamentoId: { in: conciliadosIds }, tipo: "valor_corrigido" }, select: { lancamentoId: true } })).map((h) => h.lancamentoId));
    const movPorId = new Map(movimentos.map((m) => [m.id, m]));
    // Nas regras, o lado do Plugga OS é identificado pela chave dele: o recebimento, na entrada; o lançamento, na saída.
    const r = montarPainel(movimentos.map((m) => ({ ...paraRegraDoMovimento(m), lancamentoId: m.baixaId ?? m.lancamentoId })), lados.map(paraRegraDoLado), { de: escopo.de, ate: escopo.ate });
    const lado = (l: LancamentoParaConciliar) => this.paraLancamento(porChave.get(l.id)!, clientes, correcoes);
    const linha = (m: MovimentoParaConciliar) => paraMovimento(movPorId.get(m.id)!);

    const centavos = (v: string) => BigInt(Math.round(Math.abs(Number(v)) * 100));
    const falta = r.semLancamento.reduce((t, m) => t + centavos(m.valor), 0n)
      + r.sugeridos.reduce((t, [m]) => t + centavos(m.valor), 0n)
      + r.valorDiferente.reduce((t, [m]) => t + centavos(m.valor), 0n)
      + r.semExtrato.reduce((t, l) => t + centavos(l.valorLiquidado), 0n);
    return {
      escopo: { contaCorrenteId: escopo.contaCorrenteId ?? null, empresa: escopo.empresa ?? null, de: escopo.de, ate: escopo.ate },
      resumo: {
        movimentos: movimentos.length, conciliados: r.conciliados.length, sugeridos: r.sugeridos.length, valorDiferente: r.valorDiferente.length,
        semLancamento: r.semLancamento.length, semExtrato: r.semExtrato.length, faltaConciliar: `${falta / 100n}.${(falta % 100n).toString().padStart(2, "0")}`,
      },
      sugeridos: r.sugeridos.map(([m, l]) => ({ movimento: linha(m), lancamento: lado(l) })),
      valorDiferente: r.valorDiferente.map(([m, l, diferenca]) => ({ movimento: linha(m), lancamento: lado(l), diferenca })),
      semLancamento: r.semLancamento.map((m) => ({ ...linha(m), candidatos: r.candidatos.doMovimento.get(m.id) ?? [], deOutroValor: r.candidatos.deOutroValor.get(m.id) ?? [] })),
      semExtrato: r.semExtrato.map((l) => ({ ...lado(l), candidatos: r.candidatos.doLancamento.get(l.id) ?? [] })),
      // Os candidatos de fora do período (a janela de ±3 dias), que não estão em semExtrato.
      lancamentosCandidatos: [...new Set([...r.candidatos.doMovimento.values(), ...r.candidatos.deOutroValor.values()].flat())]
        .filter((id) => !r.semExtrato.some((l) => l.id === id))
        .map((id) => this.paraLancamento(porChave.get(id)!, clientes, correcoes)),
      conciliados: r.conciliados.map(([m, l]) => {
        const doBanco = movPorId.get(m.id)!;
        return {
          valorCorrigido: corrigidos.has(porChave.get(l.id)!.l.id),
          movimento: linha(m), lancamento: lado(l), conciliadoEm: (doBanco.conciliadoEm ?? new Date(0)).toISOString(),
          conciliadoPor: doBanco.conciliadoPor ? { id: doBanco.conciliadoPor.id, nome: doBanco.conciliadoPor.name } : null,
        };
      }),
      extratos: extratos.map((e) => paraExtrato(e, e.movimentos - e.novos)),
    };
  }

  private async conciliarNaTx(tx: Prisma.TransactionClient, movimentoId: string, lancamentoId: string, principal: AuthPrincipal, agora: Date, baixaId?: string): Promise<void> {
    const lancamento = await this.travar(tx, lancamentoId, movimentoId);
    const movimento = await tx.movimentoDoExtrato.findUnique({ where: { id: movimentoId }, include: { conciliadoPor: { select: { name: true } } } });
    if (!movimento) throw new NaoEncontrado("Linha do extrato não encontrada.");
    // Quem chegou antes, com o nome, para a pessoa entender o 409.
    if (movimento.estado === "conciliado") throw new EstadoInvalido(`Esta linha já foi conciliada${movimento.conciliadoPor ? ` por ${movimento.conciliadoPor.name}` : ""}.`);
    const { lado, problema } = await this.ladoDoPar(tx, lancamento, movimento, baixaId);
    if (lancamento.etapa === "conciliada" || lado.baixa?.conciliadaEm) {
      const por = (await tx.lancamento.findUnique({ where: { id: lancamentoId }, select: { conciliadoPor: { select: { name: true } } } }))?.conciliadoPor?.name;
      throw new EstadoInvalido(`Este lançamento já foi conciliado${por ? ` por ${por}` : ""}.`);
    }
    if (problema) throw new EstadoInvalido(problema);
    const porId = principal.kind === "user" ? principal.id : null;
    await tx.movimentoDoExtrato.update({ where: { id: movimentoId }, data: { estado: "conciliado", lancamentoId, baixaId: lado.baixa?.id ?? null, conciliadoEm: agora, conciliadoPorId: porId } });
    if (lado.baixa) {
      // A cobrança só fica conciliada quando quitou e todos os recebimentos dela estão no extrato.
      await tx.baixaDoLancamento.update({ where: { id: lado.baixa.id }, data: { conciliadaEm: agora, conciliadaPorId: porId, conciliacaoMarcada: false }, select: { id: true } });
      await assentarCobranca(tx, lancamentoId, { legado: lancamento.recebidoAMenorLegado });
    } else {
      await tx.lancamento.update({ where: { id: lancamentoId }, data: { etapa: "conciliada", conciliadoEm: agora, conciliadoPorId: porId, conciliacaoMarcada: false } });
    }
    await this.registrar(tx, "financeiro.lancamento.conciliado", lancamentoId, lancamento.companyId, principal, agora, { tipo: lancamento.tipo });
    await this.reflexos.aoMudar(tx, { lancamentoId, empresa: lancamento.companyId, tipo: lancamento.tipo, etapaAntes: lancamento.etapa, mudanca: "conciliado", porId: principal.id });
  }

  /**
   * O lado do Plugga OS do par e por que ele não concilia, se não concilia. Na cobrança, o recebimento pedido ou, sem pedido, o
   * que casa com a linha no dia mais próximo; sem nenhum que case, o primeiro em aberto diz o motivo. A cobrança nunca pareia
   * sem um recebimento ativo: o pedido que já não existe (estornado, corrigido, de outra cobrança) é recusado.
   */
  private async ladoDoPar(tx: Prisma.TransactionClient, l: LinhaDoLancamento, movimento: LinhaDoMovimento, baixaId: string | undefined): Promise<{ lado: LadoDoPlugga; problema: string | null }> {
    const comProblema = (lado: LadoDoPlugga) => ({ lado, problema: problemaDoPar(paraRegraDoMovimento(movimento), paraRegraDoLado(lado)) });
    if (l.tipo === "saida") return comProblema({ l, baixa: null });
    const recebimentos = await tx.baixaDoLancamento.findMany({
      where: { lancamentoId: l.id, tipo: "recebimento", estornadaEm: null, ...(baixaId ? { id: baixaId } : {}) }, select: SELECAO_DO_RECEBIMENTO, orderBy: [{ dia: "asc" }, { id: "asc" }],
    });
    if (recebimentos.length === 0) {
      if (baixaId) throw new EstadoInvalido(RECEBIMENTO_MUDOU);
      const semRecebimento = comProblema({ l, baixa: null });
      return { ...semRecebimento, problema: semRecebimento.problema ?? RECEBIMENTO_MUDOU };
    }
    const distancia = (b: LinhaDoRecebimento) => Math.abs(b.dia.getTime() - movimento.dia.getTime());
    const lados = recebimentos.sort((a, b) => distancia(a) - distancia(b)).map((baixa) => comProblema({ l, baixa }));
    return lados.find((x) => x.problema === null) ?? lados.find((x) => !x.lado.baixa?.conciliadaEm) ?? lados[0]!;
  }

  /** Trava o lançamento antes da linha do extrato: a mesma ordem do resto do Financeiro. */
  private async travar(tx: Prisma.TransactionClient, lancamentoId: string, movimentoId: string): Promise<LinhaDoLancamento> {
    const travados = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.lancamentos WHERE id = ${lancamentoId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM public.movimentos_do_extrato WHERE id = ${movimentoId}::uuid FOR UPDATE`;
    const lancamento = travados.length === 0 ? null : await tx.lancamento.findUnique({ where: { id: lancamentoId }, select: SELECAO_DO_LANCAMENTO });
    if (!lancamento) throw new NaoEncontrado("Lançamento não encontrado.");
    return lancamento;
  }

  /** A mesma conta da correção: o que veio com o registro fica; o que uma correção criou, sai. */
  private async correcoesDe(tx: Prisma.TransactionClient, recebimentos: readonly { id: string; lancamento: { id: string; valor: Prisma.Decimal } }[]): Promise<Map<string, CorrecaoDoLado>> {
    const doLancamento = await lerBaixasDosLancamentos(tx, [...new Set(recebimentos.map((r) => r.lancamento.id))]);
    return new Map(recebimentos.map(({ id, lancamento }) => {
      const baixas = doLancamento.get(lancamento.id)!;
      const { esperado, jurosAcimaDe, comAbatimento } = contextoDaCorrecao(lancamento.valor, baixas, baixas.find((b) => b.id === id)!);
      return [id, { esperado, jurosAcimaDe, comAbatimento }];
    }));
  }

  private paraLancamento({ l, baixa }: LadoDoPlugga, clientes: Map<string, string>, correcoes: Map<string, CorrecaoDoLado>): LancamentoNaConciliacao {
    const correcao = baixa ? correcoes.get(baixa.id) : undefined;
    return {
      id: l.id, baixaId: baixa?.id ?? null, esperado: correcao ? correcao.esperado.toFixed(2) : null, jurosAcimaDe: correcao ? correcao.jurosAcimaDe.toFixed(2) : null, comAbatimento: correcao?.comAbatimento ?? false, saldoEmAberto: saldoEmAberto(l), tipo: l.tipo, codigo: codigoDoLancamento(l.tipo, l.numero, l.origem), empresa: l.companyId as CompanyKey, contaCorrenteId: (baixa?.contaCorrenteId ?? l.contaCorrenteId)!,
      favorecido: l.transferencia
        ? (l.tipo === "saida" ? `Transferência para ${l.transferencia.contaDestino.nome}` : `Transferência de ${l.transferencia.contaOrigem.nome}`)
        : l.tipo === "saida" ? (l.fornecedor?.nome ?? "Fornecedor") : ((l.clientId && clientes.get(l.clientId)) || "Cliente"),
      ...(l.transferencia ? { transferencia: true } : {}),
      descricao: l.descricao, valor: (baixa?.valor ?? l.valor).toFixed(2), liquidadoEm: diaEmManaus(baixa?.dia ?? l.liquidadoEm!),
      marcado: baixa?.conciliacaoMarcada ?? l.conciliacaoMarcada,
    };
  }

  /** O Financeiro não lê `clients` (é do CRM): só o nome, pela função. */
  private async nomesDeClientes(tx: Prisma.TransactionClient, ids: (string | null)[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter((id): id is string => id !== null))];
    if (unicos.length === 0) return new Map();
    const linhas = await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM plugga_security.clientes_para_financeiro(NULL, ${unicos}::uuid[])`;
    return new Map(linhas.map((l) => [l.id, l.name]));
  }

  private registrar(tx: Prisma.TransactionClient, eventName: "financeiro.lancamento.conciliado" | "financeiro.lancamento.conciliacao_desfeita", lancamentoId: string, companyId: string, principal: AuthPrincipal, agora: Date, payload: Record<string, unknown>): Promise<void> {
    return this.auditoria.append(tx, {
      eventName, entityType: "lancamento", entityId: lancamentoId, companyId,
      actorType: principal.kind === "user" ? "user" : "agent", actorId: principal.id, payload, occurredAt: agora,
    });
  }
}
