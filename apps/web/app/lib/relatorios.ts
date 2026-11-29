import {
  agrupamentoDoRelatorio as agrupamentoDoContrato, baseDoRelatorio as baseDoContrato, janelaDoRelatorio as janelaDoContrato,
  ladosDoRelatorio as ladosDoContrato,
  modelosDoRelatorio, obterModeloDoRelatorio, resolverPeriodo, rotulosDosAtalhosDoPeriodoDoRelatorio,
  rotulosDasBasesDoRelatorio, rotulosDasFaixasDeAtraso, rotulosDasJanelasDoRelatorio, rotulosDasSituacoesDoRelatorio,
  rotulosDosAgrupamentosDoRelatorio, tipoDoRelatorio as tipoDoContrato,
  type AgrupamentoDoRelatorio, type BaseDoRelatorio, type DefinicaoDoRelatorio, type FiltrosDoRelatorio, type LadoDoPlanoDoResultado,
  type LadoDoResultado, type LadoDoResumo, type LancamentoDaLinha, type ModeloDeRelatorio, type NaturezaDeCategoria,
  type PeriodoDoRelatorio, type RelatorioSalvo, type RelatorioSalvoComResumo, type ResultadoDoRelatorio, type TipoDeLancamento,
} from "@plugga/shared";

import { centavosDoDecimalDaApi } from "./centro-de-custo.ts";

/**
 * Os Relatórios do Financeiro (PLU-360) na tela: o adaptador do contrato da API (decimais em string) para o que o card,
 * a lista e a ficha mostram (centavos inteiros), o texto do período, os rótulos e a consulta da definição. Regra pura,
 * sem React e sem motor: quem soma, agrupa e enquadra no período é a API.
 */

export const ROTA_DOS_RELATORIOS = "/financeiro/relatorios";

export type Modelo = ModeloDeRelatorio;
export type Filtros = FiltrosDoRelatorio;
export type Autor = RelatorioSalvo["autor"];

/** Os 8 modelos do Financeiro (do contrato); os modelos da equipe são relatórios salvos de espécie `modelo`. */
export const modelos = modelosDoRelatorio;
export const obterModelo = obterModeloDoRelatorio;

export const rotulosDasBases: Readonly<Record<BaseDoRelatorio, string>> = rotulosDasBasesDoRelatorio;
export const rotulosDasSituacoes = rotulosDasSituacoesDoRelatorio;
export const rotulosDosTipos: Readonly<Record<TipoDeLancamento, string>> = { entrada: "A receber", saida: "A pagar" };
export const rotulosDasJanelas = rotulosDasJanelasDoRelatorio;
export const rotulosDosAgrupamentos = rotulosDosAgrupamentosDoRelatorio;
export const rotulosDasFaixas = rotulosDasFaixasDeAtraso;
export type Agrupamento = AgrupamentoDoRelatorio;

/** Os atalhos do período do modal, mais "Personalizado" (datas fixas). */
export const atalhosDoModal = { ...rotulosDosAtalhosDoPeriodoDoRelatorio, personalizado: "Personalizado" } as const;
export type AtalhoDoModal = keyof typeof atalhosDoModal;

export const tipoDoRelatorio = (modelo: Modelo, filtros: Pick<Filtros, "tipo">): TipoDeLancamento | "" => tipoDoContrato(modelo, filtros) ?? "";
export const baseDoRelatorio = baseDoContrato;
/** Os lados que os filtros deixam (cliente só entrada, fornecedor só saída; os dois juntos, nenhum). */
export const ladosDoRelatorio = ladosDoContrato;
export const agrupamentoDoRelatorio = agrupamentoDoContrato;
export const janelaDoRelatorio = janelaDoContrato;

// ---------------------------------------------------------------- dias e dinheiro

const data = (dia: string) => new Date(`${dia}T00:00:00Z`);
const mesLegivel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const mesCurto = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const curto = (dia: string) => `${Number(dia.slice(8, 10))} ${mesCurto.format(data(dia)).replace(".", "")}`;
const ultimoDia = (dia: string) => new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** O mesmo sinal do Centro de custo: "− R$ 9.619,60". */
export function reais(centavos: number) {
  const texto = moeda.format(Math.abs(centavos) / 100);
  return centavos < 0 ? `− ${texto}` : texto;
}

/** "01/11/2026" */
export function diaLegivel(dia: string): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
}

/** "1 lançamento", "3 lançamentos" */
export function quantosLancamentos(n: number): string {
  return n === 1 ? "1 lançamento" : `${n} lançamentos`;
}

