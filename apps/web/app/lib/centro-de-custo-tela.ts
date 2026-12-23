import { companyKeys, situacoesDoProjeto, type CompanyKey, type SituacaoDoProjeto, type VencimentoDoCliente } from "@plugga/shared";

import {
  ehIdDeProjeto,
  GRUPO_SEM_CLIENTE,
  primeiroDoParametro,
  ROTA_DO_CENTRO_DE_CUSTO,
  type ListaDeProjetos,
  type ParametrosDoEndereco,
  type Projeto,
  type ResumoDoProjeto,
} from "./centro-de-custo.ts";
import { LARGURA_DO_CELULAR, telaDoPedido, textoMostrando, totalDePaginas, type TelaDoNavegador } from "./notas-fiscais-tela.ts";

/**
 * A tela de Centro de custo do Figma (06A a 06D): o estado que vai no endereço (visão, empresa, situação, busca, ordem da lista, página e o
 * cliente aberto), a consulta à API, o tamanho da página e os números que a tela desenha (faixa do topo, anel do orçamento, riscos do
 * resultado, clientes). O mesmo link abre a mesma tela. Dinheiro em centavos (inteiros), como o resto de `centro-de-custo.ts`.
 */

export { LARGURA_DO_CELULAR, telaDoPedido, textoMostrando, totalDePaginas, type TelaDoNavegador };

export const COOKIE_DA_TELA_DO_CENTRO = "plugga-tela-centro";

// ---------------------------------------------------------------- estado do endereço

export const visoesDoCentro = ["cards", "lista", "clientes"] as const;
export type VisaoDoCentro = (typeof visoesDoCentro)[number];
export const ROTULO_DA_VISAO: Record<VisaoDoCentro, string> = { cards: "Cards", lista: "Lista", clientes: "Por cliente" };

export const colunasDaLista = ["projeto", "gasto", "recebido", "resultado"] as const;
export type ColunaDaLista = (typeof colunasDaLista)[number];

export const ordensDosClientes = ["maior", "menor", "nome"] as const;
export type OrdemDosClientes = (typeof ordensDosClientes)[number];
export const ROTULO_DA_ORDEM_DOS_CLIENTES: Record<OrdemDosClientes, string> = { maior: "Maior resultado", menor: "Menor resultado", nome: "Nome, de A a Z" };

export const abasDoProjeto = ["visao-geral", "entradas", "saidas", "material", "compras"] as const;
export type AbaDoProjeto = (typeof abasDoProjeto)[number];
export const lerAbaDoProjeto = (valor: string | null | undefined): AbaDoProjeto | undefined => abasDoProjeto.find((a) => a === valor);

export type FiltrosDaTela = {
  visao: VisaoDoCentro;
  empresa?: CompanyKey;
  situacao?: SituacaoDoProjeto;
  busca?: string;
  pagina: number;
  /** Só a Lista ordena; sem coluna, vale a ordem do servidor. */
  ordenar?: ColunaDaLista;
  direcao: "asc" | "desc";
  /** O cliente aberto na visão Por cliente (o id, ou "sem-cliente"). */
  cliente?: string;
  ordemDosClientes: OrdemDosClientes;
};

export const ROTULO_DA_SITUACAO_DO_CENTRO: Record<"todos" | SituacaoDoProjeto, string> = { todos: "Todos", em_andamento: "Em andamento", concluido: "Concluídos", nao_iniciado: "Não iniciados" };
export const situacoesDaTela = ["todos", "em_andamento", "concluido", "nao_iniciado"] as const;

export const EMPRESAS_DO_FILTRO = [
  { valor: "todas", rotulo: "Todas as empresas", complemento: "Plugga e Waze" },
  { valor: "plugga", rotulo: "Plugga", complemento: "" },
  { valor: "waze", rotulo: "Waze", complemento: "" },
] as const;
export const ROTULO_CURTO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze" };

export const GRUPO_SEM_CLIENTE_ID = GRUPO_SEM_CLIENTE.id;
export const ehIdDeCliente = (valor: string | undefined): valor is string => valor === GRUPO_SEM_CLIENTE.id || ehIdDeProjeto(valor);

