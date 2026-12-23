import { companyKeys, type CompanyKey, type ModeloDeRelatorio, type RelatorioSalvoComResumo } from "@plugga/shared";

import { centavosDoDecimalDaApi, primeiroDoParametro, type ParametrosDoEndereco } from "./centro-de-custo.ts";
import { riscosDoResultado, valorDoCentro } from "./centro-de-custo-tela.ts";
import { miniaturaDoContrato, totalDasPartes, type Miniatura } from "./relatorios-miniaturas.ts";
import { empresaUnica, obterModelo, podeMexerNoRelatorio, ROTA_DOS_RELATORIOS } from "./relatorios.ts";

export { fatiaDaPagina, LARGURA_DO_CELULAR, paginaValida, telaDoPedido, textoDoRodape, totalDePaginas, valorDoCentro, type TelaDoNavegador } from "./centro-de-custo-tela.ts";
export { ROTA_DOS_RELATORIOS };

/**
 * A tela de Relatórios do Figma (07A a 07C): o estado que vai no endereço (visão, empresa, busca, ordem, página e o relatório aberto), o recorte da
 * lista (busca e empresa), o tamanho da página e os números que o card e a linha desenham. O mesmo link abre a mesma tela. Dinheiro em centavos
 * (inteiros). Regra pura, sem React.
 */

export const COOKIE_DA_TELA_DOS_RELATORIOS = "plugga-tela-relatorios";
export const ROTA_DOS_MODELOS = "/financeiro/relatorios/modelos";
export const subtituloDaPagina = "Entradas, saídas e resultado do Financeiro.";

// ---------------------------------------------------------------- estado do endereço

export const visoesDosRelatorios = ["cards", "lista"] as const;
export type VisaoDosRelatorios = (typeof visoesDosRelatorios)[number];
export const ROTULO_DA_VISAO: Record<VisaoDosRelatorios, string> = { cards: "Cards", lista: "Lista" };

export const colunasDaLista = ["relatorio", "total"] as const;
export type ColunaDaLista = (typeof colunasDaLista)[number];

export type FiltrosDaTela = {
  visao: VisaoDosRelatorios;
  empresa?: CompanyKey;
  busca?: string;
  pagina: number;
  /** Só a Lista ordena; sem coluna, vale a ordem do servidor (os mais recentes primeiro). */
  ordenar?: ColunaDaLista;
  direcao: "asc" | "desc";
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const ehIdDeRelatorio = (valor: string | null | undefined): valor is string => typeof valor === "string" && UUID.test(valor);

/** Lê o endereço; valor desconhecido cai no padrão. */
export function lerFiltrosDaTela(parametros: ParametrosDoEndereco): FiltrosDaTela {
  const valor = (nome: string) => primeiroDoParametro(parametros[nome]);
  const visao = visoesDosRelatorios.find((v) => v === valor("visao")) ?? "cards";
  const empresa = companyKeys.find((e) => e === valor("empresa"));
  const busca = valor("busca")?.trim().slice(0, 120) || undefined;
  const ordenar = colunasDaLista.find((c) => c === valor("ordenar"));
  const direcao = valor("direcao") === "desc" ? "desc" : "asc";
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(valor("pagina") ?? "1", 10) || 1));
  return { visao, direcao, pagina, ...(empresa ? { empresa } : {}), ...(busca ? { busca } : {}), ...(ordenar ? { ordenar } : {}) };
}

/** O relatório aberto em janela por cima da tela (`?relatorio=<id>`), lido do endereço. */
export const lerRelatorioAberto = (parametros: { get(nome: string): string | null }): string | null => {
  const id = parametros.get("relatorio");
  return ehIdDeRelatorio(id) ? id : null;
};

/** O endereço da tela. Cards, todas as empresas, página 1 e a ordem de sempre são o padrão e não aparecem; `abertoId` leva a janela do relatório. */
export function hrefDaTela(f: FiltrosDaTela, abertoId?: string): string {
  const q = new URLSearchParams();
  if (f.visao !== "cards") q.set("visao", f.visao);
  if (f.empresa) q.set("empresa", f.empresa);
  if (f.busca) q.set("busca", f.busca);
  if (f.visao === "lista" && f.ordenar) { q.set("ordenar", f.ordenar); q.set("direcao", f.direcao); }
  if (f.pagina > 1) q.set("pagina", String(f.pagina));
  if (abertoId) q.set("relatorio", abertoId);
  const texto = q.toString();
  return texto ? `${ROTA_DOS_RELATORIOS}?${texto}` : ROTA_DOS_RELATORIOS;
}

