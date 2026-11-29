import { Controller, Get, Inject, Query, UseGuards } from "@nestjs/common";
import {
  lancamentosDaLinhaQuerySchema,
  opcoesDosRelatoriosQuerySchema,
  resultadoDoRelatorioQuerySchema,
  type LancamentosDaLinha,
  type LancamentosDaLinhaQuery,
  type OpcoesDosRelatorios,
  type OpcoesDosRelatoriosQuery,
  type ResultadoDoRelatorio,
  type ResultadoDoRelatorioQuery,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { FinanceiroHabilitadoGuard } from "./financeiro-habilitado.guard";
import { RelatoriosService } from "./relatorios.service";

/**
 * O motor dos Relatórios do Financeiro (PLU-360, R3a), da tela `financeiro.relatorios`. Só leitura. Quem tem a tela vê
 * as entradas e as saídas (A6), mesmo sem Contas a pagar/receber: o banco libera por funções de leitura que conferem a
 * tela, e não por política nas tabelas-base. A definição do relatório vai na query. Atrás do portão do Financeiro.
 */
@Controller("financeiro/relatorios")
@UseGuards(FinanceiroHabilitadoGuard, SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.relatorios")
export class RelatoriosController {
  constructor(@Inject(RelatoriosService) private readonly servico: RelatoriosService) {}

  /** O resultado de um relatório: `?modelo=categorias&atalho=mes&base=vencimento&empresa=plugga,waze…`. */
  @Get("resultado")
  resultado(@Query(new ZodValidationPipe(resultadoDoRelatorioQuerySchema)) query: ResultadoDoRelatorioQuery): Promise<ResultadoDoRelatorio> {
    return this.servico.resultado(query);
  }

  /** Os lançamentos de uma linha: a mesma definição, o lado e as chaves do grupo e da linha que o resultado devolveu. */
  @Get("resultado/lancamentos")
  lancamentosDaLinha(@Query(new ZodValidationPipe(lancamentosDaLinhaQuerySchema)) query: LancamentosDaLinhaQuery): Promise<LancamentosDaLinha> {
    return this.servico.lancamentosDaLinha(query);
  }

  /** O plano de categorias e as listas de fornecedores, clientes, projetos e contas dos filtros. */
  @Get("opcoes")
  opcoes(@Query(new ZodValidationPipe(opcoesDosRelatoriosQuerySchema)) query: OpcoesDosRelatoriosQuery): Promise<OpcoesDosRelatorios> {
    return this.servico.opcoes(query);
  }
}