/** Lê o endereço; valor desconhecido cai no padrão em vez de virar erro da API. */
export function lerFiltrosDaTela(parametros: ParametrosDoEndereco): FiltrosDaTela {
  const valor = (nome: string) => primeiroDoParametro(parametros[nome]);
  const visao = visoesDoCentro.find((v) => v === valor("visao")) ?? "cards";
  const empresa = companyKeys.find((e) => e === valor("empresa"));
  const situacao = situacoesDoProjeto.find((s) => s === valor("situacao"));
  const busca = valor("busca")?.trim().slice(0, 120) || undefined;
  const ordenar = colunasDaLista.find((c) => c === valor("ordenar"));
  const direcao = valor("direcao") === "desc" ? "desc" : "asc";
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(valor("pagina") ?? "1", 10) || 1));
  const cliente = ehIdDeCliente(valor("cliente")) ? valor("cliente") : undefined;
  const ordemDosClientes = ordensDosClientes.find((o) => o === valor("ordem")) ?? "maior";
  return {
    visao, direcao, pagina, ordemDosClientes,
    ...(empresa ? { empresa } : {}),
    ...(situacao ? { situacao } : {}),
    ...(busca ? { busca } : {}),
    ...(ordenar ? { ordenar } : {}),
    ...(cliente ? { cliente } : {}),
  };
}

/** O projeto aberto em janela por cima da tela (`?projeto=<id>&aba=<aba>`), lido do endereço. */
export function lerProjetoAberto(parametros: { get(nome: string): string | null }): { projetoId: string; aba: AbaDoProjeto | undefined } | null {
  const id = parametros.get("projeto") ?? undefined;
  if (!ehIdDeProjeto(id)) return null;
  return { projetoId: id, aba: lerAbaDoProjeto(parametros.get("aba")) };
}

/** O endereço da tela. Cards, todas as empresas, página 1 e as ordens de sempre são o padrão e não aparecem; `aberto` leva a janela do projeto. */
export function hrefDaTela(f: FiltrosDaTela, aberto?: { projetoId: string; aba?: AbaDoProjeto | undefined }): string {
  const q = new URLSearchParams();
  if (f.visao !== "cards") q.set("visao", f.visao);
  if (f.empresa) q.set("empresa", f.empresa);
  if (f.situacao) q.set("situacao", f.situacao);
  if (f.busca) q.set("busca", f.busca);
  if (f.visao === "lista" && f.ordenar) { q.set("ordenar", f.ordenar); q.set("direcao", f.direcao); }
  if (f.pagina > 1) q.set("pagina", String(f.pagina));
  if (f.visao === "clientes") {
    if (f.cliente) q.set("cliente", f.cliente);
    if (f.ordemDosClientes !== "maior") q.set("ordem", f.ordemDosClientes);
  }
  if (aberto) { q.set("projeto", aberto.projetoId); if (aberto.aba && aberto.aba !== "visao-geral") q.set("aba", aberto.aba); }
  const texto = q.toString();
  return texto ? `${ROTA_DO_CENTRO_DE_CUSTO}?${texto}` : ROTA_DO_CENTRO_DE_CUSTO;
}

type MudancaDeFiltros = { [K in keyof FiltrosDaTela]?: FiltrosDaTela[K] | undefined };

/** Muda o recorte e volta à página 1 (a página só se mantém quando a mudança é a própria página). */
export function comFiltros(f: FiltrosDaTela, mudanca: MudancaDeFiltros): FiltrosDaTela {
  const novo: Record<string, unknown> = { ...f, pagina: 1, ...mudanca };
  for (const chave of Object.keys(novo)) if (novo[chave] === undefined) delete novo[chave];
  return novo as FiltrosDaTela;
}

/** O Cards/Lista/Por cliente leva o resto do estado e volta à página 1 (o tamanho da página muda). */
export const comVisao = (f: FiltrosDaTela, visao: VisaoDoCentro): FiltrosDaTela => comFiltros(f, { visao });

