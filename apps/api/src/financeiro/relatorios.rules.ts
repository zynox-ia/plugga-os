import { Prisma } from "@prisma/client";
import {
  agrupamentoDoRelatorio,
  baseDoRelatorio,
  faixasDeAtraso,
  janelaDoRelatorio,
  ladosDoRelatorio,
  LIMITE_DE_JANELAS_POR_DIA,
  LIMITE_DE_MESES_DO_COMPARATIVO,
  LIMITE_DE_SEMANAS_DA_SERIE,
  miniaturaDoResultado,
  resolverPeriodo,
  rotulosDasFaixasDeAtraso,
  tipoDoRelatorio,
  type AgrupamentoDoRelatorio,
  type BaseDoRelatorio,
  type CompanyKey,
  type DefinicaoDoRelatorio,
  type FiltrosDoRelatorio,
  type GrupoDoPlanoDoResultado,
  type GrupoDoResultado,
  type JanelaDaSerie,
  type JanelaDoRelatorio,
  type LadoDoPlanoDoResultado,
  type LadoDoResultado,
  type LancamentoDaLinha,
  type LancamentosDaLinha,
  type LinhaDoResultado,
  type ModeloDeRelatorio,
  type NaturezaDeCategoria,
  type OpcaoDeCategoria,
  type OpcoesDosRelatorios,
  type PontoDaSerie,
  type ResultadoDoRelatorio,
  type ResumoDoRelatorio,
  type SerieDoRelatorio,
  type SituacaoDoRelatorio,
  type TipoDeCategoria,
  type TipoDeLancamento,
} from "@plugga/shared";

import { NaoProcessavel } from "../common/errors/dominio";
import { inicioDoDiaEmManaus, inicioDoDiaSeguinteEmManaus } from "../compras/dias-uteis";
import { codigoDoLancamento } from "./financeiro.rules";

/**
 * O motor dos Relatórios do Financeiro (PLU-360, R3a e R3b): regras puras sobre o que o banco devolve. O banco soma por
 * lado, grupo (a dimensão) e categoria, já recortado pela base, pelo período e pelos filtros; aqui se montam os grupos
 * e as linhas, ordena, completa o plano de contas com o que não teve movimento e resume o relatório para o card.
 *
 * Os oito modelos e os seis agrupamentos (grupo do plano, fornecedor, cliente, projeto, período e faixa de atraso)
 * passam por este motor. O período agrupa por janela (dia, semana ISO ou mês, no calendário de Manaus) e a faixa de
 * atraso se mede contra o hoje de Manaus; o banco faz as duas contas, e aqui se confere o teto de janelas.
 */

const ZERO = new Prisma.Decimal(0);
const CEM = new Prisma.Decimal(100);
const SEM = "sem";
const SEM_CATEGORIA = "Sem categoria";
const SEM_NOME = "Sem nome";

/** O que o `Prisma.sql` do repositório recebe: tudo já resolvido (dias, lados, listas), sem texto do usuário solto. */
export type ParametrosDoMotor = {
  modelo: ModeloDeRelatorio;
  /** O dia de referência da situação e do atraso (o hoje de Manaus, ou o dia em que a ficha aberta leu). Não resolve o atalho do período. */
  hoje: string;
  periodo: { de: string; ate: string };
  base: BaseDoRelatorio;
  /** O lado que o modelo e o filtro pedem; `null` = os dois. */
  tipo: TipoDeLancamento | null;
  agrupamento: AgrupamentoDoRelatorio;
  janela: JanelaDoRelatorio | null;
  /** Os lados que o relatório lê: o `tipo`, menos o que o filtro de cliente (só entrada) ou de fornecedor (só saída) exclui. */
  lados: readonly TipoDeLancamento[];
  empresas: readonly CompanyKey[];
  desde: Date;
  antes: Date;
  /** Os meses `aaaa-mm` da base Competência (a entrada); vazios (`""`) fora dela. */
  mesDe: string;
  mesAte: string;
  /** O início do dia de hoje em Manaus. */
  inicioDeHoje: Date;
  situacao: SituacaoDoRelatorio | null;
  /** Só o que não foi liquidado (Contas em aberto e vencidas): a aberta e a vencida, sem a já paga ou recebida. */
  soPendentes: boolean;
  grupos: readonly string[];
  categorias: readonly string[];
  clientes: readonly string[];
  fornecedores: readonly string[];
  projetos: readonly string[];
  contas: readonly string[];
  natureza: NaturezaDeCategoria | null;
  soComProjeto: boolean;
  saidasPeloVencimento: boolean;
  /** O período não contém nenhum mês inteiro na base Competência: o relatório é vazio sem ir ao banco. */
  vazio: boolean;
};

