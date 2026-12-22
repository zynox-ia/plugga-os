import { Inject, Injectable } from "@nestjs/common";
import {
  LIMITE_DOS_LANCAMENTOS_DO_RELATORIO,
  lancamentosDaLinhaSchema,
  opcoesDosRelatoriosSchema,
  resultadoDoRelatorioSchema,
  resumoDoRelatorioSchema,
  serieDoRelatorioSchema,
  type DefinicaoDoRelatorio,
  type LancamentosDaLinha,
  type LancamentosDaLinhaQuery,
  type OpcoesDosRelatorios,
  type OpcoesDosRelatoriosQuery,
  type PeriodoDoRelatorio,
  type ResultadoDoRelatorio,
  type ResumoDoRelatorio,
  type SerieDoRelatorio,
} from "@plugga/shared";

import { NaoProcessavel } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";
import { termoDaBusca } from "./centro-de-custo.rules";
import { ERRO_DO_BANCO_NO_RESUMO, PrismaRelatoriosRepository } from "./prisma-relatorios.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import type { ErroDoResumo } from "./relatorios-salvos.rules";
import {
  montarLancamentosDaLinha,
  montarLancamentosDoGrupo,
  montarOpcoes,
  montarResultado,
  montarSerie,
  parametrosDaSerie,
  parametrosDoRelatorio,
  resumoDoResultado,
  type ParametrosDoMotor,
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

  /**
   * O dia de referência da situação e do atraso de uma leitura. A ficha aberta leva o `hoje` que o resultado devolveu,
   * para a situação e o atraso (e a conta que vence nesse dia) não mudarem na virada da meia-noite de Manaus. Só vale
   * com o período em datas fixas (a ficha manda as do resultado): um atalho (mês, trimestre...) se resolve sempre contra
   * o hoje real, e o `hoje` informado é ignorado, para o período não andar sem a data ter mudado. Só vale o hoje ou o
   * dia anterior: uma data qualquer deixaria quem consulta escolher o "hoje" do relatório.
   */
  hojeDaLeitura(periodo: PeriodoDoRelatorio, informado?: string): string {
    const hoje = this.hoje();
    if (informado === undefined || informado === hoje || "atalho" in periodo) return hoje;
    const ontem = diaEmManaus(new Date(inicioDoDiaEmManaus(hoje).getTime() - 3_600_000));
    if (informado === ontem) return informado;
    throw new NaoProcessavel("O relatório foi aberto há mais de um dia. Feche e abra de novo para ler os valores de hoje.");
  }

  /** Os parâmetros de uma leitura: o atalho do período contra o hoje real, a situação e o atraso contra o dia de referência. */
  parametrosDaLeitura(definicao: DefinicaoDoRelatorio, informado?: string): ParametrosDoMotor {
    return parametrosDoRelatorio(definicao, this.hoje(), this.hojeDaLeitura(definicao.periodo, informado));
  }

  async resultado(definicao: DefinicaoDoRelatorio, hoje?: string): Promise<ResultadoDoRelatorio> {
    const parametros = this.parametrosDaLeitura(definicao, hoje);
    const { linhas, cadastro } = await this.repositorio.resultado(parametros);
    return resultadoDoRelatorioSchema.parse(montarResultado(parametros, linhas, cadastro));
  }

  async lancamentosDaLinha(query: LancamentosDaLinhaQuery, hoje?: string): Promise<LancamentosDaLinha> {
    const parametros = this.parametrosDaLeitura(query.definicao, hoje);
    // O lado pedido precisa ser um lado que o relatório lê; senão a linha não existe (lista vazia, sem consultar).
    if (!parametros.lados.includes(query.lado)) return lancamentosDaLinhaSchema.parse({ itens: [], total: 0, soma: "0.00" });
    const doLado = { ...parametros, lados: [query.lado] };
    if (query.chaveDaLinha !== undefined) {
      const linhas = await this.repositorio.lancamentos(doLado, query.chaveDoGrupo, query.chaveDaLinha);
      return lancamentosDaLinhaSchema.parse(montarLancamentosDaLinha(linhas));
    }
    // Sem a linha: o grupo inteiro. As linhas dele vêm do resultado do lado (as mesmas chaves que o resultado devolve).
    const resultado = montarResultado(doLado, await this.repositorio.somas(doLado), []);
    const grupo = (query.lado === "entrada" ? resultado.entradas : resultado.saidas)?.grupos.find((g) => g.chave === query.chaveDoGrupo);
    if (!grupo) return lancamentosDaLinhaSchema.parse({ itens: [], total: 0, soma: "0.00" });
    const listas = await this.repositorio.lancamentosDasLinhas(doLado, query.chaveDoGrupo, grupo.linhas.map((l) => l.chave));
    return lancamentosDaLinhaSchema.parse(montarLancamentosDoGrupo(listas, query.limite ?? LIMITE_DOS_LANCAMENTOS_DO_RELATORIO));
  }

  /**
   * A série por semana (ou por mês) do relatório, para o gráfico da aba Entradas: a mesma definição, base, filtros e lados do
   * resultado, agrupada por janela. Uma consulta agregada só.
   */
  async serie(definicao: DefinicaoDoRelatorio, hoje?: string): Promise<SerieDoRelatorio> {
    const { parametros, janela } = parametrosDaSerie(this.parametrosDaLeitura(definicao, hoje));
    const linhas = parametros.vazio || parametros.lados.length === 0 ? [] : await this.repositorio.somas(parametros);
    return serieDoRelatorioSchema.parse(montarSerie(parametros, janela, linhas));
  }

  async opcoes(query: OpcoesDosRelatoriosQuery): Promise<OpcoesDosRelatorios> {
    // Com ids, só os itens deles (nome e empresa), sem o plano: o modal de edição conhece o que ficou fora do lote de 500.
    if (query.ids?.length) return opcoesDosRelatoriosSchema.parse(montarOpcoes({ plano: [], ...(await this.repositorio.opcoesDosIds(query.ids)) }));
    const lidas = await this.repositorio.opcoes(query.empresa ?? [], termoDaBusca(query.busca));
    return opcoesDosRelatoriosSchema.parse(montarOpcoes(lidas));
  }

  /**
   * O resumo de cada relatório (o card e a linha da lista), na ordem das definições, calculado na sessão de quem lê e
   * numa transação só. Um relatório que não pode ser resumido (teto de janelas, falha do banco) devolve `{ erro }` no
   * lugar do seu resumo, e os outros seguem. É o `ResumidorDeRelatorios` que a lista dos relatórios salvos (R4) espera.
   */
  async resumir(definicoes: readonly DefinicaoDoRelatorio[], hoje: string): Promise<readonly (ResumoDoRelatorio | ErroDoResumo)[]> {
    // Um relatório que não resolve (teto de janelas) vira o erro dele sem ir ao banco; os outros seguem.
    const resolvidos = definicoes.map((definicao): { parametros: ParametrosDoMotor } | ErroDoResumo => {
      try {
        return { parametros: parametrosDoRelatorio(definicao, hoje) };
      } catch (erro) {
        return { erro: erro instanceof NaoProcessavel ? erro.message : ERRO_DO_BANCO_NO_RESUMO };
      }
    });
    const paraOBanco = resolvidos.flatMap((r) => ("parametros" in r ? [r.parametros] : []));
    const somas = await this.repositorio.somasDeVarios(paraOBanco);
    let proxima = 0;
    return resolvidos.map((r): ResumoDoRelatorio | ErroDoResumo => {
      if ("erro" in r) return r;
      const soma = somas[proxima++]!;
      if ("erro" in soma) return soma;
      try {
        return resumoDoRelatorioParse(montarResultado(r.parametros, soma, []));
      } catch {
        return { erro: ERRO_DO_BANCO_NO_RESUMO };
      }
    });
  }
}

const resumoDoRelatorioParse = (resultado: ResultadoDoRelatorio): ResumoDoRelatorio => resumoDoRelatorioSchema.parse(resumoDoResultado(resultado));