/** Clicar no cabeçalho: do menor ao maior; de novo inverte; mais uma vez volta à ordem de sempre. */
export function comOrdem(f: FiltrosDaTela, coluna: ColunaDaLista): FiltrosDaTela {
  if (f.ordenar !== coluna) return comFiltros(f, { ordenar: coluna, direcao: "asc" });
  if (f.direcao === "asc") return comFiltros(f, { direcao: "desc" });
  return comFiltros(f, { ordenar: undefined, direcao: "asc" });
}

export const temFiltroNaTela = (f: FiltrosDaTela): boolean => Boolean(f.busca || f.empresa || f.situacao);
export const semFiltros = (f: FiltrosDaTela): FiltrosDaTela => comFiltros(f, { busca: undefined, empresa: undefined, situacao: undefined, cliente: undefined });

/** O que a API recebe: empresa, situação e busca (a visão, a ordem e a página são só da tela). */
export function consultaDaTela(f: FiltrosDaTela): Record<string, string | undefined> {
  return { empresa: f.empresa, situacao: f.situacao, busca: f.busca };
}

// ---------------------------------------------------------------- páginas

/** Quantos projetos cabem por página: Cards, 6 (3 no celular); Lista, 8 (6 no celular). Por cliente não pagina. */
export const TAMANHO_DA_PAGINA: Record<"cards" | "lista", Record<TelaDoNavegador, number>> = { cards: { desktop: 6, celular: 3 }, lista: { desktop: 8, celular: 6 } };
export const tamanhoDaPagina = (visao: VisaoDoCentro, tela: TelaDoNavegador): number => (visao === "clientes" ? Number.MAX_SAFE_INTEGER : TAMANHO_DA_PAGINA[visao][tela]);

/** A página pedida, trazida para dentro do que existe (um link velho, ou o filtro que encolheu a lista). */
export const paginaValida = (pagina: number, total: number, tamanho: number): number => Math.min(Math.max(1, pagina), totalDePaginas(total, tamanho));

export const fatiaDaPagina = <T,>(itens: readonly T[], pagina: number, tamanho: number): T[] => itens.slice((pagina - 1) * tamanho, pagina * tamanho);

/** "Mostrando 1–6 de 8"; quando tudo cabe numa página, "Mostrando 8 de 8". */
export function textoDoRodape(pagina: number, mostradas: number, total: number, tamanho: number): string {
  return total > 0 && mostradas === total ? `Mostrando ${total} de ${total}` : textoMostrando(pagina, mostradas, total, tamanho);
}

// ---------------------------------------------------------------- dinheiro

const NUMERO_INTEIRO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const NUMERO_COM_CENTAVOS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Centavos → "R$ 51.600" (centavos só quando existem: "R$ 1.234,56"); o negativo leva o sinal de menos tipográfico: "− R$ 9.450". */
export function valorDoCentro(centavos: number): string {
  const abs = Math.abs(centavos);
  const texto = `R$ ${abs % 100 === 0 ? NUMERO_INTEIRO.format(abs / 100) : NUMERO_COM_CENTAVOS.format(abs / 100)}`;
  return centavos < 0 ? `− ${texto}` : texto;
}

export const projetosEmTexto = (n: number): string => `${n} ${n === 1 ? "projeto" : "projetos"}`;
export const clientesEmTexto = (n: number): string => `${n} ${n === 1 ? "cliente" : "clientes"}`;

// ---------------------------------------------------------------- ordem da lista

const VALOR_DA_COLUNA: Record<Exclude<ColunaDaLista, "projeto">, (p: Projeto) => number> = {
  gasto: (p) => p.resumo.gasto,
  recebido: (p) => p.resumo.recebido,
  resultado: (p) => p.resumo.resultado,
};