const proximoMes = (mes: string): string => {
  const [ano, numero] = mes.split("-").map(Number) as [number, number];
  return numero === 12 ? `${ano + 1}-01` : `${ano}-${String(numero + 1).padStart(2, "0")}`;
};
const ultimoDiaDoMes = (mes: string): string => {
  const [ano, numero] = mes.split("-").map(Number) as [number, number];
  return `${mes}-${String(new Date(Date.UTC(ano, numero, 0)).getUTCDate()).padStart(2, "0")}`;
};

const UTC_DO_DIA = (dia: string): number => Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, Number(dia.slice(8, 10)));
const DIA_EM_MS = 86_400_000;
/** A segunda-feira da semana ISO do dia, como milissegundos UTC do dia. */
const segundaDaSemana = (dia: string): number => {
  const instante = UTC_DO_DIA(dia);
  return instante - ((new Date(instante).getUTCDay() + 6) % 7) * DIA_EM_MS;
};
const mesesDoPeriodo = (periodo: { de: string; ate: string }): number =>
  Number(periodo.ate.slice(0, 4)) * 12 + Number(periodo.ate.slice(5, 7)) - (Number(periodo.de.slice(0, 4)) * 12 + Number(periodo.de.slice(5, 7))) + 1;

/** Quantas janelas do tipo o período toca: dias corridos, semanas ISO (começam na segunda) ou meses do calendário. */
export function janelasDoPeriodo(periodo: { de: string; ate: string }, janela: JanelaDoRelatorio): number {
  if (janela === "dia") return (UTC_DO_DIA(periodo.ate) - UTC_DO_DIA(periodo.de)) / DIA_EM_MS + 1;
  if (janela === "semana") return (segundaDaSemana(periodo.ate) - segundaDaSemana(periodo.de)) / (7 * DIA_EM_MS) + 1;
  return mesesDoPeriodo(periodo);
}

const PLURAL_DA_JANELA: Readonly<Record<JanelaDoRelatorio, string>> = { dia: "dias", semana: "semanas", mes: "meses" };
const SUGESTAO_DO_TETO: Readonly<Record<JanelaDoRelatorio, string>> = {
  dia: "Reduza o período ou agrupe por semana ou por mês.",
  semana: "Reduza o período ou agrupe por mês.",
  mes: "Reduza o período.",
};

/**
 * Os tetos de janelas (D8): até 366 janelas (o fluxo por dia cobre um ano) e, no comparativo mês a mês, até 36 meses.
 * Estourou, o relatório não roda: erro legível (422) que diz o que reduzir.
 */
export function conferirOsTetosDeJanelas(modelo: ModeloDeRelatorio, periodo: { de: string; ate: string }, janela: JanelaDoRelatorio | null): void {
  if (janela === null) return;
  if (modelo === "comparativo") {
    const meses = mesesDoPeriodo(periodo);
    if (meses > LIMITE_DE_MESES_DO_COMPARATIVO) {
      throw new NaoProcessavel(`O comparativo mês a mês mostra até ${LIMITE_DE_MESES_DO_COMPARATIVO} meses, e o período escolhido tem ${meses}. Reduza o período.`);
    }
  }
  const janelas = janelasDoPeriodo(periodo, janela);
  if (janelas > LIMITE_DE_JANELAS_POR_DIA) {
    throw new NaoProcessavel(`O relatório mostra até ${LIMITE_DE_JANELAS_POR_DIA} janelas, e o período escolhido tem ${janelas} ${PLURAL_DA_JANELA[janela]}. ${SUGESTAO_DO_TETO[janela]}`);
  }
}

/**
 * Resolve a definição de um relatório nos parâmetros do motor. Dois relógios, que não se misturam: o período do atalho
 * se resolve sempre contra `hojeReal` (o hoje de Manaus agora), e `hoje` é só o dia de referência da situação e do atraso
 * (o da ficha aberta, se ela atravessou a meia-noite; por padrão o próprio `hojeReal`). Na base
 * Competência o dia de referência é o primeiro do mês (a entrada pela `competencia`, a saída pelo mês do vencimento),
 * então entram os meses cujo primeiro dia cai no período. O agrupamento por período confere o teto de janelas; Contas em
 * aberto e vencidas lê só o que não foi liquidado (a situação `aberta` ou `vencida` restringe ainda mais).
 */
