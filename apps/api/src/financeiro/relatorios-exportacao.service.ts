import { Inject, Injectable, Optional } from "@nestjs/common";
import { LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO, type DefinicaoDoRelatorio, type FormatoDeExportacao } from "@plugga/shared";

import { NaoProcessavel } from "../common/errors/dominio";
import { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { RelatorioPdf } from "./relatorios-exportacao.pdf";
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
 * A exportação dos Relatórios do Financeiro (PLU-360, R5): PDF (o resumo: totais e a árvore de grupos e categorias por
 * lado), Excel e CSV (todos os lançamentos, linha a linha). Usa o mesmo motor e as mesmas funções de leitura do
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
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
    @Optional() @Inject(LIMITE_DA_EXPORTACAO) private readonly limite: number = LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO,
  ) {}

  /** Exporta um relatório salvo: a definição é a dele (o período do atalho se resolve contra o hoje de Manaus). */
  async exportarSalvo(id: string, formato: FormatoDeExportacao): Promise<ArquivoExportado> {
    const salvo = await this.salvos.obter(id);
    return this.exportar({ modelo: salvo.modelo, filtros: salvo.filtros, periodo: salvo.periodo }, formato, salvo.nome);
  }

  /** Exporta uma definição ainda não salva; sem nome, vale o do modelo. */
  async exportar(definicao: DefinicaoDoRelatorio, formato: FormatoDeExportacao, nome?: string, hojeDaFicha?: string): Promise<ArquivoExportado> {
    const titulo = nome ?? nomeDoModelo(definicao.modelo);
    const hoje = this.motor.hojeDaLeitura(definicao.periodo, hojeDaFicha);
    const parametros = parametrosDoRelatorio(definicao, this.motor.hoje(), hoje);
    const arquivo = (conteudo: Buffer): ArquivoExportado => ({ nome: nomeDoArquivoDoRelatorio(titulo, parametros.periodo, formato), tipo: TIPO_DO_ARQUIVO[formato], conteudo });

    if (formato === "pdf") {
      const resultado = await this.motor.resultado(definicao, hoje);
      return arquivo(await this.pdf.render({ nome: titulo, empresas: parametros.empresas, resultado, geradoEm: this.agora() }));
    }
    if (formato === "xlsx") throw new NaoProcessavel("O Excel está indisponível por enquanto. Exporte em CSV, que abre no Excel, ou em PDF.");

    const { linhas, total } = await this.repositorio.lancamentos(parametros, this.limite + 1);
    if (total > this.limite) {
      throw new NaoProcessavel(`O relatório tem mais de ${this.limite.toLocaleString("pt-BR")} lançamentos. Reduza o período ou use filtros.`);
    }
    return arquivo(Buffer.from(csvDosLancamentos(montarLancamentosExportados(linhas), parametros.base), "utf8"));
  }
}