type MudancaDeFiltros = { [K in keyof FiltrosDaTela]?: FiltrosDaTela[K] | undefined };

/** Muda o recorte e volta à página 1 (a página só se mantém quando a mudança é a própria página). */
export function comFiltros(f: FiltrosDaTela, mudanca: MudancaDeFiltros): FiltrosDaTela {
  const novo: Record<string, unknown> = { ...f, pagina: 1, ...mudanca };
  for (const chave of Object.keys(novo)) if (novo[chave] === undefined) delete novo[chave];
  return novo as FiltrosDaTela;
}

export const comVisao = (f: FiltrosDaTela, visao: VisaoDosRelatorios): FiltrosDaTela => comFiltros(f, { visao });

/** Clicar no cabeçalho: do menor ao maior; de novo inverte; mais uma vez volta à ordem de sempre. */
export function comOrdem(f: FiltrosDaTela, coluna: ColunaDaLista): FiltrosDaTela {
  if (f.ordenar !== coluna) return comFiltros(f, { ordenar: coluna, direcao: "asc" });
  if (f.direcao === "asc") return comFiltros(f, { direcao: "desc" });
  return comFiltros(f, { ordenar: undefined, direcao: "asc" });
}

export const temFiltroNaTela = (f: FiltrosDaTela): boolean => Boolean(f.busca || f.empresa);
export const semFiltros = (f: FiltrosDaTela): FiltrosDaTela => comFiltros(f, { busca: undefined, empresa: undefined });

// ---------------------------------------------------------------- páginas

/** Quantos relatórios cabem por página: Cards, 6 (4 no celular); Lista, 8 (6 no celular). */
export const TAMANHO_DA_PAGINA: Record<VisaoDosRelatorios, Record<"desktop" | "celular", number>> = { cards: { desktop: 6, celular: 4 }, lista: { desktop: 8, celular: 6 } };
export const tamanhoDaPagina = (visao: VisaoDosRelatorios, tela: "desktop" | "celular"): number => TAMANHO_DA_PAGINA[visao][tela];

// ---------------------------------------------------------------- textos

export const relatoriosEmTexto = (n: number): string => `${n} ${n === 1 ? "relatório" : "relatórios"}`;
export const contagemDaSelecao = (n: number): string => `${n} ${n === 1 ? "selecionado" : "selecionados"}`;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
const diaEMes = (dia: string) => `${Number(dia.slice(8, 10))} ${MESES[Number(dia.slice(5, 7)) - 1]}`;

/** O período do card, sem o ano quando é o mesmo: "1 a 31 dez", "1 out a 31 dez", "1 dez 2025 a 31 jan 2026". */
export function periodoCurto(de: string, ate: string): string {
  if (de.slice(0, 4) !== ate.slice(0, 4)) return `${diaEMes(de)} ${de.slice(0, 4)} a ${diaEMes(ate)} ${ate.slice(0, 4)}`;
  if (de === ate) return diaEMes(de);
  if (de.slice(0, 7) === ate.slice(0, 7)) return `${Number(de.slice(8, 10))} a ${diaEMes(ate)}`;
  return `${diaEMes(de)} a ${diaEMes(ate)}`;
}

/** "Plugga", "Waze" ou, com as duas (ou sem filtro de empresa), "Plugga e Waze". */
export function empresaDoRelatorio(filtros: { empresa?: readonly CompanyKey[] | undefined }): string {
  const so = empresaUnica(filtros as { empresa?: CompanyKey[] });
  return so === "plugga" ? "Plugga" : so === "waze" ? "Waze" : "Plugga e Waze";
}

/** O relatório entra no filtro de empresa quando a cobre: o que não filtra empresa cobre as duas. */
export const cobreAEmpresa = (filtros: { empresa?: readonly CompanyKey[] | undefined }, empresa: CompanyKey): boolean => !filtros.empresa?.length || filtros.empresa.includes(empresa);

// ---------------------------------------------------------------- o card e a linha

export type TomDoTotal = "positivo" | "negativo" | "neutro";
export type IconeDoTotal = "resultado" | "saidas" | "entradas" | "abertas";

/** O que a linha de baixo do resumo mostra: gasto e recebido com os riscos, ou o maior item com a parte dele. */
export type LinhaDoResumo =
  | { tipo: "lados"; saidas: number; entradas: number }
  | { tipo: "parte"; rotulo: string; parte: number }
  | { tipo: "nenhuma" };