export function parametrosDoRelatorio(definicao: DefinicaoDoRelatorio, hojeReal: string, hoje: string = hojeReal): ParametrosDoMotor {
  const { modelo } = definicao;
  const filtros: FiltrosDoRelatorio = definicao.filtros;
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const periodo = resolverPeriodo(definicao.periodo, hojeReal);
  const janela = janelaDoRelatorio(modelo, filtros);
  conferirOsTetosDeJanelas(modelo, periodo, janela);
  const base = baseDoRelatorio(modelo, filtros);
  const tipo = tipoDoRelatorio(modelo, filtros);
  const clientes = filtros.cliente ?? [];
  const fornecedores = filtros.fornecedor ?? [];
  const lados = ladosDoRelatorio(modelo, filtros);

  let desde = inicioDoDiaEmManaus(periodo.de);
  let antes = inicioDoDiaSeguinteEmManaus(periodo.ate);
  let mesDe = "";
  let mesAte = "";
  let vazio = false;
  if (base === "competencia") {
    mesDe = periodo.de.endsWith("-01") ? periodo.de.slice(0, 7) : proximoMes(periodo.de.slice(0, 7));
    mesAte = periodo.ate.slice(0, 7);
    vazio = mesDe > mesAte;
    if (!vazio) {
      desde = inicioDoDiaEmManaus(`${mesDe}-01`);
      antes = inicioDoDiaSeguinteEmManaus(ultimoDiaDoMes(mesAte));
    }
  }

  return {
    modelo,
    hoje,
    periodo,
    base,
    tipo,
    agrupamento,
    janela,
    lados,
    empresas: filtros.empresa ?? [],
    desde,
    antes,
    mesDe,
    mesAte,
    inicioDeHoje: inicioDoDiaEmManaus(hoje),
    situacao: base === "realizado" ? null : filtros.situacao ?? null,
    soPendentes: modelo === "abertas",
    grupos: filtros.grupo ?? [],
    categorias: filtros.categoria ?? [],
    clientes,
    fornecedores,
    projetos: filtros.projeto ?? [],
    contas: filtros.conta ?? [],
    natureza: modelo === "impostos" ? "imposto" : null,
    soComProjeto: modelo === "projeto",
    saidasPeloVencimento: base === "competencia" && lados.includes("saida"),
    vazio,
  };
}

// ---------------------------------------------------------------- o que o banco devolve

/** O que o banco soma: as entradas, as saídas e, à parte das entradas, o desconto e o imposto retido das cobranças. */
export type ParteDoRelatorio = TipoDeLancamento | "desconto" | "imposto_retido";

/** Uma soma do banco: um lado, um grupo da dimensão e uma categoria (de uma empresa). */
export type LinhaDoMotor = {
  lado: ParteDoRelatorio;
  /** O fornecedor, o cliente ou o projeto do agrupamento; nulo = "Sem X", e sempre nulo no agrupamento por grupo do plano. */
  dimId: string | null;
  dimNome: string | null;
  /** No agrupamento por período, o primeiro dia da janela (`aaaa-mm-dd`); no por atraso, a faixa; nos demais, nulo. */
  dimChave?: string | null;
  catCodigo: string | null;
  catNome: string | null;
  catGrupoNome: string | null;
  catNatureza: NaturezaDeCategoria | null;
  total: Prisma.Decimal;
  /** A parte do total que já foi paga ou recebida. */
  realizado: Prisma.Decimal;
  quantidade: number;
};

/** Uma categoria do cadastro (o plano), para completar a aba Por categoria com a que não teve movimento. */
export type CategoriaDoCadastro = {
  empresa: CompanyKey;
  codigo: string;
  nome: string;
  tipo: TipoDeCategoria;
  natureza: NaturezaDeCategoria;
  grupoCodigo: string;
  grupoNome: string;
  ativa: boolean;
};

// ---------------------------------------------------------------- ordenação

/** "2.04.01" vem antes de "2.10.01": compara nível a nível, como número. */
export function compararCodigos(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diferenca = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (diferenca !== 0) return diferenca;
  }
  return 0;
}

const compararNomes = (a: string, b: string): number => a.localeCompare(b, "pt-BR");

/** Do maior total para o menor (a ordem do protótipo), pelo nome no empate; "Sem X" por último. */
function compararPorTotal(a: { chave: string; nome: string; total: Prisma.Decimal }, b: { chave: string; nome: string; total: Prisma.Decimal }): number {
  const semA = a.chave === SEM ? 1 : 0;
  const semB = b.chave === SEM ? 1 : 0;
  if (semA !== semB) return semA - semB;
  return b.total.comparedTo(a.total) || compararNomes(a.nome, b.nome) || a.chave.localeCompare(b.chave);
}

// ---------------------------------------------------------------- chaves (o banco as refaz com as mesmas expressões)

/** O grupo do plano: os dois primeiros níveis do código ("2.01.05" → "2.01"). */
export const grupoDoCodigo = (codigo: string): string => codigo.split(".").slice(0, 2).join(".");

/** Os rótulos do "Sem X" de cada agrupamento. */
const SEM_DA_DIMENSAO: Readonly<Record<"fornecedor" | "cliente" | "projeto", string>> = { fornecedor: "Sem fornecedor", cliente: "Sem cliente", projeto: "Sem projeto" };

type ChaveDoGrupo = { chave: string; codigo: string | null; nome: string; inicio: string | null };

