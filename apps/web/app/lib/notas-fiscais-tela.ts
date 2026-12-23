import { companyKeys, colunasDaListaDeNotas, situacoesDaListaDeNotas, type ColunaDaListaDeNotas, type CompanyKey, type NotaFiscal, type ResumoDoLadoDasNotas, type SituacaoDaListaDeNotas } from "@plugga/shared";

import { diaCurto } from "./compras.ts";

/**
 * A tela de Notas fiscais do Figma (05A a 05C): o estado que vai no endereço (lado, visão, empresa, mês, situação, busca, ordem e página),
 * a consulta à API, o tamanho da página e os textos do resumo, do título e da seleção. O mesmo link abre a mesma tela.
 *
 * Os lados mudam de nome na tela: Entradas viram "Emitidas" (para clientes) e Saídas viram "Recebidas" (de fornecedores). O tipo da API
 * segue `entrada` e `saida`.
 */

export const ROTA_DAS_NOTAS = "/financeiro/notas-fiscais";

export type LadoDasNotas = "entrada" | "saida";
export const lados: readonly LadoDasNotas[] = ["entrada", "saida"];
export const ROTULO_DO_LADO: Record<LadoDasNotas, { nome: string; para: string; plural: string; singular: string; contraparte: string }> = {
  entrada: { nome: "Emitidas", para: "Para clientes", plural: "emitidas", singular: "emitida", contraparte: "cliente" },
  saida: { nome: "Recebidas", para: "De fornecedores", plural: "recebidas", singular: "recebida", contraparte: "fornecedor" },
};

export const visoesDaTela = ["lista", "cards"] as const;
export type VisaoDaTela = (typeof visoesDaTela)[number];

export type TelaDoNavegador = "desktop" | "celular";
/** Quantas notas cabem por página: a Lista, 8 (6 no celular); os Cards, 6 (3 no celular). */
export const TAMANHO_DA_PAGINA: Record<VisaoDaTela, Record<TelaDoNavegador, number>> = { lista: { desktop: 8, celular: 6 }, cards: { desktop: 6, celular: 3 } };
export const tamanhoDaPagina = (visao: VisaoDaTela, tela: TelaDoNavegador): number => TAMANHO_DA_PAGINA[visao][tela];

/** A largura em que a tela troca do desktop para o celular (a mesma do CSS). */
export const LARGURA_DO_CELULAR = 960;
export const COOKIE_DA_TELA = "plugga-tela-notas";

/** O servidor ainda não sabe a largura: o cookie que a própria tela grava vale mais; senão, a dica do navegador e o User-Agent. */
export function telaDoPedido(cookie: string | undefined, dicaMobile: string | null | undefined, userAgent: string | null | undefined): TelaDoNavegador {
  if (cookie === "celular" || cookie === "desktop") return cookie;
  if (dicaMobile === "?1") return "celular";
  return /Mobi|Android|iPhone|iPod/i.test(userAgent ?? "") ? "celular" : "desktop";
}

export type FiltrosDaTela = {
  lado: LadoDasNotas;
  visao: VisaoDaTela;
  empresa?: CompanyKey;
  /** "AAAA-MM" ou "todos"; sem valor, o mês de hoje. */
  mes?: string;
  situacao: SituacaoDaListaDeNotas;
  busca?: string;
  ordem: ColunaDaListaDeNotas;
  direcao: "asc" | "desc";
  pagina: number;
};

export const ORDEM_PADRAO: ColunaDaListaDeNotas = "emissao";
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MES_TODOS = "todos";
const mesValido = (valor: string | undefined): string | undefined => (valor === MES_TODOS || (valor && MES.test(valor)) ? valor : undefined);

/** Lê o endereço; valor desconhecido cai no padrão em vez de virar erro da API. Os links antigos (`?lado=saidas`) continuam valendo. */
export function lerFiltrosDaTela(p: Record<string, string | undefined>): FiltrosDaTela {
  const lado: LadoDasNotas = ["saida", "saidas", "recebidas"].includes(p.lado ?? "") ? "saida" : "entrada";
  const visao = visoesDaTela.find((v) => v === p.visao) ?? "lista";
  const empresa = companyKeys.find((e) => e === p.empresa);
  const mes = mesValido(p.mes);
  const situacao = situacoesDaListaDeNotas.find((s) => s === p.situacao) ?? "todas";
  const busca = p.busca?.trim().slice(0, 100) || undefined;
  const ordem = colunasDaListaDeNotas.find((o) => o === p.ordem) ?? ORDEM_PADRAO;
  const direcao = p.dir === "asc" || p.dir === "desc" ? p.dir : ordem === ORDEM_PADRAO ? "desc" : "asc";
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(p.pagina ?? "1", 10) || 1));
  return { lado, visao, situacao, ordem, direcao, pagina, ...(empresa ? { empresa } : {}), ...(mes ? { mes } : {}), ...(busca ? { busca } : {}) };
}

