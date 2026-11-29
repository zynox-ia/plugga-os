import type { CategoriaFinanceira, CompanyKey } from "@plugga/shared";

import { diaLegivel, periodoDoAtalho, type AtalhoDoPeriodo } from "./relatorios-do-financeiro.ts";

/** A categoria do cadastro do Financeiro (`GET /financeiro/opcoes`): a árvore do plano de contas vem dela, nunca do código. */
export type CategoriaDoPlano = Pick<CategoriaFinanceira, "empresa" | "codigo" | "nome" | "tipo" | "natureza" | "grupo" | "ativa">;

export const rotulosDosFiltros = {
  empresa: "Empresa",
  base: "Base de data",
  grupo: "Grupo de categorias",
  categoria: "Categoria",
  cliente: "Cliente",
  fornecedor: "Fornecedor",
  projeto: "Projeto",
  conta: "Conta corrente",
  situacao: "Situação",
  tipo: "Tipo de conta",
  granularidade: "Agrupar por",
} as const;

type Campo = keyof typeof rotulosDosFiltros;
export type Atalho = AtalhoDoPeriodo | "trimestre" | "personalizado";
export type Filtros = Partial<Record<Campo, string>> & { de: string; ate: string; agrupamento?: string };
export type Modelo = "categorias" | "impostos" | "fornecedor" | "cliente" | "projeto" | "fluxo" | "abertas" | "comparativo";

export const modelos: readonly { id: Modelo; nome: string; descricao: string; campos: readonly Campo[] }[] = [
  { id: "categorias", nome: "Entradas e saídas por categoria", descricao: "Abra os grupos e veja o que compõe cada categoria.", campos: ["base", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta", "situacao"] },
  { id: "impostos", nome: "Impostos por modalidade", descricao: "Confira quanto foi pago de ICMS, ISS e outros tributos.", campos: ["categoria", "fornecedor", "projeto", "conta"] },
  { id: "fornecedor", nome: "Saídas por fornecedor", descricao: "Veja os gastos com cada fornecedor e suas categorias.", campos: ["base", "fornecedor", "grupo", "categoria", "projeto", "conta", "situacao"] },
  { id: "cliente", nome: "Entradas por cliente", descricao: "Veja as receitas de cada cliente por categoria.", campos: ["base", "cliente", "grupo", "categoria", "projeto", "conta", "situacao"] },
  { id: "projeto", nome: "Por projeto", descricao: "Confira receitas, despesas e resultado por centro de custo.", campos: ["base", "projeto", "grupo", "categoria", "situacao"] },
  { id: "fluxo", nome: "Fluxo de caixa realizado", descricao: "Acompanhe recebimentos e pagamentos por dia, semana ou mês.", campos: ["granularidade", "conta", "grupo", "categoria"] },
  { id: "abertas", nome: "Contas em aberto e vencidas", descricao: "Acompanhe contas a pagar e a receber por faixa de atraso.", campos: ["tipo", "situacao", "cliente", "fornecedor", "projeto"] },
  { id: "comparativo", nome: "Comparativo mês a mês", descricao: "Compare entradas, saídas e resultado ao longo dos meses.", campos: ["base", "grupo", "categoria", "projeto", "conta", "situacao"] },
];

export const obterModelo = (id: Modelo) => modelos.find((modelo) => modelo.id === id)!;
export const rotulosDasBases: Record<string, string> = { realizado: "Pago ou recebido", vencimento: "Vencimento", competencia: "Competência" };
export const rotulosDasSituacoes: Record<string, string> = { realizada: "Pago ou recebido", aberta: "Em aberto", vencida: "Vencida" };
export const rotulosDosTipos: Record<string, string> = { entrada: "A receber", saida: "A pagar" };
export const rotulosDaGranularidade: Record<string, string> = { dia: "Dia", semana: "Semana", mes: "Mês" };
export const rotulosDosAgrupamentos = {
  categorias: "Grupo e categoria", fornecedor: "Fornecedor", cliente: "Cliente",
  projeto: "Projeto", periodo: "Período", atraso: "Faixa de atraso",
};
export type Agrupamento = keyof typeof rotulosDosAgrupamentos;
const agrupamentosDosModelos: Record<Modelo, Agrupamento> = {
  categorias: "categorias", impostos: "categorias", fornecedor: "fornecedor", cliente: "cliente",
  projeto: "projeto", fluxo: "periodo", abertas: "atraso", comparativo: "periodo",
};

export function agrupamentoDoRelatorio(modelo: Modelo, filtros: Filtros): Agrupamento {
  const { agrupamento } = filtros;
  return agrupamento && Object.hasOwn(rotulosDosAgrupamentos, agrupamento)
    ? agrupamento as Agrupamento : agrupamentosDosModelos[modelo];
}

export function tipoDoRelatorio(modelo: Modelo, filtros: Filtros) {
  if (modelo === "impostos" || modelo === "fornecedor") return "saida";
  if (modelo === "cliente") return "entrada";
  return filtros.tipo ?? "";
}

export function baseDoRelatorio(modelo: Modelo, filtros: Filtros) {
  return modelo === "abertas" ? "vencimento" : filtros.base ?? "realizado";
}

export type Lancamento = {
  id: string; descricao: string; tipo: "entrada" | "saida"; valor: number;
  empresa: CompanyKey; grupo: string; codigoDoGrupo: string; categoria: string; codigoDaCategoria: string;
  natureza: CategoriaFinanceira["natureza"]; cliente?: string; fornecedor?: string;
  projeto?: string; conta?: string; realizado?: string; vencimento: string; competencia: string;
};

export type RelatorioSalvo = { id: string; nome: string; modelo: Modelo; filtros: Filtros; geradoEm: string };
export type Linha = { nome: string; codigo: string; natureza: Lancamento["natureza"]; total: number; lancamentos: Lancamento[] };
type Grupo = { nome: string; primeiroDia: string; total: number; linhas: Linha[] };
type Secao = { total: number; grupos: Grupo[] };

const data = (dia: string) => new Date(`${dia}T00:00:00Z`);
const iso = (valor: Date) => valor.toISOString().slice(0, 10);
const mesLegivel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** O mesmo sinal do Centro de custo: "− R$ 9.619,60". */
export function reais(centavos: number) {
  const texto = moeda.format(Math.abs(centavos) / 100);
  return centavos < 0 ? `− ${texto}` : texto;
}

const mesCurto = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });
const curto = (dia: string) => `${Number(dia.slice(8, 10))} ${mesCurto.format(data(dia)).replace(".", "")}`;
const ultimoDia = (dia: string) => iso(new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 0)));