/** Os projetos na ordem da coluna (empate pelo nome); sem coluna, a ordem do servidor. */
export function ordenarProjetos(projetos: readonly Projeto[], ordenar: ColunaDaLista | undefined, direcao: "asc" | "desc"): Projeto[] {
  if (!ordenar) return [...projetos];
  const sinal = direcao === "asc" ? 1 : -1;
  const porNome = (a: Projeto, b: Projeto) => a.nome.localeCompare(b.nome, "pt-BR");
  return [...projetos].sort((a, b) => {
    if (ordenar === "projeto") return sinal * porNome(a, b);
    const f = VALOR_DA_COLUNA[ordenar];
    return sinal * (f(a) - f(b)) || porNome(a, b);
  });
}

// ---------------------------------------------------------------- o projeto na tela

export type IconeDoProjeto = "solar" | "energia" | "eletroposto" | "manutencao" | "predio";

/** O ícone pelo tipo do projeto: energia solar, gestão de energia, eletroposto, operação e manutenção; o resto é um prédio. */
export function iconeDoProjeto(p: Pick<Projeto, "tipo">): IconeDoProjeto {
  const tipo = p.tipo.toLocaleLowerCase("pt-BR");
  if (tipo.includes("solar")) return "solar";
  if (tipo.includes("eletroposto") || tipo.includes("carregador")) return "eletroposto";
  if (tipo.includes("energia")) return "energia";
  if (tipo.includes("manuten")) return "manutencao";
  return "predio";
}

/** Sem recebido nem gasto: o projeto ainda não se mexeu, e a tela mostra "Sem movimento" e "—". */
export const semMovimento = (p: Pick<Projeto, "resumo">): boolean => p.resumo.recebido === 0 && p.resumo.gasto === 0;

export type TomDoResultado = "positivo" | "negativo" | "neutro";
export const tomDoResultado = (centavos: number): TomDoResultado => (centavos > 0 ? "positivo" : centavos < 0 ? "negativo" : "neutro");

/** "Acima do orçamento" só aparece quando o projeto passou do que tinha. */
export const acimaDoOrcamento = (p: Pick<Projeto, "resumo">): boolean => p.resumo.orcamento?.estourou === true;

export type ConsumoDoOrcamento = {
  /** O percentual do servidor (comprometido sobre o orçamento), inteiro, pode passar de 100. */
  percentual: number;
  estourou: boolean;
  orcamento: number;
  /** Larguras do trilho (0 a 100): o que já saiu e o comprometido (o que saiu mais o a pagar). */
  saiu: number;
  comprometido: number;
};

const entre0e100 = (n: number): number => Math.min(100, Math.max(0, Math.round(n * 10) / 10));

/**
 * A barra do card: o trilho é o orçamento; sólido o que já saiu (pago e material), claro o a pagar. Quando passa de 100%, o trilho é o
 * próprio comprometido (a barra cheia, em vermelho) e o que saiu fica proporcional a ele.
 */
export function consumoDoOrcamento(r: ResumoDoProjeto): ConsumoDoOrcamento | null {
  if (!r.orcamento) return null;
  const { valor, percentual, estourou } = r.orcamento;
  const base = Math.max(valor, r.comprometido);
  if (base <= 0) return { percentual, estourou, orcamento: valor, saiu: 0, comprometido: 0 };
  return { percentual, estourou, orcamento: valor, saiu: entre0e100((r.gasto / base) * 100), comprometido: entre0e100((r.comprometido / base) * 100) };
}

/** Os riscos do resultado: de tudo que se mexeu (o maior entre gasto e recebido), quanto o recebido já cobre do gasto, o que sobra e o que falta. */
export type RiscosDoResultado = { coberto: number; sobra: number; falta: number };
export function riscosDoResultado(r: Pick<ResumoDoProjeto, "gasto" | "recebido">): RiscosDoResultado | null {
  const base = Math.max(r.gasto, r.recebido);
  if (base <= 0) return null;
  return {
    coberto: Math.min(r.gasto, r.recebido) / base,
    sobra: Math.max(0, r.recebido - r.gasto) / base,
    falta: Math.max(0, r.gasto - r.recebido) / base,
  };
}

// ---------------------------------------------------------------- faixa do topo