const MESES_POR_EXTENSO = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"] as const;
const diaLegivel = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** O nome da janela que começa em `inicio`: "29/11/2026", "Semana de 23/11/2026" ou "Novembro de 2026". */
export function nomeDaJanela(inicio: string, janela: JanelaDoRelatorio): string {
  if (janela === "dia") return diaLegivel(inicio);
  if (janela === "semana") return `Semana de ${diaLegivel(inicio)}`;
  return `${MESES_POR_EXTENSO[Number(inicio.slice(5, 7)) - 1]} de ${inicio.slice(0, 4)}`;
}

function grupoDaLinha(linha: LinhaDoMotor, agrupamento: AgrupamentoDoRelatorio, janela: JanelaDoRelatorio | null): ChaveDoGrupo {
  if (agrupamento === "periodo") {
    return linha.dimChave
      ? { chave: linha.dimChave, codigo: null, nome: nomeDaJanela(linha.dimChave, janela ?? "mes"), inicio: linha.dimChave }
      : { chave: SEM, codigo: null, nome: "Sem data", inicio: null };
  }
  if (agrupamento === "atraso") {
    const faixa = faixasDeAtraso.find((f) => f === linha.dimChave);
    return faixa ? { chave: faixa, codigo: null, nome: rotulosDasFaixasDeAtraso[faixa], inicio: null } : { chave: SEM, codigo: null, nome: "Sem vencimento", inicio: null };
  }
  if (agrupamento === "fornecedor" || agrupamento === "cliente" || agrupamento === "projeto") {
    return linha.dimId === null
      ? { chave: SEM, codigo: null, nome: SEM_DA_DIMENSAO[agrupamento], inicio: null }
      : { chave: linha.dimId, codigo: null, nome: linha.dimNome ?? SEM_NOME, inicio: null };
  }
  if (linha.catCodigo === null) return { chave: SEM, codigo: null, nome: SEM_CATEGORIA, inicio: null };
  const codigo = grupoDoCodigo(linha.catCodigo);
  const nome = linha.catGrupoNome ?? "Outros";
  return { chave: `${codigo}|${nome}`, codigo, nome, inicio: null };
}

function linhaDaCategoria(linha: LinhaDoMotor): Omit<LinhaDoResultado, "total" | "quantidade"> {
  if (linha.catCodigo === null) return { chave: SEM, codigo: null, nome: SEM_CATEGORIA, natureza: null };
  const nome = linha.catNome ?? SEM_NOME;
  return { chave: `${linha.catCodigo}|${nome}`, codigo: linha.catCodigo, nome, natureza: linha.catNatureza };
}

// ---------------------------------------------------------------- o lado

type NoDaLinha = Omit<LinhaDoResultado, "total" | "quantidade"> & { total: Prisma.Decimal; quantidade: number };
type NoDoGrupo = ChaveDoGrupo & { total: Prisma.Decimal; quantidade: number; linhas: Map<string, NoDaLinha> };

/** A ordem dos grupos: o período, do mais antigo ao mais novo; a faixa de atraso, da a vencer à mais atrasada; os demais, do maior total para o menor. */
function ordenarOsGrupos(grupos: NoDoGrupo[], agrupamento: AgrupamentoDoRelatorio): NoDoGrupo[] {
  if (agrupamento === "periodo") return grupos.sort((a, b) => (a.chave === SEM ? 1 : 0) - (b.chave === SEM ? 1 : 0) || a.chave.localeCompare(b.chave));
  if (agrupamento === "atraso") {
    const posicao = (chave: string): number => {
      const i = (faixasDeAtraso as readonly string[]).indexOf(chave);
      return i === -1 ? faixasDeAtraso.length : i;
    };
    return grupos.sort((a, b) => posicao(a.chave) - posicao(b.chave));
  }
  return grupos.sort(compararPorTotal);
}