/** O período para ler de relance: "Novembro de 2026", "Ano de 2026", "3 a 17 nov 2026" ou "1 out a 30 nov 2026". */
export function periodoLegivel(de: string, ate: string) {
  if (de.slice(5) === "01-01" && ate === `${de.slice(0, 4)}-12-31`) return `Ano de ${de.slice(0, 4)}`;
  const mesmoMes = de.slice(0, 7) === ate.slice(0, 7);
  if (mesmoMes && de.endsWith("-01") && ate === ultimoDia(de)) return rotuloDaJanela(de, "mes");
  if (de === ate) return `${curto(de)} ${de.slice(0, 4)}`;
  if (mesmoMes) return `${Number(de.slice(8, 10))} a ${curto(ate)} ${ate.slice(0, 4)}`;
  return de.slice(0, 4) === ate.slice(0, 4) ? `${curto(de)} a ${curto(ate)} ${ate.slice(0, 4)}` : `${curto(de)} ${de.slice(0, 4)} a ${curto(ate)} ${ate.slice(0, 4)}`;
}

export function periodoDoModelo(atalho: Exclude<Atalho, "personalizado">, hoje: string) {
  if (atalho !== "trimestre") return periodoDoAtalho(atalho, hoje);
  const atual = data(hoje);
  const ano = atual.getUTCFullYear();
  const inicio = Math.floor(atual.getUTCMonth() / 3) * 3;
  return { de: iso(new Date(Date.UTC(ano, inicio, 1))), ate: iso(new Date(Date.UTC(ano, inicio + 3, 0))) };
}

