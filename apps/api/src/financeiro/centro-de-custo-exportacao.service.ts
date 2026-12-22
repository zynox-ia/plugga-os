import { Inject, Injectable } from "@nestjs/common";
import type { ExportarContasDoProjeto, ExportarResumoDosProjetos } from "@plugga/shared";

import { NaoEncontrado } from "../common/errors/dominio";
import { diaEmManaus } from "../compras/dias-uteis";
import { CentroDeCustoPdf } from "./centro-de-custo-exportacao.pdf";
import {
  csvDaTabela,
  nomeDoArquivoDoCentro,
  tabelaDasEntradas,
  tabelaDasSaidas,
  tabelaDoResumoDosProjetos,
  TIPO_DO_ARQUIVO_DO_CENTRO,
  type TabelaExportada,
} from "./centro-de-custo-exportacao.rules";
import { CentroDeCustoService } from "./centro-de-custo.service";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { NOME_DA_EMPRESA } from "./relatorios-exportacao.rules";

/** O arquivo pronto, em memória: o nome, o tipo e o conteúdo. */
export type ArquivoDoCentro = { nome: string; tipo: string; conteudo: Buffer };

/** Os ids sem repetir, na ordem em que vieram. */
const semRepetir = (ids: readonly string[]): string[] => [...new Set(ids)];

/**
 * A exportação do Centro de custo: o resumo dos projetos escolhidos e as entradas ou saídas escolhidas de um projeto, em PDF ou CSV.
 * Lê pelo mesmo serviço da lista e da ficha (as funções de leitura conferem a tela), então só sai o que a pessoa enxerga: id que ela
 * não vê é ignorado, e se nenhum sobra a resposta é 404. O arquivo é gerado em memória.
 */
@Injectable()
export class CentroDeCustoExportacaoService {
  constructor(
    @Inject(CentroDeCustoService) private readonly centro: CentroDeCustoService,
    @Inject(CentroDeCustoPdf) private readonly pdf: CentroDeCustoPdf,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
  ) {}

  async exportarResumo({ ids, formato }: ExportarResumoDosProjetos): Promise<ArquivoDoCentro> {
    const { projetos } = await this.centro.projetosDoFiltro({});
    const porId = new Map(projetos.map((p) => [p.id, p]));
    const escolhidos = semRepetir(ids).flatMap((id) => porId.get(id) ?? []);
    if (escolhidos.length === 0) throw new NaoEncontrado("Nenhum dos projetos escolhidos foi encontrado.");
    return this.arquivo(tabelaDoResumoDosProjetos(escolhidos), ["resumo dos projetos"], formato);
  }

  async exportarContas(projetoId: string, { aba, ids, formato }: ExportarContasDoProjeto): Promise<ArquivoDoCentro> {
    const { projeto } = await this.centro.obter(projetoId);
    const dados = { nome: projeto.nome, empresa: NOME_DA_EMPRESA[projeto.empresa] ?? projeto.empresa, cliente: projeto.cliente?.nome ?? null };
    const linhas = aba === "entradas" ? projeto.entradas : projeto.saidas;
    const porId = new Map<string, (typeof linhas)[number]>(linhas.map((l) => [l.id, l]));
    const escolhidas = semRepetir(ids).flatMap((id) => porId.get(id) ?? []);
    if (escolhidas.length === 0) throw new NaoEncontrado(aba === "entradas" ? "Nenhuma das entradas escolhidas foi encontrada neste projeto." : "Nenhuma das saídas escolhidas foi encontrada neste projeto.");
    const tabela = aba === "entradas" ? tabelaDasEntradas(dados, escolhidas as typeof projeto.entradas) : tabelaDasSaidas(dados, escolhidas as typeof projeto.saidas);
    return this.arquivo(tabela, [projeto.nome, aba], formato);
  }

  private async arquivo(tabela: TabelaExportada, partesDoNome: readonly string[], formato: "pdf" | "csv"): Promise<ArquivoDoCentro> {
    const agora = this.agora();
    const conteudo = formato === "pdf" ? await this.pdf.render(tabela, agora) : Buffer.from(csvDaTabela(tabela), "utf8");
    return { nome: nomeDoArquivoDoCentro(partesDoNome, diaEmManaus(agora), formato), tipo: TIPO_DO_ARQUIVO_DO_CENTRO[formato], conteudo };
  }
}