export type AnelDoOrcamento = {
  orcamento: number;
  comprometido: number;
  gasto: number;
  /** O número no centro do anel: o comprometido sobre o orçamento, inteiro. */
  percentual: number;
  /** Os arcos do anel (0 a 100 do círculo): o que saiu e, depois dele, o a pagar. */
  saiu: number;
  aPagar: number;
  projetos: number;
};

export type ResumoDoTopo = {
  resultado: number;
  recebido: number;
  gasto: number;
  projetos: number;
  acima: number;
  /** Larguras das duas barras (0 a 100): a maior é a cheia. */
  larguraDoRecebido: number;
  larguraDoGasto: number;
  anel: AnelDoOrcamento | null;
  /** O servidor tem mais projetos do que mandou: o anel sai só dos que vieram. */
  parcial: boolean;
};

export function anelDoOrcamentoDosProjetos(projetos: readonly Projeto[]): AnelDoOrcamento | null {
  const com = projetos.filter((p) => p.resumo.orcamento !== null);
  const orcamento = com.reduce((s, p) => s + p.resumo.orcamento!.valor, 0);
  if (com.length === 0 || orcamento <= 0) return null;
  const comprometido = com.reduce((s, p) => s + p.resumo.comprometido, 0);
  const gasto = com.reduce((s, p) => s + p.resumo.gasto, 0);
  const saiu = entre0e100((gasto / orcamento) * 100);
  const total = entre0e100((comprometido / orcamento) * 100);
  return { orcamento, comprometido, gasto, percentual: Math.round((comprometido / orcamento) * 100), saiu, aPagar: Math.max(0, Math.round((total - saiu) * 10) / 10), projetos: com.length };
}

export function resumoDoTopo(lista: Pick<ListaDeProjetos, "projetos" | "total" | "totais">): ResumoDoTopo {
  const { totais } = lista;
  const maior = Math.max(totais.recebido, totais.gasto);
  const largura = (v: number) => (maior > 0 ? entre0e100((Math.max(v, 0) / maior) * 100) : 0);
  return {
    resultado: totais.resultado,
    recebido: totais.recebido,
    gasto: totais.gasto,
    projetos: lista.total,
    acima: totais.acimaDoOrcamento,
    larguraDoRecebido: largura(totais.recebido),
    larguraDoGasto: largura(totais.gasto),
    anel: anelDoOrcamentoDosProjetos(lista.projetos),
    parcial: lista.projetos.length < lista.total,
  };
}

export const textoDosProjetosAcima = (n: number): string => `${n} ${n === 1 ? "projeto acima" : "projetos acima"}`;

// ---------------------------------------------------------------- por cliente

export type ClienteDoCentro = {
  id: string;
  nome: string;
  projetos: Projeto[];
  empresas: CompanyKey[];
  recebido: number;
  gasto: number;
  resultado: number;
  semMovimento: boolean;
};

/** Os projetos agrupados por cliente, na ordem pedida; os sem cliente (os internos) vão para "Sem cliente", sempre por último. */
export function clientesDoCentro(projetos: readonly Projeto[], ordem: OrdemDosClientes): ClienteDoCentro[] {
  const grupos = new Map<string, ClienteDoCentro>();
  for (const p of projetos) {
    const cliente = p.cliente ?? GRUPO_SEM_CLIENTE;
    const g = grupos.get(cliente.id) ?? { id: cliente.id, nome: cliente.nome, projetos: [], empresas: [], recebido: 0, gasto: 0, resultado: 0, semMovimento: true };
    g.projetos.push(p);
    if (!g.empresas.includes(p.empresa)) g.empresas.push(p.empresa);
    g.recebido += p.resumo.recebido;
    g.gasto += p.resumo.gasto;
    g.resultado += p.resumo.resultado;
    g.semMovimento &&= semMovimento(p);
    grupos.set(cliente.id, g);
  }
  const ultimo = (g: ClienteDoCentro) => (g.id === GRUPO_SEM_CLIENTE.id ? 1 : 0);
  const porNome = (a: ClienteDoCentro, b: ClienteDoCentro) => a.nome.localeCompare(b.nome, "pt-BR");
  const criterio: Record<OrdemDosClientes, (a: ClienteDoCentro, b: ClienteDoCentro) => number> = {
    maior: (a, b) => b.resultado - a.resultado || porNome(a, b),
    menor: (a, b) => a.resultado - b.resultado || porNome(a, b),
    nome: porNome,
  };
  return [...grupos.values()].sort((a, b) => ultimo(a) - ultimo(b) || criterio[ordem](a, b));
}

