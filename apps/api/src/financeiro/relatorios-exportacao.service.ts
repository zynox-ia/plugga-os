import { Inject, Injectable, Optional } from "@nestjs/common";
import { LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO, type DefinicaoDoRelatorio, type FormatoDaPagina, type FormatoDeExportacao } from "@plugga/shared";

import { NaoProcessavel } from "../common/errors/dominio";
import { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { RelatoriosCompletoService } from "./relatorios-completo.service";
import { RelatorioPdf } from "./relatorios-exportacao.pdf";
import { xlsxDosLancamentos } from "./relatorios-exportacao.xlsx";
import {
  csvDosLancamentos,
  montarLancamentosExportados,
  nomeDoArquivoDoRelatorio,
  nomeDoModelo,
  TIPO_DO_ARQUIVO,
} from "./relatorios-exportacao.rules";
import { parametrosDoRelatorio } from "./relatorios.rules";
import { RelatoriosSalvosService } from "./relatorios-salvos.service";
import { RelatoriosService } from "./relatorios.service";

/** O teto de lançamentos de um Excel ou CSV; quem não o injeta usa o do contrato (20.000). Só os testes o diminuem. */
export const LIMITE_DA_EXPORTACAO = Symbol("LIMITE_DA_EXPORTACAO");

/** O arquivo pronto, em memória: o nome, o tipo e o conteúdo. */
export type ArquivoExportado = { nome: string; tipo: string; conteudo: Buffer };

/**
 * A exportação dos Relatórios do Financeiro (PLU-360, R5, e Entrega 7): PDF (o relatório completo em páginas, em dois formatos:
 * Apresentação e A4 em pé), Excel e CSV (todos os lançamentos, linha a linha). Usa o mesmo motor e as mesmas funções de leitura do
 * resultado: quem tem a tela vê os dois lados (A6) e o banco confere a tela. O arquivo é gerado em memória, sem gravar
 * em disco.
 */
@Injectable()
export class RelatoriosExportacaoService {
  constructor(
    @Inject(RelatoriosService) private readonly motor: RelatoriosService,
    @Inject(RelatoriosSalvosService) private readonly salvos: RelatoriosSalvosService,
    @Inject(PrismaRelatoriosExportacaoRepository) private readonly repositorio: PrismaRelatoriosExportacaoRepository,
    @Inject(RelatorioPdf) private readonly pdf: RelatorioPdf,
    @Inject(RelatoriosCompletoService) private readonly completo: RelatoriosCompletoService,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
    @Optional() @Inject(LIMITE_DA_EXPORTACAO) private readonly limite: number = LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO,
  ) {}

  /** Exporta um relatório salvo: a definição é a dele (o período do atalho se resolve contra o hoje de Manaus). */
  async exportarSalvo(id: string, formato: FormatoDeExportacao, pagina?: FormatoDaPagina): Promise<ArquivoExportado> {
    const salvo = await this.salvos.obter(id);
    return this.exportar({ modelo: salvo.modelo, filtros: salvo.filtros, periodo: salvo.periodo }, formato, salvo.nome, undefined, { pagina, autor: salvo.autor.nome });
  }

  /** Exporta uma definição ainda não salva; sem nome, vale o do modelo. `pagina` (só no PDF) é o formato da página; `autor` é o de quem criou o relatório salvo. */
  async exportar(definicao: DefinicaoDoRelatorio, formato: FormatoDeExportacao, nome?: string, hojeDaFicha?: string, pdf: { pagina?: FormatoDaPagina | undefined; autor?: string | null } = {}): Promise<ArquivoExportado> {
    const titulo = nome ?? nomeDoModelo(definicao.modelo);
    const hoje = this.motor.hojeDaLeitura(definicao.periodo, hojeDaFicha);
    const parametros = parametrosDoRelatorio(definicao, this.motor.hoje(), hoje);
    const arquivo = (conteudo: Buffer): ArquivoExportado => ({ nome: nomeDoArquivoDoRelatorio(titulo, parametros.periodo, formato), tipo: TIPO_DO_ARQUIVO[formato], conteudo });

    if (formato === "pdf") {
      const relatorio = await this.completo.completo(definicao, { pagina: pdf.pagina, nome: titulo, autor: pdf.autor ?? null, hoje: hojeDaFicha });
      return arquivo(await this.pdf.render(relatorio));
    }
    const { linhas, total } = await this.repositorio.lancamentos(parametros, this.limite + 1);
    if (total > this.limite) {
      throw new NaoProcessavel(`O relatório tem mais de ${this.limite.toLocaleString("pt-BR")} lançamentos. Reduza o período ou use filtros.`);
    }
    const exportados = montarLancamentosExportados(linhas);
    if (formato === "xlsx") return arquivo(await xlsxDosLancamentos(exportados, parametros.base, this.agora()));
    return arquivo(Buffer.from(csvDosLancamentos(exportados, parametros.base), "utf8"));
  }
}