/** As somas de um lado viram os grupos da dimensão e, dentro, as categorias (a mesma categoria das duas empresas soma numa linha). */
export function montarLado(linhas: readonly LinhaDoMotor[], agrupamento: AgrupamentoDoRelatorio, janela: JanelaDoRelatorio | null = null): LadoDoResultado {
  const grupos = new Map<string, NoDoGrupo>();
  let total = ZERO;
  let realizado = ZERO;
  let quantidade = 0;
  for (const linha of linhas) {
    total = total.add(linha.total);
    realizado = realizado.add(linha.realizado);
    quantidade += linha.quantidade;
    const chaveDoGrupo = grupoDaLinha(linha, agrupamento, janela);
    const grupo = grupos.get(chaveDoGrupo.chave) ?? { ...chaveDoGrupo, total: ZERO, quantidade: 0, linhas: new Map<string, NoDaLinha>() };
    grupos.set(chaveDoGrupo.chave, grupo);
    grupo.total = grupo.total.add(linha.total);
    grupo.quantidade += linha.quantidade;
    const base = linhaDaCategoria(linha);
    const no = grupo.linhas.get(base.chave) ?? { ...base, total: ZERO, quantidade: 0 };
    no.total = no.total.add(linha.total);
    no.quantidade += linha.quantidade;
    grupo.linhas.set(base.chave, no);
  }
  const paraLinha = (no: NoDaLinha): LinhaDoResultado => ({ chave: no.chave, codigo: no.codigo, nome: no.nome, natureza: no.natureza, total: no.total.toFixed(2), quantidade: no.quantidade });
  const paraGrupo = (grupo: NoDoGrupo): GrupoDoResultado => ({
    chave: grupo.chave,
    codigo: grupo.codigo,
    nome: grupo.nome,
    inicio: grupo.inicio,
    total: grupo.total.toFixed(2),
    quantidade: grupo.quantidade,
    linhas: [...grupo.linhas.values()].sort(compararPorTotal).map(paraLinha),
  });
  return {
    total: total.toFixed(2),
    quantidade,
    realizado: realizado.toFixed(2),
    emAberto: total.sub(realizado).toFixed(2),
    grupos: ordenarOsGrupos([...grupos.values()], agrupamento).map(paraGrupo),
  };
}

// ---------------------------------------------------------------- o plano de contas

type NoDaCategoriaDoPlano = { codigo: string | null; nome: string; natureza: NaturezaDeCategoria | null; total: Prisma.Decimal; quantidade: number };
type NoDoGrupoDoPlano = { codigo: string | null; nome: string; total: Prisma.Decimal; quantidade: number; categorias: Map<string, NoDaCategoriaDoPlano> };

/**
 * O plano de contas inteiro de um lado, com o total de cada grupo e categoria no recorte do relatório: a categoria
 * ativa sem movimento aparece zerada (`quantidade` 0); a inativa só aparece se tiver movimento. As duas empresas
 * compartilham o código, então a mesma categoria das duas soma junta (grupo por código + nome do grupo, categoria por
 * código + nome). O movimento sem categoria cai em "Sem categoria", no fim.
 */
export function montarPlanoDoLado(linhas: readonly LinhaDoMotor[], cadastro: readonly CategoriaDoCadastro[], tipo: TipoDeCategoria): LadoDoPlanoDoResultado {
  const grupos = new Map<string, NoDoGrupoDoPlano>();
  const no = (grupoCodigo: string | null, grupoNome: string, codigo: string | null, nome: string, natureza: NaturezaDeCategoria | null): { grupo: NoDoGrupoDoPlano; categoria: NoDaCategoriaDoPlano } => {
    const chaveDoGrupo = grupoCodigo === null ? SEM : `${grupoCodigo}|${grupoNome}`;
    const grupo = grupos.get(chaveDoGrupo) ?? { codigo: grupoCodigo, nome: grupoNome, total: ZERO, quantidade: 0, categorias: new Map<string, NoDaCategoriaDoPlano>() };
    grupos.set(chaveDoGrupo, grupo);
    const chave = codigo === null ? SEM : `${codigo}|${nome}`;
    const categoria = grupo.categorias.get(chave) ?? { codigo, nome, natureza, total: ZERO, quantidade: 0 };
    grupo.categorias.set(chave, categoria);
    return { grupo, categoria };
  };
  const chavesComMovimento = new Set(linhas.filter((l) => l.catCodigo !== null).map((l) => `${l.catCodigo}|${l.catNome}`));
  for (const categoria of cadastro) {
    if (categoria.tipo !== tipo) continue;
    if (categoria.ativa || chavesComMovimento.has(`${categoria.codigo}|${categoria.nome}`)) no(categoria.grupoCodigo, categoria.grupoNome, categoria.codigo, categoria.nome, categoria.natureza);
  }
  let total = ZERO;
  let quantidade = 0;
  for (const linha of linhas) {
    const { grupo, categoria } = linha.catCodigo === null
      ? no(null, SEM_CATEGORIA, null, SEM_CATEGORIA, null)
      : no(grupoDoCodigo(linha.catCodigo), linha.catGrupoNome ?? "Outros", linha.catCodigo, linha.catNome ?? SEM_NOME, linha.catNatureza);
    categoria.total = categoria.total.add(linha.total);
    categoria.quantidade += linha.quantidade;
    grupo.total = grupo.total.add(linha.total);
    grupo.quantidade += linha.quantidade;
    total = total.add(linha.total);
    quantidade += linha.quantidade;
  }
  const porCodigo = (a: { codigo: string | null; nome: string }, b: { codigo: string | null; nome: string }): number => {
    if (a.codigo === null || b.codigo === null) return (a.codigo === null ? 1 : 0) - (b.codigo === null ? 1 : 0);
    return compararCodigos(a.codigo, b.codigo) || compararNomes(a.nome, b.nome);
  };
  const paraGrupo = (grupo: NoDoGrupoDoPlano): GrupoDoPlanoDoResultado => ({
    codigo: grupo.codigo,
    nome: grupo.nome,
    total: grupo.total.toFixed(2),
    quantidade: grupo.quantidade,
    categorias: [...grupo.categorias.values()].sort(porCodigo).map((c) => ({ codigo: c.codigo, nome: c.nome, natureza: c.natureza, total: c.total.toFixed(2), quantidade: c.quantidade })),
  });
  return { total: total.toFixed(2), quantidade, grupos: [...grupos.values()].sort(porCodigo).map(paraGrupo) };
}