/** O cliente aberto: o do endereço se ainda existe; senão (só no desktop) o primeiro da ordem. */
export function clienteAberto(clientes: readonly ClienteDoCentro[], id: string | undefined, primeiroPorPadrao: boolean): ClienteDoCentro | null {
  return clientes.find((c) => c.id === id) ?? (primeiroPorPadrao ? (clientes[0] ?? null) : null);
}

// ---------------------------------------------------------------- vencimentos do cliente

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-12-05" → "05 dez": o dia com dois dígitos e o mês curto, como o Figma. */
export function diaDoVencimento(dia: string): string {
  const [, mes, d] = dia.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${String(d).padStart(2, "0")} ${MESES_CURTOS[mes - 1]}`;
}

export type VencimentoNaTela = { id: string; tipo: "entrada" | "saida"; descricao: string; projetoNome: string; dia: string; valor: number };

export function vencimentoNaTela(v: VencimentoDoCliente): VencimentoNaTela {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v.valor);
  const valor = m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : 0;
  return { id: v.id, tipo: v.tipo, descricao: v.descricao, projetoNome: v.projetoNome, dia: diaDoVencimento(v.vencimento), valor };
}

// ---------------------------------------------------------------- seleção e exportação

export const formatosDoResumo = ["pdf", "csv"] as const;
export type FormatoDoResumo = (typeof formatosDoResumo)[number];
export const ROTULO_DO_FORMATO_DO_RESUMO: Record<FormatoDoResumo, string> = { pdf: "PDF", csv: "CSV" };

/** "3 selecionados" (o selo da barra é neutro: vale para projetos e para clientes). */
export const contagemDaSelecao = (quantos: number): string => `${quantos} ${quantos === 1 ? "selecionado" : "selecionados"}`;

/** A soma dos resultados dos projetos marcados ("R$ 117.100"). */
export const somaDoResultado = (projetos: readonly Pick<Projeto, "resumo">[]): number => projetos.reduce((s, p) => s + p.resumo.resultado, 0);

export const textoDaSelecao = (quantos: number, centavos: number): string => `${contagemDaSelecao(quantos)} · ${valorDoCentro(centavos)}`;

/** Os projetos que a seleção leva à exportação: na Lista e nos Cards, os marcados; no Por cliente, todos os projetos dos clientes marcados. */
export function projetosDaSelecao(visao: VisaoDoCentro, marcados: readonly string[], projetos: readonly Projeto[]): Projeto[] {
  if (visao === "clientes") return projetos.filter((p) => marcados.includes((p.cliente ?? GRUPO_SEM_CLIENTE).id));
  return projetos.filter((p) => marcados.includes(p.id));
}

/** O nome que o servidor deu ao arquivo (`Content-Disposition`); sem ele, o padrão. */
export function nomeDoArquivoBaixado(cabecalho: string | null, padrao: string): string {
  const nome = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cabecalho ?? "")?.[1];
  try { return nome ? decodeURIComponent(nome) : padrao; } catch { return padrao; }
}

export const nomeDoResumoPadrao = (formato: FormatoDoResumo): string => `centro-de-custo.${formato}`;

/** O aviso depois de baixar o resumo. */
export const avisoDaExportacao = (projetos: number, formato: FormatoDoResumo): string =>
  `Resumo de ${projetosEmTexto(projetos)} exportado em ${ROTULO_DO_FORMATO_DO_RESUMO[formato]}.`;

// ---------------------------------------------------------------- textos

export const subtituloDaPagina = "O que entrou e saiu de cada projeto.";
export const rotuloDoProjeto = (p: Pick<Projeto, "nome" | "cliente">): string => (p.cliente ? `${p.nome}, de ${p.cliente.nome}` : p.nome);