export type CardDoRelatorio = {
  id: string;
  nome: string;
  modelo: ModeloDeRelatorio;
  modeloNome: string;
  autor: string;
  empresa: string;
  periodo: string;
  /** O rótulo e o valor de destaque ("Resultado", "Saídas", "A receber e a pagar"); `null` quando o relatório não tem lado nenhum. */
  rotuloDoTotal: string;
  total: number | null;
  tom: TomDoTotal;
  icone: IconeDoTotal;
  linha: LinhaDoResumo;
  miniatura: Miniatura;
  /** O motivo de o resumo não existir (a API não conseguiu calcular só este relatório). */
  erro: string | null;
};

const MODELOS_EM_RANKING: readonly ModeloDeRelatorio[] = ["impostos", "fornecedor", "cliente", "abertas"];

function totalDoResumo(modelo: ModeloDeRelatorio, e: number | null, s: number | null, saldo: number | null): { rotulo: string; total: number | null; icone: IconeDoTotal } {
  if (e === null && s === null) return { rotulo: "Sem movimento", total: null, icone: "resultado" };
  if (modelo === "abertas") {
    const rotulo = e !== null && s !== null ? "A receber e a pagar" : e !== null ? "A receber" : "A pagar";
    return { rotulo, total: (e ?? 0) + (s ?? 0), icone: "abertas" };
  }
  if (e !== null && s !== null) return { rotulo: "Resultado", total: saldo ?? e - s, icone: "resultado" };
  return e !== null ? { rotulo: "Entradas", total: e, icone: "entradas" } : { rotulo: "Saídas", total: s, icone: "saidas" };
}

function linhaDaMiniatura(m: Miniatura): LinhaDoResumo | null {
  if (m.tipo === "ranking" && m.itens[0]) return { tipo: "parte", rotulo: m.itens[0].nome, parte: m.itens[0].parte };
  if (m.tipo === "anel" && m.partes[0]) {
    const soma = totalDasPartes(m.partes);
    return soma > 0 ? { tipo: "parte", rotulo: m.partes[0].nome, parte: m.partes[0].valor / soma } : null;
  }
  if (m.tipo === "faixas") {
    const soma = m.faixas.reduce((s, f) => s + f.aReceber + f.aPagar, 0);
    const primeira = m.faixas[0];
    return soma > 0 && primeira ? { tipo: "parte", rotulo: "A vencer", parte: (primeira.aReceber + primeira.aPagar) / soma } : null;
  }
  return null;
}

/** O card (e a linha da lista) de um relatório salvo, do contrato da API para o que a tela desenha. */
export function cardDoItem(item: RelatorioSalvoComResumo): CardDoRelatorio {
  const { relatorio, resumo } = item;
  const modelo = obterModelo(relatorio.modelo);
  const base = {
    id: relatorio.id, nome: relatorio.nome, modelo: relatorio.modelo, modeloNome: modelo.nome, autor: relatorio.autor.nome.trim() || "Sem nome",
    empresa: empresaDoRelatorio(relatorio.filtros),
  };
  if (!resumo) {
    return { ...base, periodo: "", rotuloDoTotal: "Resumo indisponível", total: null, tom: "neutro", icone: "resultado", linha: { tipo: "nenhuma" }, miniatura: { tipo: "vazia" },
      erro: item.erro ?? "Não foi possível calcular este relatório." };
  }
  const e = resumo.entradas ? centavosDoDecimalDaApi(resumo.entradas.total) : null;
  const s = resumo.saidas ? centavosDoDecimalDaApi(resumo.saidas.total) : null;
  const saldo = resumo.saldo === null ? null : centavosDoDecimalDaApi(resumo.saldo);
  const { rotulo, total, icone } = totalDoResumo(relatorio.modelo, e, s, saldo);
  const miniatura = miniaturaDoContrato(resumo.miniatura);
  const periodo = relatorio.modelo === "abertas" ? `Até ${diaEMes(resumo.periodo.ate)}` : periodoCurto(resumo.periodo.de, resumo.periodo.ate);

  let linha: LinhaDoResumo | null = null;
  if (MODELOS_EM_RANKING.includes(relatorio.modelo)) linha = linhaDaMiniatura(miniatura);
  if (!linha && e !== null && s !== null) linha = { tipo: "lados", saidas: s, entradas: e };
  if (!linha) {
    const lado = resumo.entradas ?? resumo.saidas;
    const maior = lado?.maiorCategoria;
    linha = maior ? { tipo: "parte", rotulo: maior.nome, parte: Math.min(1, Number(maior.percentual) / 100) } : { tipo: "nenhuma" };
  }
  const tom: TomDoTotal = icone === "resultado" && total !== null ? (total > 0 ? "positivo" : total < 0 ? "negativo" : "neutro") : "neutro";
  return { ...base, periodo, rotuloDoTotal: rotulo, total, tom, icone, linha, miniatura, erro: null };
}

