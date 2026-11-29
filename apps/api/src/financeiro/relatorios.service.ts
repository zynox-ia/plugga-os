import { Inject, Injectable } from "@nestjs/common";
import {
  lancamentosDaLinhaSchema,
  opcoesDosRelatoriosSchema,
  resultadoDoRelatorioSchema,
  resumoDoRelatorioSchema,
  type DefinicaoDoRelatorio,
  type LancamentosDaLinha,
  type LancamentosDaLinhaQuery,
  type OpcoesDosRelatorios,
  type OpcoesDosRelatoriosQuery,
  type ResultadoDoRelatorio,
  type ResumoDoRelatorio,
} from "@plugga/shared";

import { diaEmManaus } from "../compras/dias-uteis";
import { termoDaBusca } from "./centro-de-custo.rules";
import { PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import {
  montarLancamentosDaLinha,
  montarOpcoes,
  montarResultado,
  parametrosDoRelatorio,
  resumoDoResultado,
} from "./relatorios.rules";

/**
 * O motor dos Relatórios do Financeiro (PLU-360, R3a): o resultado de um relatório, os lançamentos de uma linha e as
 * opções dos filtros. Só leitura. A tela `financeiro.relatorios` mostra tudo (A6): o banco lê pelas funções
 * `relatorio_*` (que conferem a tela), e aqui se resolve a definição (período contra o hoje de Manaus), se aplicam as
 * regras do motor e se valida a resposta contra o contrato.
 */
@Injectable()
export class RelatoriosService {
  constructor(
    @Inject(PrismaRelatoriosRepository) private readonly repositorio: PrismaRelatoriosRepository,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
  ) {}

  /** O dia de hoje em Manaus, do relógio do Financeiro. */
  hoje(): string {
    return diaEmManaus(this.agora());
  }

  async resultado(definicao: DefinicaoDoRelatorio): Promise<ResultadoDoRelatorio> {
    const parametros = parametrosDoRelatorio(definicao, this.hoje());
    const { linhas, cadastro } = await this.repositorio.resultado(parametros);
    return resultadoDoRelatorioSchema.parse(montarResultado(parametros, linhas, cadastro));
  }

  async lancamentosDaLinha(query: LancamentosDaLinhaQuery): Promise<LancamentosDaLinha> {
    const parametros = parametrosDoRelatorio(query.definicao, this.hoje());
    // O lado pedido precisa ser um lado que o relatório lê; senão a linha não existe (lista vazia, sem consultar).
    if (!parametros.lados.includes(query.lado)) return lancamentosDaLinhaSchema.parse({ itens: [], total: 0, soma: "0.00" });
    const linhas = await this.repositorio.lancamentos({ ...parametros, lados: [query.lado] }, query.chaveDoGrupo, query.chaveDaLinha);
    return lancamentosDaLinhaSchema.parse(montarLancamentosDaLinha(linhas));
  }

  async opcoes(query: OpcoesDosRelatoriosQuery): Promise<OpcoesDosRelatorios> {
    const lidas = await this.repositorio.opcoes(query.empresa ?? [], termoDaBusca(query.busca));
    return opcoesDosRelatoriosSchema.parse(montarOpcoes(lidas));
  }

  /**
   * O resumo de cada relatório (o card e a linha da lista), na ordem das definições, calculado na sessão de quem lê e
   * numa transação só. É o `ResumidorDeRelatorios` que a lista dos relatórios salvos (R4) espera.
   */
  async resumir(definicoes: readonly DefinicaoDoRelatorio[], hoje: string): Promise<readonly ResumoDoRelatorio[]> {
    const todos = definicoes.map((definicao) => parametrosDoRelatorio(definicao, hoje));
    const somas = await this.repositorio.somasDeVarios(todos);
    return todos.map((parametros, i) => resumoDoRelatorioParse(montarResultado(parametros, somas[i] ?? [], [])));
  }
}

const resumoDoRelatorioParse = (resultado: ResultadoDoRelatorio): ResumoDoRelatorio => resumoDoRelatorioSchema.parse(resumoDoResultado(resultado));