export function filtrosIniciais(modelo: Modelo, hoje: string): Filtros {
  const atual = periodoDoModelo("mes", hoje);
  if (modelo === "abertas") return periodoDoModelo("trimestre", hoje);
  if (modelo === "comparativo") return { ...atual, de: periodoDoModelo("anterior", hoje).de };
  return modelo === "fluxo" ? { ...atual, granularidade: "mes" } : atual;
}

export function diaNaBase(item: Lancamento, modelo: Modelo, filtros: Filtros) {
  if (modelo === "abertas" || filtros.base === "vencimento") return item.vencimento;
  return filtros.base === "competencia" ? item.competencia : item.realizado;
}

export function situacaoDoLancamento(item: Lancamento, hoje: string) {
  if (item.realizado) return "realizada";
  return item.vencimento < hoje ? "vencida" : "aberta";
}

export function lancamentosDoModelo(modelo: Modelo, itens: readonly Lancamento[]) {
  const aceita = {
    categorias: () => true,
    impostos: (item: Lancamento) => item.tipo === "saida" && item.natureza === "imposto" && Boolean(item.realizado),
    fornecedor: (item: Lancamento) => item.tipo === "saida",
    cliente: (item: Lancamento) => item.tipo === "entrada",
    projeto: (item: Lancamento) => Boolean(item.projeto),
    fluxo: (item: Lancamento) => Boolean(item.realizado),
    abertas: (item: Lancamento) => !item.realizado,
    comparativo: () => true,
  };
  return itens.filter(aceita[modelo]);
}

function faixaDeAtraso(vencimento: string, hoje: string) {
  const dias = (data(hoje).getTime() - data(vencimento).getTime()) / 86_400_000;
  if (dias <= 0) return "A vencer";
  if (dias <= 30) return "1 a 30 dias de atraso";
  if (dias <= 60) return "31 a 60 dias de atraso";
  return "Mais de 60 dias de atraso";
}

function rotuloDaJanela(dia: string, granularidade: string) {
  if (granularidade === "dia") return diaLegivel(dia);
  const inicio = data(dia);
  if (granularidade === "semana") {
    inicio.setUTCDate(inicio.getUTCDate() - (inicio.getUTCDay() + 6) % 7);
    return `Semana de ${diaLegivel(iso(inicio))}`;
  }
  const mes = mesLegivel.format(inicio);
  return mes.charAt(0).toUpperCase() + mes.slice(1);
}

function agrupar(itens: Lancamento[], modelo: Modelo, filtros: Filtros, hoje: string): Secao {
  const grupos = new Map<string, Grupo>();
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const dimensoes = {
    fornecedor: (item: Lancamento) => item.fornecedor ?? "Sem fornecedor",
    cliente: (item: Lancamento) => item.cliente ?? "Sem cliente",
    projeto: (item: Lancamento) => item.projeto ?? "Sem projeto",
    atraso: (item: Lancamento) => faixaDeAtraso(item.vencimento, hoje),
    periodo: (item: Lancamento) => rotuloDaJanela(diaNaBase(item, modelo, filtros)!, filtros.granularidade ?? "mes"),
    categorias: (item: Lancamento) => item.grupo,
  };
  let total = 0;
  for (const item of itens) {
    const nome = dimensoes[agrupamento](item);
    const grupo = grupos.get(nome) ?? { nome, primeiroDia: diaNaBase(item, modelo, filtros)!, total: 0, linhas: [] };
    let linha = grupo.linhas.find((linha) => linha.nome === item.categoria);
    if (!linha) {
      linha = { nome: item.categoria, codigo: item.codigoDaCategoria, natureza: item.natureza, total: 0, lancamentos: [] };
      grupo.linhas.push(linha);
    }
    linha.lancamentos.push(item);
    linha.total += item.valor;
    grupo.total += item.valor;
    total += item.valor;
    grupos.set(nome, grupo);
  }
  for (const grupo of grupos.values()) grupo.linhas.sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"));
  const lista = [...grupos.values()];
  if (agrupamento !== "periodo") lista.sort((a, b) => b.total - a.total);
  return { total, grupos: lista };
}

