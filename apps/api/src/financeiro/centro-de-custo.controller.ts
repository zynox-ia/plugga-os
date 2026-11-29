import { Controller, Get, Inject, Param, ParseUUIDPipe, Query, UseGuards } from "@nestjs/common";
import {
  listarProjetosDoCentroQuerySchema,
  type ListarProjetosDoCentroQuery,
  type ListarProjetosDoCentroResposta,
  type ProjetoDoCentroResposta,
} from "@plugga/shared";

import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { Departamento, Tela } from "../core/auth/acesso.decorator";
import { AcessoGuard } from "../core/auth/acesso.guard";
import { SessionAuthGuard } from "../core/auth/session-auth.guard";
import { CentroDeCustoService } from "./centro-de-custo.service";
import { FinanceiroHabilitadoGuard } from "./financeiro-habilitado.guard";

/**
 * Centro de custo por projeto (PLU-362), da tela `financeiro.centro-de-custo`. Só leitura. Quem tem a tela vê as
 * entradas e as saídas dos projetos, mesmo sem Contas a pagar/receber (decisão B1): o banco libera só os lançamentos
 * com projeto, por políticas próprias da tela. Atrás do portão do Financeiro.
 */
@Controller("financeiro/centro-de-custo")
@UseGuards(FinanceiroHabilitadoGuard, SessionAuthGuard, AcessoGuard)
@Departamento("financeiro")
@Tela("financeiro.centro-de-custo")
export class CentroDeCustoController {
  constructor(@Inject(CentroDeCustoService) private readonly servico: CentroDeCustoService) {}

  @Get()
  listar(@Query(new ZodValidationPipe(listarProjetosDoCentroQuerySchema)) query: ListarProjetosDoCentroQuery): Promise<ListarProjetosDoCentroResposta> {
    return this.servico.listar(query);
  }

  @Get(":projetoId")
  obter(@Param("projetoId", ParseUUIDPipe) projetoId: string): Promise<ProjetoDoCentroResposta> {
    return this.servico.obter(projetoId);
  }
}
