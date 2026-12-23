import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  FORMATO_DA_PAGINA_PADRAO,
  LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO,
  relatorioCompletoSchema,
  type DefinicaoDoRelatorio,
  type FormatoDaPagina,
  type RelatorioCompleto,
  type TipoDeLancamento,
} from "@plugga/shared";

import { PrismaRelatoriosExportacaoRepository } from "./prisma-relatorios-exportacao.repository";
import { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { montarRelatorioCompleto, SEM_VENCIDO, vencidoDasLinhas } from "./relatorios-completo.rules";
import { nomeDoModelo } from "./relatorios-exportacao.rules";
import { RelatoriosSalvosService } from "./relatorios-salvos.service";
import { parametrosDoRelatorio, type ParametrosDoMotor } from "./relatorios.rules";
import { RelatoriosService } from "./relatorios.service";

/** O teto de lançamentos que o relatório completo lê; quem não o injeta usa o da exportação (20.000). Só os testes o diminuem. */
export const LIMITE_DO_COMPLETO = Symbol("LIMITE_DO_COMPLETO");

/**
 * O relatório completo para folhear e para o PDF (Entrega 7): reúne o resultado, a série por semana, o que está vencido e os
 * lançamentos do relatório e os entrega montados em páginas (`relatorios-completo.rules`). Só leitura, no mesmo motor e nas
 * mesmas funções de leitura do resultado e da exportação; as consultas correm uma depois da outra (cada uma na sua transação).
 */
@Injectable()
export class RelatoriosCompletoService {
  constructor(
    @Inject(RelatoriosService) private readonly motor: RelatoriosService,
    @Inject(RelatoriosSalvosService) private readonly salvos: RelatoriosSalvosService,
    @Inject(PrismaRelatoriosRepository) private readonly leitura: PrismaRelatoriosRepository,
    @Inject(PrismaRelatoriosExportacaoRepository) private readonly lancamentos: PrismaRelatoriosExportacaoRepository,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
    @Optional() @Inject(LIMITE_DO_COMPLETO) private readonly limite: number = LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO,
  ) {}

  /** O relatório completo de um relatório salvo: a definição, o nome e o autor são os dele. */
  async doSalvo(id: string, pagina?: FormatoDaPagina): Promise<RelatorioCompleto> {
    const salvo = await this.salvos.obter(id);
    return this.completo({ modelo: salvo.modelo, filtros: salvo.filtros, periodo: salvo.periodo }, { pagina, nome: salvo.nome, autor: salvo.autor.nome });
  }

  /** O relatório completo de uma definição ainda não salva; sem nome, vale o do modelo, e sem autor, a capa não diz quem. */
  async completo(
    definicao: DefinicaoDoRelatorio,
    opcoes: { pagina?: FormatoDaPagina | undefined; nome?: string | undefined; autor?: string | null; hoje?: string | undefined } = {},
  ): Promise<RelatorioCompleto> {
    const hoje = this.motor.hojeDaLeitura(definicao.periodo, opcoes.hoje);
    const parametros = parametrosDoRelatorio(definicao, this.motor.hoje(), hoje);
    const resultado = await this.motor.resultado(definicao, opcoes.hoje);
    const serie = resultado.entradas ? await this.motor.serie(definicao, opcoes.hoje) : null;
    const vencido = await this.vencidoPorLado(parametros, resultado.entradas !== null || resultado.saidas !== null);
    const lidos = await this.lancamentos.lancamentos(parametros, this.limite + 1);
    return relatorioCompletoSchema.parse(montarRelatorioCompleto({
      pagina: opcoes.pagina ?? FORMATO_DA_PAGINA_PADRAO,
      nome: opcoes.nome ?? nomeDoModelo(definicao.modelo),
      autor: opcoes.autor ?? null,
      geradoEm: this.agora(),
      empresas: parametros.empresas,
      resultado,
      serie,
      vencido,
      // O desconto e o imposto retido têm a linha deles na página das Entradas; não são lançamentos da lista.
      lancamentos: { linhas: lidos.total > this.limite ? null : lidos.linhas.filter((l) => (l.parte ?? l.tipo) === l.tipo), total: lidos.total - (lidos.abatimentos ?? 0) },
      limiteDeLancamentos: this.limite,
    }));
  }

  /**
   * O que está vencido em cada lado: nada na base Realizado (tudo foi pago ou recebido) nem com a situação "aberta" ou
   * "realizada"; tudo o que está em aberto com a situação "vencida"; senão, a soma do banco com a situação "vencida" (uma consulta).
   */
  private async vencidoPorLado(parametros: ParametrosDoMotor, temLado: boolean): Promise<Record<TipoDeLancamento, string>> {
    if (!temLado || parametros.vazio || parametros.base === "realizado" || parametros.situacao === "aberta" || parametros.situacao === "realizada") return { ...SEM_VENCIDO };
    const linhas = await this.leitura.somas({ ...parametros, situacao: "vencida", agrupamento: "categorias", janela: null });
    return vencidoDasLinhas(linhas);
  }
}