// ---------------------------------------------------------------- o resultado

/** O resultado do relatório: cada lado só existe se o modelo o usa (A6: nenhum lado some por falta de acesso). */
export function montarResultado(parametros: ParametrosDoMotor, linhas: readonly LinhaDoMotor[], cadastro: readonly CategoriaDoCadastro[]): ResultadoDoRelatorio {
  const doLado = (lado: ParteDoRelatorio) => linhas.filter((l) => l.lado === lado);
  const somaDa = (parte: ParteDoRelatorio) => doLado(parte).reduce((total, l) => total.add(l.total), ZERO).toFixed(2);
  // O desconto e o imposto retido têm linha própria: não são dinheiro que entrou nem que falta, então ficam fora dos totais.
  const entradas = parametros.lados.includes("entrada")
    ? { ...montarLado(doLado("entrada"), parametros.agrupamento, parametros.janela), desconto: somaDa("desconto"), impostoRetido: somaDa("imposto_retido") }
    : null;
  const saidas = parametros.lados.includes("saida") ? montarLado(doLado("saida"), parametros.agrupamento, parametros.janela) : null;
  return {
    hoje: parametros.hoje,
    modelo: parametros.modelo,
    periodo: parametros.periodo,
    base: parametros.base,
    tipo: parametros.tipo,
    agrupamento: parametros.agrupamento,
    janela: parametros.janela,
    saidasPeloVencimento: parametros.saidasPeloVencimento,
    entradas,
    saidas,
    saldo: entradas && saidas ? new Prisma.Decimal(entradas.total).sub(saidas.total).toFixed(2) : null,
    plano: {
      entradas: entradas ? montarPlanoDoLado(doLado("entrada"), cadastro, "receita") : null,
      saidas: saidas ? montarPlanoDoLado(doLado("saida"), cadastro, "despesa") : null,
    },
  };
}

// ---------------------------------------------------------------- o resumo do card

/** O percentual com uma casa ("12.5"); 0 sobre total zero. */
export function percentualDe(parte: Prisma.Decimal, total: Prisma.Decimal): string {
  if (total.isZero()) return "0.0";
  return parte.mul(CEM).div(total).toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP).toFixed(1);
}

/** A maior categoria do lado, somando a mesma categoria em todos os grupos; "Sem categoria" só se for a única. */
function maiorCategoriaDoLado(lado: LadoDoResultado): { nome: string; total: string; percentual: string } | null {
  const somas = new Map<string, { nome: string; chave: string; total: Prisma.Decimal }>();
  for (const grupo of lado.grupos) {
    for (const linha of grupo.linhas) {
      const atual = somas.get(linha.chave) ?? { nome: linha.nome, chave: linha.chave, total: ZERO };
      atual.total = atual.total.add(linha.total);
      somas.set(linha.chave, atual);
    }
  }
  const maior = [...somas.values()].sort(compararPorTotal)[0];
  return maior ? { nome: maior.nome, total: maior.total.toFixed(2), percentual: percentualDe(maior.total, new Prisma.Decimal(lado.total)) } : null;
}

/** O que o card e a linha da lista mostram: o período resolvido, os totais de cada lado, o saldo, a maior categoria e a miniatura do modelo (do mesmo resultado, sem consulta a mais). */
export function resumoDoResultado(resultado: ResultadoDoRelatorio): ResumoDoRelatorio {
  const doLado = (lado: LadoDoResultado | null) => (lado ? { total: lado.total, quantidade: lado.quantidade, maiorCategoria: maiorCategoriaDoLado(lado) } : null);
  return {
    periodo: resultado.periodo, base: resultado.base, tipo: resultado.tipo, entradas: doLado(resultado.entradas), saidas: doLado(resultado.saidas), saldo: resultado.saldo,
    miniatura: miniaturaDoResultado(resultado),
  };
}

// ---------------------------------------------------------------- lançamentos da linha