/** O endereço da tela. Emitidas, Lista, mês de hoje, "Todas", ordem de sempre e página 1 são o padrão e não aparecem. */
export function hrefDaTela(f: FiltrosDaTela): string {
  const q = new URLSearchParams();
  if (f.lado === "saida") q.set("lado", "recebidas");
  if (f.visao !== "lista") q.set("visao", f.visao);
  if (f.empresa) q.set("empresa", f.empresa);
  if (f.mes) q.set("mes", f.mes);
  if (f.situacao !== "todas") q.set("situacao", f.situacao);
  if (f.busca) q.set("busca", f.busca);
  if (f.ordem !== ORDEM_PADRAO || f.direcao !== "desc") { q.set("ordem", f.ordem); q.set("dir", f.direcao); }
  if (f.pagina > 1) q.set("pagina", String(f.pagina));
  const texto = q.toString();
  return texto ? `${ROTA_DAS_NOTAS}?${texto}` : ROTA_DAS_NOTAS;
}

export const comFiltros = (f: FiltrosDaTela, mudanca: Partial<FiltrosDaTela>): FiltrosDaTela => {
  const novo = { ...f, ...mudanca, pagina: 1 };
  for (const chave of ["empresa", "mes", "busca"] as const) if (!novo[chave]) delete novo[chave];
  return novo;
};

/**
 * Clicar no cabeçalho: ordena do menor ao maior; clicar de novo inverte; mais uma vez volta à ordem de sempre (emissão, da mais recente).
 * A emissão, que já é a ordem de sempre, só alterna entre a mais recente e a mais antiga.
 */
export function comOrdem(f: FiltrosDaTela, coluna: ColunaDaListaDeNotas): FiltrosDaTela {
  const novo: FiltrosDaTela = { ...f, pagina: 1 };
  if (coluna === ORDEM_PADRAO) { novo.ordem = coluna; novo.direcao = f.ordem === coluna && f.direcao === "desc" ? "asc" : "desc"; return novo; }
  if (f.ordem !== coluna) { novo.ordem = coluna; novo.direcao = "asc"; return novo; }
  if (f.direcao === "asc") { novo.direcao = "desc"; return novo; }
  novo.ordem = ORDEM_PADRAO;
  novo.direcao = "desc";
  return novo;
}
/** O Cards/Lista leva o resto do estado e volta à página 1 (o tamanho da página muda). */
export const comVisao = (f: FiltrosDaTela, visao: VisaoDaTela): FiltrosDaTela => ({ ...f, visao, pagina: 1 });

export const temFiltroNaTela = (f: FiltrosDaTela): boolean => Boolean(f.busca || f.empresa || f.situacao !== "todas");
export const semFiltros = (f: FiltrosDaTela): FiltrosDaTela => comFiltros(f, { busca: undefined, empresa: undefined, situacao: "todas" });

// ---------------------------------------------------------------- mês

const NOMES_DOS_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const maiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** O mês que vale: o do endereço ou, sem ele, o de hoje ("2026-12"); "todos" quando a pessoa tirou o recorte. */
export const mesEfetivo = (f: Pick<FiltrosDaTela, "mes">, hoje: string): string => f.mes ?? hoje.slice(0, 7);

/** "2026-12" → "Dezembro de 2026". */
export function rotuloDoMes(mes: string): string {
  if (mes === MES_TODOS) return "Todo o período";
  const [ano, m] = mes.split("-").map(Number) as [number, number];
  return `${maiuscula(NOMES_DOS_MESES[m - 1] ?? "")} de ${ano}`;
}

/** "em dezembro" (o ano só quando não é o de hoje: "em dezembro de 2025"). */
export function fraseDoMes(mes: string, hoje: string): string {
  if (mes === MES_TODOS) return "em todo o período";
  const [ano, m] = mes.split("-").map(Number) as [number, number];
  const nome = NOMES_DOS_MESES[m - 1] ?? "";
  return ano === Number(hoje.slice(0, 4)) ? `em ${nome}` : `em ${nome} de ${ano}`;
}

