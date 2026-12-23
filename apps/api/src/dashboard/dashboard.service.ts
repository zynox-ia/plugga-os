import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  alcancaDepartamento,
  alcancaTela,
  dashboardSchema,
  departamentosComTarefas,
  type BlocoDoDashboard,
  type Dashboard,
} from "@plugga/shared";

import { papelEmCompras, podeVerCompras } from "../compras/compras.rules";
import { diaEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { fimDoMesEmManaus, inicioDoMesEmManaus } from "../financeiro/financeiro.rules";
import { FinanceiroService } from "../financeiro/financeiro.service";
import type { Relogio } from "../financeiro/relogio-do-financeiro";
import { TarefasService } from "../tarefas/tarefas.service";
import { entregueNoPrazo, percentual, semanaDeTrabalho, slaMedioEmDias, ultimosMeses } from "./dashboard.rules";
import { PrismaDashboardRepository } from "./prisma-dashboard.repository";

const telasQueAbremCompras = ["suprimentos.compras", "financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal"] as const;

export const RELOGIO_DO_DASHBOARD = Symbol("RELOGIO_DO_DASHBOARD");

/**
 * Monta o Dashboard. Cada bloco só é consultado se a pessoa alcança a área, e falha sozinho.
 * Onde a tela de origem já tem a regra, é o mesmo código dela que responde.
 */
@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @Inject(PrismaDashboardRepository) private readonly repositorio: PrismaDashboardRepository,
    @Inject(FinanceiroService) private readonly financeiro: FinanceiroService,
    @Inject(TarefasService) private readonly tarefas: TarefasService,
    @Inject(RELOGIO_DO_DASHBOARD) private readonly agora: Relogio,
  ) {}

  async obter(principal: AuthPrincipal): Promise<Dashboard> {
    const agora = this.agora();
    const hoje = diaEmManaus(agora);
    const inicioDoMes = inicioDoMesEmManaus(agora);
    const fimDoMes = fimDoMesEmManaus(agora);
    const ve = (tela: Parameters<typeof alcancaTela>[1]) => alcancaTela(principal.acesso, tela);
    const pagar = ve("financeiro.pagar");
    const receber = ve("financeiro.receber");
    const os = ve("engenharia-obras.os");
    // A mesma porta da tela de Compras: quem opera Compras, ou o Financeiro, que aprova e paga os pedidos.
    const comprasVisiveis = podeVerCompras(papelEmCompras(principal.acesso)) && telasQueAbremCompras.some(ve);
    const departamentos = departamentosComTarefas.filter((d) => principal.acesso && alcancaDepartamento(principal.acesso, d, "leitura"));

    // Contas e decisões saem do mesmo resumo de Lançamentos; compras e decisões, da mesma consulta.
    const resumo = pagar || receber ? this.financeiro.resumo({}, principal) : null;
    const pedidos = comprasVisiveis ? this.repositorio.compras(agora) : null;
    resumo?.catch(() => undefined);
    pedidos?.catch(() => undefined);

    const [faturamento, comercial, operacao, contas, tarefas, ordens, compras, decisoes] = await Promise.all([
      this.bloco("faturamento", receber, async () => {
        const meses = ultimosMeses(hoje);
        const { porMes, previsto } = await this.repositorio.faturamento(`${meses[0]}-01`, hoje, fimDoMes);
        const serie = meses.map((mes) => ({ mes, valor: (porMes.get(mes)?.toFixed(2)) ?? "0.00" }));
        const realizado = porMes.get(meses.at(-1)!);
        return {
          realizado: serie.at(-1)!.valor,
          projecao: (realizado ? realizado.add(previsto) : previsto).toFixed(2),
          // Meta de faturamento e classes de categoria esperam tela e coluna (decisão do André): sem número até lá.
          meta: null,
          serie,
          ebitda: null,
          margemLiquida: null,
        };
      }),
      this.bloco("comercial", ve("crm.pipelines"), async () => {
        const c = await this.repositorio.comercial(hoje, inicioDoMes, fimDoMes);
        return {
          vendasNoMes: c.vendasNoMes.toFixed(2),
          percentualDaMetaDoTrimestre: percentual(c.realizadoNoTrimestre.toNumber(), c.metaDoTrimestre.toNumber()),
          pipelineAberto: c.pipelineAberto.toFixed(2),
          conversaoNoMes: percentual(c.fechadosNoMes, c.fechadosNoMes + c.perdidosNoMes),
          ticketMedio: c.ganhosComValor > 0 ? c.vendasNoMes.div(c.ganhosComValor).toFixed(2) : null,
          leadsNoMes: c.leadsNoMes,
          fechadosNoMes: c.fechadosNoMes,
        };
      }),
      this.bloco("operacao", os, async () => {
        const o = await this.repositorio.operacao(agora, inicioDoMes, fimDoMes, semanaDeTrabalho(hoje));
        return {
          concluidasNoMes: o.concluidas.length,
          percentualNoPrazo: percentual(o.concluidas.filter(entregueNoPrazo).length, o.concluidas.length),
          equipesEmCampo: o.equipesEmCampo,
          slaMedioEmDias: slaMedioEmDias(o.concluidas),
          percentualDeRetrabalho: percentual(o.concluidas.filter((c) => c.refeita).length, o.concluidas.length),
          semana: o.semana,
        };
      }),
      this.bloco("contas", resumo !== null, async () => {
        const { resumo: r } = await resumo!;
        return {
          ate: r.ate,
          saldoProjetado: r.saldoProjetado?.valor ?? null,
          aReceber: r.aReceber ? { valor: r.aReceber.valor, quantidade: r.aReceber.quantidade } : null,
          aPagar: r.aPagar ? { valor: r.aPagar.valor, quantidade: r.aPagar.quantidade, paraAprovar: r.aPagar.paraAprovar } : null,
          vencidos: { valor: r.vencidos.valor, quantidade: (r.vencidos.quantidadeAReceber ?? 0) + (r.vencidos.quantidadeAPagar ?? 0) },
        };
      }),
      this.bloco("tarefas", departamentos.length > 0, async () => {
        const porArea = await Promise.all(departamentos.map(async (departamento) => ({ departamento, ...(await this.tarefas.contarDoDia(departamento, principal)) })));
        return {
          departamentos: porArea.map(({ departamento, atrasadas }) => ({ departamento, atrasadas })),
          concluidasHoje: porArea.reduce((t, d) => t + d.concluidasHoje, 0),
          totalDeHoje: porArea.reduce((t, d) => t + d.totalDeHoje, 0),
        };
      }),
      this.bloco("ordens", os, () => this.repositorio.ordens(agora)),
      this.bloco("compras", comprasVisiveis, async () => {
        const p = await pedidos!;
        return { pedidos: p.pedidos, valor: p.valor.toFixed(2), vencidos: p.vencidos };
      }),
      this.bloco("decisoes", pagar || comprasVisiveis, async () => ({
        faturas: pagar ? ((await resumo!).resumo.aPagar?.paraAprovar ?? 0) : null,
        compras: comprasVisiveis ? (await pedidos!).emAprovacao : null,
      })),
    ]);

    return dashboardSchema.parse({ hoje, faturamento, comercial, operacao, contas, tarefas, ordens, compras, decisoes });
  }

  private async bloco<T>(nome: string, permitido: boolean, ler: () => Promise<T>): Promise<BlocoDoDashboard<T>> {
    if (!permitido) return { estado: "sem_acesso" };
    try {
      return { estado: "ok", dados: await ler() };
    } catch (erro) {
      // Só o nome do bloco e a classe do erro: mensagem de banco pode levar dado de cliente.
      this.logger.error(`bloco ${nome} do Dashboard falhou (${erro instanceof Error ? erro.name : "desconhecido"})`);
      return { estado: "erro" };
    }
  }
}