/** Uma linha de `relatorio_lancamentos`. */
export type LancamentoDoMotor = {
  id: string;
  tipo: TipoDeLancamento;
  numero: number;
  empresa: CompanyKey;
  descricao: string;
  favorecido: string | null;
  situacao: SituacaoDoRelatorio;
  dia: string;
  vencimento: string;
  liquidadoEm: string | null;
  valor: Prisma.Decimal;
  total: number;
  soma: Prisma.Decimal;
};

export function montarLancamentosDaLinha(linhas: readonly LancamentoDoMotor[]): LancamentosDaLinha {
  const itens = linhas.map<LancamentoDaLinha>((l) => ({
    id: l.id,
    codigo: codigoDoLancamento(l.tipo, l.numero),
    tipo: l.tipo,
    empresa: l.empresa,
    descricao: l.descricao,
    favorecido: l.favorecido,
    situacao: l.situacao,
    dia: l.dia,
    vencimento: l.vencimento,
    liquidadoEm: l.liquidadoEm,
    valor: l.valor.toFixed(2),
  }));
  const primeira = linhas[0];
  return { itens, total: primeira ? primeira.total : 0, soma: (primeira ? primeira.soma : ZERO).toFixed(2) };
}

/**
 * Os lançamentos de um grupo inteiro: as listas das linhas dele reunidas, do mais recente para o mais antigo (o dia na base,
 * depois o número), cortadas em `limite`. `total` e `soma` são os de todas as linhas.
 */
export function montarLancamentosDoGrupo(listas: readonly (readonly LancamentoDoMotor[])[], limite: number): LancamentosDaLinha {
  const ordenadas = listas.flat().sort((a, b) => b.dia.localeCompare(a.dia) || b.numero - a.numero || b.id.localeCompare(a.id));
  const total = listas.reduce((soma, lista) => soma + (lista[0]?.total ?? 0), 0);
  const soma = listas.reduce((acumulado, lista) => acumulado.add(lista[0]?.soma ?? ZERO), ZERO);
  return { itens: montarLancamentosDaLinha(ordenadas.slice(0, limite)).itens, total, soma: soma.toFixed(2) };
}

// ---------------------------------------------------------------- opções dos filtros

export type OpcaoDoMotor = { id: string; nome: string; empresa: CompanyKey | null; total: number };

/** As opções de uma lista: o teto já foi aplicado no banco; `total` é quantos existem. */
export function montarListaDeOpcoes(linhas: readonly OpcaoDoMotor[]): { itens: { id: string; nome: string; empresa: CompanyKey | null }[]; total: number } {
  return { itens: linhas.map(({ id, nome, empresa }) => ({ id, nome, empresa })), total: linhas[0]?.total ?? 0 };
}

/** O plano das opções: pelo código (número a número), a mesma categoria das duas empresas lado a lado. */
export function montarPlanoDeOpcoes(cadastro: readonly CategoriaDoCadastro[]): OpcaoDeCategoria[] {
  return [...cadastro]
    .sort((a, b) => compararCodigos(a.codigo, b.codigo) || a.empresa.localeCompare(b.empresa))
    .map((c) => ({ empresa: c.empresa, codigo: c.codigo, nome: c.nome, tipo: c.tipo, natureza: c.natureza, grupo: { codigo: c.grupoCodigo, nome: c.grupoNome }, ativa: c.ativa }));
}

/** As opções com os projetos e as contas (que levam a empresa); fornecedor e cliente não levam. */
export function montarOpcoes(entrada: {
  plano: readonly CategoriaDoCadastro[];
  fornecedores: readonly OpcaoDoMotor[];
  clientes: readonly OpcaoDoMotor[];
  projetos: readonly OpcaoDoMotor[];
  contas: readonly OpcaoDoMotor[];
}): OpcoesDosRelatorios {
  const semEmpresa = (lista: ReturnType<typeof montarListaDeOpcoes>) => ({ itens: lista.itens.map(({ id, nome }) => ({ id, nome })), total: lista.total });
  const comEmpresa = (lista: ReturnType<typeof montarListaDeOpcoes>) => ({
    itens: lista.itens.flatMap(({ id, nome, empresa }) => (empresa ? [{ id, nome, empresa }] : [])),
    total: lista.total,
  });
  return {
    plano: montarPlanoDeOpcoes(entrada.plano),
    fornecedores: semEmpresa(montarListaDeOpcoes(entrada.fornecedores)),
    clientes: semEmpresa(montarListaDeOpcoes(entrada.clientes)),
    projetos: comEmpresa(montarListaDeOpcoes(entrada.projetos)),
    contas: comEmpresa(montarListaDeOpcoes(entrada.contas)),
  };
}

// ---------------------------------------------------------------- a série por semana (Entradas, 07E)

