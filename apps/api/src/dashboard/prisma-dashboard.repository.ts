import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey } from "@plugga/shared";

import { inicioDoDiaEmManaus } from "../compras/dias-uteis";
import { filtroDeAtencao } from "../engenharia/prisma-engenharia.repository";
import { etapasEmAberto } from "../financeiro/financeiro.rules";
import { SEM_TRANSFERENCIA } from "../financeiro/status-dos-lancamentos";
import { PrismaService } from "../prisma/prisma.service";
import { somarDias, trimestreDe } from "./dashboard.rules";

const ZERO = new Prisma.Decimal(0);
const ENCERRADAS = ["concluida", "cancelada"] as const;

export type OrdemConcluida = { abertaEm: Date; concluidaEm: Date; prazo: Date; refeita: boolean };

/**
 * Consultas agregadas do Dashboard, cada uma na própria transação (a falha de um bloco não
 * derruba os outros). Quem recorta linhas é o RLS de cada tabela, na sessão de quem lê.
 * Nenhuma consulta carrega lista inteira: só somas, contagens e as O.S. concluídas no mês.
 */
@Injectable()
export class PrismaDashboardRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Recebido por mês ("aaaa-mm") desde `desde`, cada recebimento no mês dele, e o saldo que ainda vence de hoje até `ate`. */
  async faturamento(desde: string, hoje: string, ate: string): Promise<{ porMes: Map<string, Prisma.Decimal>; previsto: Prisma.Decimal }> {
    return this.prisma.comContexto(async (tx) => {
      const linhas = await tx.$queryRaw<{ mes: string; valor: Prisma.Decimal }[]>`
        SELECT to_char(b.dia AT TIME ZONE 'America/Manaus', 'YYYY-MM') AS mes,
               sum(b.valor) AS valor
          FROM baixas_do_lancamento b JOIN lancamentos l ON l.id = b.lancamento_id
         WHERE b.tipo::text = 'recebimento' AND b.estornada_em IS NULL AND l.origem::text <> 'transferencia'
           AND b.dia >= ${inicioDoDiaEmManaus(desde)}
         GROUP BY 1`;
      const aberto = await tx.lancamento.aggregate({
        where: { AND: [SEM_TRANSFERENCIA, { tipo: "entrada", canceladoEm: null, etapa: { in: etapasEmAberto }, vencimento: { gte: inicioDoDiaEmManaus(hoje), lte: inicioDoDiaEmManaus(ate) } }] },
        _sum: { saldoEmAberto: true },
      });
      return { porMes: new Map(linhas.map((l) => [l.mes, new Prisma.Decimal(l.valor)])), previsto: aberto._sum.saldoEmAberto ?? ZERO };
    });
  }

  /** Os mesmos recortes da Previsão e do quadro do CRM: nada arquivado, ganho pelo dia de fechamento em Manaus. */
  async comercial(hoje: string, inicioDoMes: string, fimDoMes: string) {
    const trimestre = trimestreDe(hoje);
    const de = (dia: string) => inicioDoDiaEmManaus(dia);
    const depoisDe = (dia: string) => inicioDoDiaEmManaus(somarDias(dia, 1));
    return this.prisma.comContexto(async (tx) => {
      const vivo: Prisma.DealWhereInput = { archivedAt: null, pipeline: { archivedAt: null } };
      const doMes = { gte: de(inicioDoMes), lt: depoisDe(fimDoMes) };
      const [ganhos, ganhosComValor, perdidos, aberto, leads, metas] = await Promise.all([
        tx.deal.aggregate({ where: { ...vivo, status: "won", closedAt: doMes }, _sum: { value: true }, _count: { _all: true } }),
        tx.deal.count({ where: { ...vivo, status: "won", closedAt: doMes, value: { not: null } } }),
        tx.deal.count({ where: { ...vivo, status: "lost", closedAt: doMes } }),
        tx.deal.aggregate({ where: { ...vivo, status: "open" }, _sum: { value: true } }),
        tx.deal.count({ where: { ...vivo, createdAt: doMes } }),
        tx.forecastGoal.findMany({ select: { companyId: true, quarterlyGoal: true } }),
      ]);
      const comMeta = metas.map((m) => m.companyId as CompanyKey);
      const trimestral = comMeta.length === 0 ? null : await tx.deal.aggregate({
        where: { archivedAt: null, pipeline: { archivedAt: null, companyId: { in: comMeta } }, status: "won", closedAt: { gte: de(trimestre.inicio), lt: depoisDe(trimestre.fim) } },
        _sum: { value: true },
      });
      return {
        vendasNoMes: ganhos._sum.value ?? ZERO,
        fechadosNoMes: ganhos._count._all,
        ganhosComValor,
        perdidosNoMes: perdidos,
        pipelineAberto: aberto._sum.value ?? ZERO,
        leadsNoMes: leads,
        metaDoTrimestre: metas.reduce((t, m) => t.add(m.quarterlyGoal), ZERO),
        realizadoNoTrimestre: trimestral?._sum.value ?? ZERO,
      };
    });
  }

  /** As três contagens são as da Visão geral da Engenharia. */
  async ordens(agora: Date) {
    return this.prisma.comContexto(async (tx) => {
      const [emAberto, atrasadas, emCampoHoje] = await Promise.all([
        tx.ordemDeServico.count({ where: { situacao: { notIn: [...ENCERRADAS] } } }),
        tx.ordemDeServico.count({ where: filtroDeAtencao("atrasadas", agora) }),
        tx.ordemDeServico.count({ where: filtroDeAtencao("em_campo_hoje", agora) }),
      ]);
      return { emAberto, atrasadas, emCampoHoje };
    });
  }

  /**
   * O.S. concluídas no mês, equipes em campo hoje (técnicos distintos) e a semana.
   * Refeita: a concluída cujo cliente já tinha outra O.S. do mesmo tipo concluída nos 30 dias
   * antes de ela ser aberta, ou que continua (`ordem_anterior_id`) uma concluída nesse prazo.
   */
  async operacao(agora: Date, inicioDoMes: string, fimDoMes: string, semana: readonly string[]) {
    const de = inicioDoDiaEmManaus(inicioDoMes);
    const ate = inicioDoDiaEmManaus(somarDias(fimDoMes, 1));
    const deSemana = inicioDoDiaEmManaus(semana[0]!);
    const ateSemana = inicioDoDiaEmManaus(somarDias(semana.at(-1)!, 1));
    return this.prisma.comContexto(async (tx) => {
      const [concluidas, equipes, porConclusao, porAgenda] = await Promise.all([
        tx.$queryRaw<OrdemConcluida[]>`
          SELECT o.created_at AS "abertaEm", o.concluida_em AS "concluidaEm", o.prazo,
                 EXISTS (
                   SELECT 1 FROM ordens_de_servico a
                    WHERE a.id <> o.id AND a.situacao::text = 'concluida'
                      AND a.concluida_em <= o.created_at AND a.concluida_em >= o.created_at - interval '30 days'
                      AND ((a.client_id = o.client_id AND a.tipo = o.tipo) OR a.id = o.ordem_anterior_id)
                 ) AS refeita
            FROM ordens_de_servico o
           WHERE o.situacao::text = 'concluida' AND o.concluida_em >= ${de} AND o.concluida_em < ${ate}`,
        tx.ordemDeServico.findMany({ where: { AND: [filtroDeAtencao("em_campo_hoje", agora), { tecnicoId: { not: null } }] }, select: { tecnicoId: true }, distinct: ["tecnicoId"] }),
        tx.$queryRaw<{ dia: string; total: number }[]>`
          SELECT to_char(concluida_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD') AS dia, count(*)::int AS total
            FROM ordens_de_servico
           WHERE situacao::text = 'concluida' AND concluida_em >= ${deSemana} AND concluida_em < ${ateSemana}
           GROUP BY 1`,
        tx.$queryRaw<{ dia: string; total: number }[]>`
          SELECT to_char(agendada_para AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD') AS dia, count(*)::int AS total
            FROM ordens_de_servico
           WHERE situacao::text <> 'cancelada' AND agendada_para >= ${deSemana} AND agendada_para < ${ateSemana}
           GROUP BY 1`,
      ]);
      const feitas = new Map(porConclusao.map((l) => [l.dia, l.total]));
      const planejadas = new Map(porAgenda.map((l) => [l.dia, l.total]));
      return {
        concluidas,
        equipesEmCampo: equipes.length,
        semana: semana.map((dia) => ({ dia, concluidas: feitas.get(dia) ?? 0, planejadas: planejadas.get(dia) ?? 0 })),
      };
    });
  }

  /** Pedidos em andamento (nem concluídos nem cancelados), o valor como no quadro e a etapa com prazo estourado. */
  async compras(agora: Date): Promise<{ pedidos: number; valor: Prisma.Decimal; vencidos: number; emAprovacao: number }> {
    return this.prisma.comContexto(async (tx) => {
      const [linha] = await tx.$queryRaw<{ pedidos: number; valor: Prisma.Decimal; vencidos: number; em_aprovacao: number }[]>`
        SELECT count(*)::int AS pedidos,
               coalesce(sum(coalesce(p.valor_faturado, p.valor_cotado, p.valor_orcado)), 0) AS valor,
               count(*) FILTER (WHERE EXISTS (
                 SELECT 1 FROM pedidos_de_compra_etapas e
                  WHERE e.pedido_id = p.id AND e.saiu_em IS NULL AND e.prazo_em < ${agora}
               ))::int AS vencidos,
               count(*) FILTER (WHERE p.etapa::text = 'aprovacao_compra')::int AS em_aprovacao
          FROM pedidos_de_compra p
         WHERE p.cancelado_em IS NULL AND p.etapa::text <> 'concluido'`;
      return { pedidos: linha!.pedidos, valor: new Prisma.Decimal(linha!.valor), vencidos: linha!.vencidos, emAprovacao: linha!.em_aprovacao };
    });
  }
}