/** O dia de calendário de Manaus (UTC−4) de um instante ISO do banco: o "Gerado em" do card. */
export function diaDoInstanteEmManaus(instante: string): string {
  return new Date(new Date(instante).getTime() - 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** O nome da janela do período no calendário: mês por extenso, "Semana de 02/11/2026" ou o dia. */
export function rotuloDaJanela(dia: string, janela: string | null): string {
  if (janela === "dia") return diaLegivel(dia);
  if (janela === "semana") return `Semana de ${diaLegivel(dia)}`;
  const mes = mesLegivel.format(data(dia));
  return mes.charAt(0).toUpperCase() + mes.slice(1);
}

/** O período para ler de relance: "Novembro de 2026", "Ano de 2026", "3 a 17 nov 2026" ou "1 out a 30 nov 2026". */
export function periodoLegivel(de: string, ate: string) {
  if (de.slice(5) === "01-01" && ate === `${de.slice(0, 4)}-12-31`) return `Ano de ${de.slice(0, 4)}`;
  const mesmoMes = de.slice(0, 7) === ate.slice(0, 7);
  if (mesmoMes && de.endsWith("-01") && ate === ultimoDia(de)) return rotuloDaJanela(de, "mes");
  if (de === ate) return `${curto(de)} ${de.slice(0, 4)}`;
  if (mesmoMes) return `${Number(de.slice(8, 10))} a ${curto(ate)} ${ate.slice(0, 4)}`;
  return de.slice(0, 4) === ate.slice(0, 4) ? `${curto(de)} a ${curto(ate)} ${ate.slice(0, 4)}` : `${curto(de)} ${de.slice(0, 4)} a ${curto(ate)} ${ate.slice(0, 4)}`;
}

export const porcento = (parte: number) => `${Math.round(parte * 100)}%`.replace("-", "−");

/** O percentual do servidor ("12.5") como fração (0,125). */
export const fracaoDoPercentual = (percentual: string) => Number(percentual) / 100;

// ---------------------------------------------------------------- período

/** O período do relatório resolvido contra o hoje de Manaus: o atalho vira dias, as datas ficam como estão. */
export const diasDoPeriodo = (periodo: PeriodoDoRelatorio, hoje: string) => resolverPeriodo(periodo, hoje);

/** O atalho que o período guarda, ou "personalizado" para datas fixas. */
export const atalhoDoPeriodo = (periodo: PeriodoDoRelatorio): AtalhoDoModal => ("atalho" in periodo ? periodo.atalho : "personalizado");

// ---------------------------------------------------------------- a definição na consulta

const CAMPOS_EM_LISTA = ["empresa", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta"] as const;
const CAMPOS_UNICOS = ["base", "situacao", "tipo", "agrupamento", "janela"] as const;

/**
 * A definição do relatório como a API a lê da query: `modelo`, o período (`atalho` OU `de` e `ate`) e os filtros soltos,
 * as listas separadas por vírgula. Lista vazia e filtro vazio não vão.
 */
export function consultaDaDefinicao(definicao: DefinicaoDaFicha): URLSearchParams {
  const consulta = new URLSearchParams({ modelo: definicao.modelo });
  // O dia de referência que o resultado devolveu: a situação e o atraso das expansões e do arquivo seguem o dele.
  if (definicao.hoje) consulta.set("hoje", definicao.hoje);
  if ("atalho" in definicao.periodo) consulta.set("atalho", definicao.periodo.atalho);
  else { consulta.set("de", definicao.periodo.de); consulta.set("ate", definicao.periodo.ate); }
  for (const campo of CAMPOS_EM_LISTA) {
    const lista = definicao.filtros[campo];
    if (lista?.length) consulta.set(campo, lista.join(","));
  }
  for (const campo of CAMPOS_UNICOS) {
    const valor = definicao.filtros[campo];
    if (valor) consulta.set(campo, valor);
  }
  return consulta;
}

/** A definição da ficha; `hoje` só existe depois do resultado, e é o dia que ele devolveu. */
export type DefinicaoDaFicha = Pick<DefinicaoDoRelatorio, "modelo" | "filtros" | "periodo"> & { hoje?: string };

/**
 * A definição que a ficha mostra: a do relatório como estava ao abrir, com o período já RESOLVIDO pelo servidor quando o
 * resultado chegou (o atalho "mês" vira os dias de então). As expansões de categoria e o arquivo exportado usam esta
 * definição, e não a versão salva mais recente nem o atalho de agora: se outra pessoa editar o relatório com a ficha
 * aberta, ou o mês virar, a ficha, a categoria expandida e o arquivo continuam sendo o mesmo recorte. Os valores seguem
 * atuais. Sem resultado ainda, vale a definição capturada ao abrir.
 */
export function definicaoDaFicha(relatorio: DefinicaoDaFicha, resultado: { hoje: string; periodo: { de: string; ate: string } } | null): DefinicaoDaFicha {
  const { modelo, filtros } = relatorio;
  // O `hoje` do resultado vai junto: na virada da meia-noite, a situação e o atraso (e a conta que vence nesse dia) das
  // expansões e do arquivo seguem o dia em que a ficha foi lida.
  return resultado ? { modelo, filtros, periodo: { de: resultado.periodo.de, ate: resultado.periodo.ate }, hoje: resultado.hoje } : { modelo, filtros, periodo: relatorio.periodo };
}

/** A consulta da exportação de uma definição (a rota `GET /financeiro/relatorios/exportar`): a definição, o formato e o nome do arquivo. */
export function consultaDaExportacao(definicao: DefinicaoDaFicha, formato: "pdf" | "xlsx" | "csv", nome: string): URLSearchParams {
  const consulta = consultaDaDefinicao(definicao);
  consulta.set("formato", formato);
  if (nome.trim()) consulta.set("nome", nome.trim());
  return consulta;
}

// ---------------------------------------------------------------- o resultado, em centavos

export type Linha = { chave: string; codigo: string | null; nome: string; natureza: NaturezaDeCategoria | null; total: number; quantidade: number };
export type Grupo = { chave: string; codigo: string | null; nome: string; inicio: string | null; total: number; quantidade: number; linhas: Linha[] };
export type Lado = { total: number; quantidade: number; realizado: number; emAberto: number; grupos: Grupo[] };
export type NoDaCategoria = { codigo: string | null; nome: string; natureza: NaturezaDeCategoria | null; total: number; quantidade: number };
export type NoDoGrupo = { codigo: string | null; nome: string; total: number; quantidade: number; categorias: NoDaCategoria[] };
export type LadoDoPlano = { total: number; quantidade: number; grupos: NoDoGrupo[] };

export type Resultado = {
  hoje: string;
  modelo: Modelo;
  periodo: { de: string; ate: string };
  base: BaseDoRelatorio;
  tipo: TipoDeLancamento | null;
  agrupamento: Agrupamento;
  janela: ResultadoDoRelatorio["janela"];
  saidasPeloVencimento: boolean;
  entradas: Lado | null;
  saidas: Lado | null;
  saldo: number | null;
  plano: { entradas: LadoDoPlano | null; saidas: LadoDoPlano | null };
};

const centavos = centavosDoDecimalDaApi;

function ladoDoContrato(lado: LadoDoResultado | null): Lado | null {
  if (!lado) return null;
  return {
    total: centavos(lado.total), quantidade: lado.quantidade, realizado: centavos(lado.realizado), emAberto: centavos(lado.emAberto),
    grupos: lado.grupos.map((grupo) => ({
      chave: grupo.chave, codigo: grupo.codigo, nome: grupo.nome, inicio: grupo.inicio, total: centavos(grupo.total), quantidade: grupo.quantidade,
      linhas: grupo.linhas.map((linha) => ({ chave: linha.chave, codigo: linha.codigo, nome: linha.nome, natureza: linha.natureza, total: centavos(linha.total), quantidade: linha.quantidade })),
    })),
  };
}

function planoDoContrato(lado: LadoDoPlanoDoResultado | null): LadoDoPlano | null {
  if (!lado) return null;
  return {
    total: centavos(lado.total), quantidade: lado.quantidade,
    grupos: lado.grupos.map((grupo) => ({
      codigo: grupo.codigo, nome: grupo.nome, total: centavos(grupo.total), quantidade: grupo.quantidade,
      categorias: grupo.categorias.map((c) => ({ codigo: c.codigo, nome: c.nome, natureza: c.natureza, total: centavos(c.total), quantidade: c.quantidade })),
    })),
  };
}

/** O relatório aberto, do contrato para a tela: valores em centavos inteiros, sem ponto flutuante. */
export function resultadoDoContrato(r: ResultadoDoRelatorio): Resultado {
  return {
    hoje: r.hoje, modelo: r.modelo, periodo: r.periodo, base: r.base, tipo: r.tipo, agrupamento: r.agrupamento, janela: r.janela,
    saidasPeloVencimento: r.saidasPeloVencimento, entradas: ladoDoContrato(r.entradas), saidas: ladoDoContrato(r.saidas),
    saldo: r.saldo === null ? null : centavos(r.saldo),
    plano: { entradas: planoDoContrato(r.plano.entradas), saidas: planoDoContrato(r.plano.saidas) },
  };
}

/** Quantas categorias do plano têm movimento, para a contagem da aba Por categoria. */
export function categoriasComMovimento(plano: Resultado["plano"]): number {
  return [plano.entradas, plano.saidas].reduce((soma, lado) => soma + (lado?.grupos.reduce((s, g) => s + g.categorias.filter(({ quantidade }) => quantidade > 0).length, 0) ?? 0), 0);
}

/** A natureza que dá o ícone: sem categoria (natureza nula) cai no genérico. */
export const naturezaOuOutros = (natureza: NaturezaDeCategoria | null): NaturezaDeCategoria => natureza ?? "outros";

// ---------------------------------------------------------------- os lançamentos da linha

export type LancamentoDaLinhaNaTela = {
  id: string; codigo: string; tipo: TipoDeLancamento; empresa: LancamentoDaLinha["empresa"]; descricao: string; favorecido: string | null;
  situacao: LancamentoDaLinha["situacao"]; dia: string; vencimento: string; liquidadoEm: string | null; valor: number;
};

export const lancamentoDoContrato = (item: LancamentoDaLinha): LancamentoDaLinhaNaTela => ({ ...item, valor: centavos(item.valor) });

/** O valor com o sinal do sentido: "+ R$ 1.000,00" ou "− R$ 1.000,00". */
export const comSinal = (item: Pick<LancamentoDaLinhaNaTela, "tipo" | "valor">) => `${item.tipo === "entrada" ? "+" : "−"} ${reais(item.valor)}`;

// ---------------------------------------------------------------- o resumo do card e da lista

export type LadoDoCard = { total: number; quantidade: number; maior: { nome: string; total: number; parte: number } | null };
export type ResumoDoCard = {
  periodo: { de: string; ate: string };
  base: BaseDoRelatorio;
  tipo: TipoDeLancamento | null;
  entradas: LadoDoCard | null;
  saidas: LadoDoCard | null;
  saldo: number | null;
};
/** O item da lista: a definição salva e o resumo na sessão de quem lê, ou o erro legível daquele relatório só. */
export type ItemDoRelatorio = { relatorio: RelatorioSalvo; resumo: ResumoDoCard | null; erro?: string | undefined };

function ladoDoResumo(lado: LadoDoResumo | null): LadoDoCard | null {
  if (!lado) return null;
  const { maiorCategoria } = lado;
  return {
    total: centavos(lado.total), quantidade: lado.quantidade,
    maior: maiorCategoria ? { nome: maiorCategoria.nome, total: centavos(maiorCategoria.total), parte: fracaoDoPercentual(maiorCategoria.percentual) } : null,
  };
}

export function itemDoContrato({ relatorio, resumo, erro }: RelatorioSalvoComResumo): ItemDoRelatorio {
  return {
    relatorio, erro,
    resumo: resumo ? {
      periodo: resumo.periodo, base: resumo.base, tipo: resumo.tipo,
      entradas: ladoDoResumo(resumo.entradas), saidas: ladoDoResumo(resumo.saidas), saldo: resumo.saldo === null ? null : centavos(resumo.saldo),
    } : null,
  };
}

/**
 * O que o card e a lista mostram: o total do lado (ou o resultado), a contagem, a maior categoria e a proporção entre os
 * lados. O lado efetivo vem da PRESENÇA dos dados, não do tipo da definição: um filtro de cliente deixa só as entradas
 * (e fornecedor só as saídas) mesmo num relatório de "Entradas e saídas", e cliente com fornecedor não deixa lado
 * nenhum (`semLados`). Lado nulo nunca vira zero.
 */
export function numerosDoCard(resumo: ResumoDoCard) {
  const { entradas, saidas } = resumo;
  const tipo: TipoDeLancamento | null = entradas && saidas ? null : entradas ? "entrada" : saidas ? "saida" : null;
  const lado = tipo === "entrada" ? entradas : tipo === "saida" ? saidas : null;
  const giro = (entradas?.total ?? 0) + (saidas?.total ?? 0);
  return {
    tipo,
    semLados: !entradas && !saidas,
    lado: lado?.total ?? 0,
    lancamentos: (entradas?.quantidade ?? 0) + (saidas?.quantidade ?? 0),
    maior: lado?.maior ?? null,
    parteDasEntradas: giro ? (entradas?.total ?? 0) / giro : 0.5,
  };
}

/** O período mostrado no card: o do resumo, ou, sem ele, o da definição resolvido contra o hoje do servidor. */
export const periodoDoItem = (item: ItemDoRelatorio, hoje: string) => item.resumo?.periodo ?? diasDoPeriodo(item.relatorio.periodo, hoje);
export const baseDoItem = (item: ItemDoRelatorio) => item.resumo?.base ?? baseDoRelatorio(item.relatorio.modelo, item.relatorio.filtros);

// ---------------------------------------------------------------- quem pode mexer

/** Só o autor ou a gerência do Financeiro edita e apaga (o banco recusa o resto; a tela só não oferece). */
export const podeMexerNoRelatorio = (relatorio: Pick<RelatorioSalvo, "autor">, sessao: { usuarioId: string; gerencia: boolean }) =>
  sessao.gerencia || relatorio.autor.id === sessao.usuarioId;

/** "Maria Souza" → "Maria Souza"; o autor aparece discreto no card e na ficha. */
export const nomeDoAutor = (autor: Autor) => autor.nome.trim() || "Sem nome";

// ---------------------------------------------------------------- as escolhas do modal

/** Texto do resumo de um filtro de várias opções: "Todos", o nome da opção, ou "3 clientes". */
export function resumoDaSelecao(escolhidos: readonly string[], nomes: ReadonlyMap<string, string>, vazio: string, um: string, varios: string): string {
  if (!escolhidos.length) return vazio;
  if (escolhidos.length === 1) return nomes.get(escolhidos[0]!) ?? `1 ${um}`;
  return `${escolhidos.length} ${varios}`;
}

// ---------------------------------------------------------------- exportar e gravar

/** O Excel espera a biblioteca na API (responde 422 "indisponível"): ligar esta constante o mostra na tela, sem mais nada a mudar. */
export const EXCEL_DISPONIVEL = false;
export type FormatoDaExportacao = "pdf" | "xlsx" | "csv";
export const FORMATOS_DA_EXPORTACAO: readonly { id: FormatoDaExportacao; rotulo: string }[] = [
  { id: "pdf", rotulo: "PDF" },
  ...(EXCEL_DISPONIVEL ? [{ id: "xlsx" as const, rotulo: "Excel" }] : []),
  { id: "csv", rotulo: "CSV" },
];

/** O nome do arquivo que a API manda em Content-Disposition (o `filename*` em UTF-8 antes do simples); sem ele, o padrão. */
export function nomeDoArquivoBaixado(disposicao: string | null, padrao: string): string {
  const codificado = /filename\*=UTF-8''([^;]+)/i.exec(disposicao ?? "")?.[1];
  if (codificado) {
    try { return decodeURIComponent(codificado); } catch { /* cai no nome simples */ }
  }
  return /filename="?([^";]+)"?/i.exec(disposicao ?? "")?.[1] ?? padrao;
}

/** A causa legível de uma recusa da API: o primeiro problema de campo, senão a mensagem, senão o texto padrão. */
export function mensagemDoErro(corpo: unknown, padrao: string): string {
  const dados = (typeof corpo === "object" && corpo !== null ? corpo : {}) as { mensagem?: unknown; message?: unknown; detalhes?: { problema?: unknown }[] };
  const problema = dados.detalhes?.[0]?.problema;
  if (typeof problema === "string" && problema) return problema;
  const mensagem = dados.mensagem ?? dados.message;
  return typeof mensagem === "string" && mensagem ? mensagem : padrao;
}

/** A maior categoria de um lado, somando a mesma categoria em todos os grupos (por código e nome). */
export function maiorCategoriaDoLado(lado: Lado): { nome: string; total: number } | null {
  const somas = new Map<string, { nome: string; total: number }>();
  for (const linha of lado.grupos.flatMap((grupo) => grupo.linhas)) {
    const chave = `${linha.codigo ?? ""}|${linha.nome}`;
    const atual = somas.get(chave) ?? { nome: linha.nome, total: 0 };
    atual.total += linha.total;
    somas.set(chave, atual);
  }
  return [...somas.values()].sort((a, b) => b.total - a.total)[0] ?? null;
}

/** A empresa do relatório quando é uma só; sem empresa (ou com as duas), vale "Todas as empresas". */
export const empresaUnica = (filtros: Pick<Filtros, "empresa">) => (filtros.empresa?.length === 1 ? filtros.empresa[0] : undefined);