/** Do primeiro ao último dia do mês (de emissão, inclusive); "todos" não limita. */
export function intervaloDoMes(mes: string): { de?: string; ate?: string } {
  if (mes === MES_TODOS || !MES.test(mes)) return {};
  const [ano, m] = mes.split("-").map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

/** Os meses do seletor: do de hoje para trás (12 meses), mais o que o endereço pediu se for mais antigo, e "Todo o período" no fim. */
export function opcoesDeMes(hoje: string, atual: string, quantos = 12): { valor: string; rotulo: string }[] {
  const [ano, m] = hoje.split("-").map(Number) as [number, number];
  const meses = Array.from({ length: quantos }, (_, i) => {
    const d = new Date(Date.UTC(ano, m - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  if (atual !== MES_TODOS && !meses.includes(atual)) meses.push(atual);
  return [...meses, MES_TODOS].map((valor) => ({ valor, rotulo: rotuloDoMes(valor) }));
}

// ---------------------------------------------------------------- consulta

/** O que a API recebe: o lado, o recorte (empresa e mês), a situação, a busca, a ordem e a página. Valores padrão ficam de fora. */
export function consultaDaTela(f: FiltrosDaTela, hoje: string, tamanho: number): Record<string, string> {
  const c: Record<string, string> = { lado: f.lado, limite: String(tamanho) };
  if (f.empresa) c.empresa = f.empresa;
  const { de, ate } = intervaloDoMes(mesEfetivo(f, hoje));
  if (de && ate) { c.de = de; c.ate = ate; }
  if (f.busca) c.busca = f.busca;
  if (f.situacao !== "todas") c.situacao = f.situacao;
  c.ordenar = f.ordem;
  c.ordem = f.direcao;
  if (f.pagina > 1) c.deslocamento = String((f.pagina - 1) * tamanho);
  return c;
}

// ---------------------------------------------------------------- textos

export const ROTULO_DA_SITUACAO: Record<SituacaoDaListaDeNotas, string> = { todas: "Todas", sem_lancamento: "Sem lançamento", sem_arquivo: "Sem arquivo", canceladas: "Canceladas" };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "18 notas válidas · 3 sem lançamento · 2 sem arquivo", no rodapé do cartão do lado: as canceladas não entram na conta nem na soma. */
export const resumoDoLado = (r: Pick<ResumoDoLadoDasNotas, "quantidade" | "semLancamento" | "semArquivo">): string =>
  `${plural(r.quantidade, "nota válida", "notas válidas")} · ${r.semLancamento} sem lançamento · ${r.semArquivo} sem arquivo`;

/** "18 emitidas", "1 recebida", "Nenhuma emitida"; com canceladas na lista, "370 emitidas · 29 canceladas"; na aba delas, "29 canceladas". */
export const tituloDaLista = (lado: LadoDasNotas, total: number, canceladas = 0, soCanceladas = false): string => {
  if (soCanceladas) return total === 0 ? "Nenhuma cancelada" : plural(total, "cancelada", "canceladas");
  const r = ROTULO_DO_LADO[lado];
  if (total === 0) return `Nenhuma ${r.singular}`;
  const titulo = `${total} ${total === 1 ? r.singular : r.plural}`;
  return canceladas > 0 ? `${titulo} · ${plural(canceladas, "cancelada", "canceladas")}` : titulo;
};

/** Quantas páginas há para `total` notas de `tamanho` por página (no mínimo uma). */
export const totalDePaginas = (total: number, tamanho: number): number => Math.max(1, Math.ceil(total / tamanho));

/** "Mostrando 1–8 de 18" (a faixa da página; vazia, "Mostrando 0 de 0"). */
export function textoMostrando(pagina: number, mostradas: number, total: number, tamanho: number): string {
  if (mostradas === 0) return `Mostrando 0 de ${total}`;
  const inicio = (pagina - 1) * tamanho + 1;
  return `Mostrando ${inicio}–${inicio + mostradas - 1} de ${total}`;
}

/** O dia da emissão na lista ("21 dez") e no card ("21 dez 2026"). */
export const diaDaEmissao = (dia: string): string => diaCurto(dia);
export const diaDaEmissaoComAno = (dia: string): string => `${diaCurto(dia)} ${dia.slice(0, 4)}`;

/** O rótulo do status do lançamento que a nota acompanha: "Pendente", "Recebido", "Pago", "Conciliado" ou "Cancelado". */
export function statusDoLancamentoDaNota(nota: Pick<NotaFiscal, "tipo">, lancamento: NonNullable<NotaFiscal["lancamento"]>): string {
  if (lancamento.cancelado) return "Cancelado";
  if (lancamento.etapa === "conciliada") return "Conciliado";
  if (lancamento.etapa === "paga" || lancamento.etapa === "recebida") return nota.tipo === "saida" ? "Pago" : "Recebido";
  return "Pendente";
}

// ---------------------------------------------------------------- o que se pode fazer com a nota

/** Só a nota emitida, viva e sem lançamento pode ser vinculada, por quem pode corrigi-la. */
export const podeVincular = (n: Pick<NotaFiscal, "tipo" | "estado" | "lancamento" | "pode">): boolean => n.tipo === "entrada" && n.estado === "viva" && n.lancamento === null && n.pode.corrigir;

/** "Anexar" aparece quando falta o arquivo da nota viva e a pessoa pode corrigi-la (a API só deixa a gerência trocar o arquivo). */
export const podeAnexar = (n: Pick<NotaFiscal, "arquivo" | "estado" | "pode">): boolean => n.arquivo === null && n.estado === "viva" && n.pode.corrigir;

export type AcaoDaNota = "ver" | "baixar" | "vincular" | "editar" | "cancelar" | "excluir";

/** O menu "…" da linha, na ordem: só o que a API deixa esta pessoa fazer (`nota.pode`) e o estado da nota permite. */
export function acoesDaNota(n: Pick<NotaFiscal, "tipo" | "estado" | "lancamento" | "arquivo" | "pode">): AcaoDaNota[] {
  const viva = n.estado === "viva";
  return [
    "ver",
    ...(n.arquivo ? ["baixar" as const] : []),
    ...(podeVincular(n) ? ["vincular" as const] : []),
    ...(viva && n.pode.corrigir ? ["editar" as const] : []),
    ...(viva && n.pode.cancelar ? ["cancelar" as const] : []),
    ...(n.pode.excluir ? ["excluir" as const] : []),
  ];
}

// ---------------------------------------------------------------- seleção

/** Soma, em centavos, das notas marcadas que não estão canceladas: a cancelada não entra no total. */
export function somaDaSelecao(notas: readonly Pick<NotaFiscal, "valor" | "estado">[]): number {
  return notas.filter((n) => n.estado !== "cancelada").reduce((s, n) => s + Math.round(Number(n.valor) * 100), 0);
}

/** "3 selecionadas". */
export const contagemDaSelecao = (quantas: number): string => `${quantas} ${quantas === 1 ? "selecionada" : "selecionadas"}`;

/** "R$ 30.860" (centavos só quando existem). */
export function somaEmTexto(centavos: number): string {
  const reais = centavos / 100;
  return `R$ ${reais.toLocaleString("pt-BR", { minimumFractionDigits: centavos % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "3 selecionadas · R$ 30.860". */
export const textoDaSelecao = (quantas: number, centavos: number): string => `${contagemDaSelecao(quantas)} · ${somaEmTexto(centavos)}`;

export const formatosDoLote = ["todos", "pdf", "xml"] as const;
export type FormatoDoLote = (typeof formatosDoLote)[number];
export const ROTULO_DO_FORMATO: Record<FormatoDoLote, string> = { todos: "PDF e XML", pdf: "Só PDF", xml: "Só XML" };

/** As notas marcadas que o .zip deixa de fora: sem arquivo ou com arquivo de outro formato (a API faz o mesmo corte, sem avisar quais). */
export const foraDoZip = (notas: readonly Pick<NotaFiscal, "arquivo">[], formato: FormatoDoLote): number =>
  notas.filter((n) => !n.arquivo || (formato !== "todos" && n.arquivo.formato !== formato)).length;

/** O aviso depois do download: quantos arquivos vieram e, se for o caso, quantas notas ficaram de fora. */
export function avisoDoDownload(marcadas: number, fora: number, formato: FormatoDoLote): string {
  const dentro = marcadas - fora;
  const base = `${plural(dentro, "arquivo baixado", "arquivos baixados")}.`;
  if (fora === 0) return base;
  const motivo = formato === "todos" ? "sem arquivo" : `sem arquivo ${formato === "pdf" ? "PDF" : "XML"}`;
  return `${base} ${plural(fora, "nota ficou de fora", "notas ficaram de fora")} por estar${fora === 1 ? "" : "em"} ${motivo}.`;
}
