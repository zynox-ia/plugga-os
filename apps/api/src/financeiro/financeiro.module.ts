import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module";
import { CoreModule } from "../core/core.module";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { PrismaModule } from "../prisma/prisma.module";
import { CadastrosDoFinanceiroController } from "./cadastros-do-financeiro.controller";
import { ConciliacaoController } from "./conciliacao.controller";
import { TransferenciasController } from "./transferencias.controller";
import { ConciliacaoService } from "./conciliacao.service";
import { PrismaConciliacaoRepository } from "./prisma-conciliacao.repository";
import { PrismaCadastrosDoFinanceiroRepository } from "./prisma-cadastros-do-financeiro.repository";
import { PrismaContaDaCompraRepository } from "./prisma-conta-da-compra.repository";
import { FinanceiroHabilitadoGuard } from "./financeiro-habilitado.guard";
import { FinanceiroController } from "./financeiro.controller";
import { FinanceiroService, RELOGIO_DO_FINANCEIRO } from "./financeiro.service";
import { PrismaFinanceiroRepository } from "./prisma-financeiro.repository";
import { PrismaRelatoriosDoFinanceiroRepository } from "./prisma-relatorios-do-financeiro.repository";
import { RelatoriosDoFinanceiroController, RelatoriosDoFinanceiroService } from "./relatorios-do-financeiro.controller";
import { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RelatoriosController } from "./relatorios.controller";
import { RelatoriosService } from "./relatorios.service";
import { CentroDeCustoController } from "./centro-de-custo.controller";
import { CentroDeCustoService } from "./centro-de-custo.service";
import { PrismaCentroDeCustoRepository } from "./prisma-centro-de-custo.repository";
import { PrismaRelatoriosSalvosRepository } from "./prisma-relatorios-salvos.repository";
import { RESUMIDOR_DE_RELATORIOS } from "./relatorios-salvos.rules";
import { RelatoriosSalvosController } from "./relatorios-salvos.controller";
import { RelatoriosSalvosService } from "./relatorios-salvos.service";
import { RelatoriosExportacaoController } from "./relatorios-exportacao.controller";
import { RelatorioPdf } from "./relatorios-exportacao.pdf";
import { RelatoriosExportacaoService } from "./relatorios-exportacao.service";
import { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import { ReflexosDoLancamento } from "./reflexo-do-lancamento";
import { NotasFiscaisController } from "./notas-fiscais.controller";
import { NotasFiscaisService } from "./notas-fiscais.service";
import { PrismaNotasFiscaisRepository } from "./prisma-notas-fiscais.repository";

/**
 * Financeiro (PLU-336): lançamentos, cadastros, as ações de etapa, a conciliação e as notas fiscais (PLU-361). O Plugga
 * OS é o financeiro, sozinho: a integração com o OMIE foi extinta (decisão do André de
 * 24/11/2026). `ReflexosDoLancamento` fica como a porta genérica dos fatos do lançamento,
 * para quem precisar ouvir (os provedores de boleto e NF, no futuro).
 */
@Module({
  imports: [AuditModule, CoreModule, PrismaModule],
  controllers: [FinanceiroController, CadastrosDoFinanceiroController, ConciliacaoController, TransferenciasController, RelatoriosDoFinanceiroController, RelatoriosController, RelatoriosSalvosController, RelatoriosExportacaoController, CentroDeCustoController, NotasFiscaisController],
  providers: [
    FinanceiroHabilitadoGuard,
    PrismaCadastrosDoFinanceiroRepository,
    PrismaContaDaCompraRepository,
    ConciliacaoService,
    PrismaConciliacaoRepository,
    ArmazenamentoDeDocumentos,
    FinanceiroService,
    PrismaFinanceiroRepository,
    PrismaRelatoriosDoFinanceiroRepository,
    RelatoriosDoFinanceiroService,
    PrismaRelatoriosRepository,
    RelatoriosService,
    PrismaRelatoriosSalvosRepository,
    RelatoriosSalvosService,
    PrismaRelatoriosExportacaoRepository,
    RelatorioPdf,
    RelatoriosExportacaoService,
    // O resumo de cada relatório da lista é do motor (R3a), calculado na sessão de quem lê.
    { provide: RESUMIDOR_DE_RELATORIOS, useExisting: RelatoriosService },
    CentroDeCustoService,
    PrismaCentroDeCustoRepository,
    ReflexosDoLancamento,
    NotasFiscaisService,
    PrismaNotasFiscaisRepository,
    { provide: RELOGIO_DO_FINANCEIRO, useValue: () => new Date() },
  ],
  exports: [PrismaFinanceiroRepository, PrismaContaDaCompraRepository, ReflexosDoLancamento, FinanceiroService, RELOGIO_DO_FINANCEIRO],
})
export class FinanceiroModule {}