export function gerarRelatorio(modelo: Modelo, filtros: Filtros, lancamentos: readonly Lancamento[], hoje: string) {
  const campos = ["empresa", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta", "situacao"] as const;
  const tipo = tipoDoRelatorio(modelo, filtros);
  const itens = lancamentosDoModelo(modelo, lancamentos).filter((item) => {
    const dia = diaNaBase(item, modelo, filtros);
    if (!dia || dia < filtros.de || dia > filtros.ate || (tipo && item.tipo !== tipo)) return false;
    return campos.every((campo) => {
      if (!filtros[campo]) return true;
      if (campo === "situacao") return situacaoDoLancamento(item, hoje) === filtros.situacao;
      return item[campo] === filtros[campo];
    });
  }).sort((a, b) => diaNaBase(a, modelo, filtros)!.localeCompare(diaNaBase(b, modelo, filtros)!));
  const entradas = agrupar(itens.filter(({ tipo }) => tipo === "entrada"), modelo, filtros, hoje);
  const saidas = agrupar(itens.filter(({ tipo }) => tipo === "saida"), modelo, filtros, hoje);
  return { entradas, saidas, saldo: entradas.total - saidas.total };
}

export type NoDaCategoria = { codigo: string; nome: string; natureza: Lancamento["natureza"]; total: number; lancamentos: Lancamento[] };
export type NoDoGrupo = { codigo: string; nome: string; total: number; categorias: NoDaCategoria[] };
export type LadoDoPlano = { total: number; grupos: NoDoGrupo[] };

const porCodigo = (a: { codigo: string }, b: { codigo: string }) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true });

/**
 * A árvore do plano de contas inteira (receitas e despesas), com o total de cada grupo e categoria no recorte do
 * relatório. As categorias vêm do cadastro; as duas empresas compartilham o código, então a mesma categoria das
 * duas soma junta. Categoria ativa sem movimento aparece zerada; a inativa só aparece se tiver movimento.
 */
export function planoDeContas(categorias: readonly CategoriaDoPlano[], itens: readonly Lancamento[], empresa?: string) {
  const lados = { receita: new Map<string, NoDoGrupo>(), despesa: new Map<string, NoDoGrupo>() };
  function no(tipo: CategoriaDoPlano["tipo"], grupo: { codigo: string; nome: string }, categoria: Pick<NoDaCategoria, "codigo" | "nome" | "natureza">) {
    const doGrupo = lados[tipo].get(grupo.codigo) ?? { ...grupo, total: 0, categorias: [] };
    lados[tipo].set(grupo.codigo, doGrupo);
    let daCategoria = doGrupo.categorias.find(({ codigo }) => codigo === categoria.codigo);
    if (!daCategoria) doGrupo.categorias.push(daCategoria = { ...categoria, total: 0, lancamentos: [] });
    return { doGrupo, daCategoria };
  }
  for (const c of categorias) {
    if (c.ativa && (!empresa || c.empresa === empresa)) no(c.tipo, c.grupo, { codigo: c.codigo, nome: c.nome, natureza: c.natureza });
  }
  for (const item of itens) {
    const { doGrupo, daCategoria } = no(item.tipo === "entrada" ? "receita" : "despesa", { codigo: item.codigoDoGrupo, nome: item.grupo },
      { codigo: item.codigoDaCategoria, nome: item.categoria, natureza: item.natureza });
    daCategoria.lancamentos.push(item);
    daCategoria.total += item.valor;
    doGrupo.total += item.valor;
  }
  const lado = (mapa: Map<string, NoDoGrupo>): LadoDoPlano => {
    const grupos = [...mapa.values()].sort(porCodigo);
    for (const grupo of grupos) grupo.categorias.sort(porCodigo);
    return { total: grupos.reduce((soma, grupo) => soma + grupo.total, 0), grupos };
  };
  return { entradas: lado(lados.receita), saidas: lado(lados.despesa) };
}