const MESES_ABREVIADOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
const diaDoInstante = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** A janela da série: o mês na base Competência (que só tem o mês) e quando o período passa de 14 semanas; senão, a semana. */
export function janelaDaSerie(base: BaseDoRelatorio, periodo: { de: string; ate: string }): JanelaDaSerie {
  return base === "competencia" || janelasDoPeriodo(periodo, "semana") > LIMITE_DE_SEMANAS_DA_SERIE ? "mes" : "semana";
}

/** Os parâmetros da série: os mesmos do relatório (base, filtros, lados), agrupados por janela, e a janela escolhida. */
export function parametrosDaSerie(p: ParametrosDoMotor): { parametros: ParametrosDoMotor; janela: JanelaDaSerie } {
  const janela = janelaDaSerie(p.base, p.periodo);
  conferirOsTetosDeJanelas("fluxo", p.periodo, janela);
  return { janela, parametros: { ...p, agrupamento: "periodo", janela } };
}

const numeroDoDia = (dia: string): string => String(Number(dia.slice(8, 10)));
const numeroDoMes = (dia: string): string => String(Number(dia.slice(5, 7)));

/** "1 a 6" na mesma semana de um mês; "30/11 a 6/12" quando atravessa o mês; só o dia se a janela tem um dia. */
export function rotuloDaSemana(inicio: string, fim: string): string {
  if (inicio === fim) return numeroDoDia(inicio);
  if (inicio.slice(0, 7) === fim.slice(0, 7)) return `${numeroDoDia(inicio)} a ${numeroDoDia(fim)}`;
  return `${numeroDoDia(inicio)}/${numeroDoMes(inicio)} a ${numeroDoDia(fim)}/${numeroDoMes(fim)}`;
}

/** As janelas do período, uma a uma e na ordem, cortadas pelo período (a semana ISO começa na segunda). Na Competência, só os meses que entram. */
function janelasDaSerie(p: ParametrosDoMotor, janela: JanelaDaSerie): { chave: string; inicio: string; fim: string; rotulo: string }[] {
  if (p.vazio) return [];
  const { de, ate } = p.periodo;
  const maisDeUmAno = de.slice(0, 4) !== ate.slice(0, 4);
  const lista: { chave: string; inicio: string; fim: string; rotulo: string }[] = [];
  if (janela === "semana") {
    for (let segunda = segundaDaSemana(de); diaDoInstante(segunda) <= ate; segunda += 7 * DIA_EM_MS) {
      const inicio = diaDoInstante(segunda) < de ? de : diaDoInstante(segunda);
      const domingo = diaDoInstante(segunda + 6 * DIA_EM_MS);
      const fim = domingo > ate ? ate : domingo;
      lista.push({ chave: diaDoInstante(segunda), inicio, fim, rotulo: rotuloDaSemana(inicio, fim) });
    }
    return lista;
  }
  const primeiro = p.base === "competencia" ? `${p.mesDe}-01` : `${de.slice(0, 7)}-01`;
  const ultimo = p.base === "competencia" ? `${p.mesAte}-01` : `${ate.slice(0, 7)}-01`;
  for (let mes = primeiro.slice(0, 7); mes <= ultimo.slice(0, 7); mes = proximoMes(mes)) {
    const inicioDoMes = `${mes}-01`;
    const inicio = inicioDoMes < de ? de : inicioDoMes;
    const fimDoMes = ultimoDiaDoMes(mes);
    const fim = fimDoMes > ate ? ate : fimDoMes;
    const abreviado = MESES_ABREVIADOS[Number(mes.slice(5, 7)) - 1] ?? mes;
    lista.push({ chave: inicioDoMes, inicio, fim, rotulo: maisDeUmAno ? `${abreviado}/${mes.slice(2, 4)}` : abreviado });
  }
  return lista;
}

/**
 * A série do relatório: todas as janelas do período (as sem movimento com zero), com o total de cada lado que o relatório lê.
 * `linhas` são as somas do banco agrupadas por janela (`dimChave` = o primeiro dia da janela).
 */
export function montarSerie(parametros: ParametrosDoMotor, janela: JanelaDaSerie, linhas: readonly LinhaDoMotor[]): SerieDoRelatorio {
  const somas = new Map<string, Prisma.Decimal>();
  for (const linha of linhas) {
    if (!linha.dimChave) continue;
    const chave = `${linha.lado}|${linha.dimChave}`;
    somas.set(chave, (somas.get(chave) ?? ZERO).add(linha.total));
  }
  const doLado = (lado: TipoDeLancamento, chave: string): string | null => (parametros.lados.includes(lado) ? (somas.get(`${lado}|${chave}`) ?? ZERO).toFixed(2) : null);
  const pontos: PontoDaSerie[] = janelasDaSerie(parametros, janela).map((j) => ({ ...j, entradas: doLado("entrada", j.chave), saidas: doLado("saida", j.chave) }));
  return { hoje: parametros.hoje, periodo: parametros.periodo, janela, pontos };
}