/** Os riscos de uma linha de lados: o que o recebido cobre do gasto, a sobra ou a falta (a mesma regra do Centro de custo). */
export const riscosDosLados = (saidas: number, entradas: number) => riscosDoResultado({ gasto: saidas, recebido: entradas });

/**
 * O tamanho do valor para caber no espaço que o desenho dá (o selo da Lista tem 152 px; o card, a metade da largura): `limites` são os comprimentos de texto até onde
 * cada tamanho serve, do maior para o menor tamanho. "R$ 114.150" cabe inteiro; "− R$ 105.396,65" (com centavos e sinal) encolhe.
 */
export function tamanhoDoValor(texto: string, limites: readonly [number, number]): "normal" | "medio" | "pequeno" {
  return texto.length <= limites[0] ? "normal" : texto.length <= limites[1] ? "medio" : "pequeno";
}

export const textoDoTotal = (total: number | null): string => (total === null ? "—" : valorDoCentro(total));

// ---------------------------------------------------------------- recorte e ordem

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

/** O recorte da tela: a busca olha o nome, o tipo do relatório e o autor; a empresa deixa os que a cobrem. */
export function recortarItens(itens: readonly RelatorioSalvoComResumo[], f: Pick<FiltrosDaTela, "busca" | "empresa">): RelatorioSalvoComResumo[] {
  const termo = f.busca ? normalizar(f.busca) : "";
  return itens.filter(({ relatorio }) => {
    if (f.empresa && !cobreAEmpresa(relatorio.filtros, f.empresa)) return false;
    if (!termo) return true;
    return normalizar(`${relatorio.nome} ${obterModelo(relatorio.modelo).nome} ${relatorio.autor.nome}`).includes(termo);
  });
}

/** Os cards na ordem da coluna (empate pelo nome); sem coluna, a ordem do servidor. Sem total, por último. */
export function ordenarCards(cards: readonly CardDoRelatorio[], ordenar: ColunaDaLista | undefined, direcao: "asc" | "desc"): CardDoRelatorio[] {
  if (!ordenar) return [...cards];
  const sinal = direcao === "asc" ? 1 : -1;
  const porNome = (a: CardDoRelatorio, b: CardDoRelatorio) => a.nome.localeCompare(b.nome, "pt-BR");
  return [...cards].sort((a, b) => {
    if (ordenar === "relatorio") return sinal * porNome(a, b);
    if (a.total === null || b.total === null) return a.total === b.total ? porNome(a, b) : a.total === null ? 1 : -1;
    return sinal * (a.total - b.total) || porNome(a, b);
  });
}

/** Só o autor e a gerência do Financeiro editam e apagam. */
export const podeMexer = podeMexerNoRelatorio;

// ---------------------------------------------------------------- exportar vários

export const formatosDoLote = ["pdf", "csv"] as const;
export type FormatoDoLote = (typeof formatosDoLote)[number];
export const ROTULO_DO_FORMATO_DO_LOTE: Record<FormatoDoLote, string> = { pdf: "PDF", csv: "CSV" };

/** Um nome de arquivo seguro para um relatório: sem barras nem caracteres proibidos, sem repetir os já usados na mesma lista. */
export function nomeDoArquivoDoRelatorio(nome: string, formato: FormatoDoLote, usados: Set<string>): string {
  const limpo = nome.normalize("NFC").replace(/[\\/:*?"<>|]|\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "relatorio";
  let candidato = `${limpo}.${formato}`;
  for (let n = 2; usados.has(candidato.toLocaleLowerCase("pt-BR")); n += 1) candidato = `${limpo} (${n}).${formato}`;
  usados.add(candidato.toLocaleLowerCase("pt-BR"));
  return candidato;
}

export const avisoDaExportacao = (baixados: number, falhas: number, formato: FormatoDoLote): string => {
  const ok = baixados === 1 ? "1 relatório exportado" : `${baixados} relatórios exportados`;
  const em = `em ${ROTULO_DO_FORMATO_DO_LOTE[formato]}`;
  if (!falhas) return `${ok} ${em}.`;
  return baixados ? `${ok} ${em}; ${falhas === 1 ? "1 não pôde" : `${falhas} não puderam`} ser exportado${falhas === 1 ? "" : "s"}.` : "Nenhum relatório pôde ser exportado. Tente de novo.";
};
