import {
  companyKeys,
  statusDosLancamentos,
  ordensDaListaDeLancamentos,
  situacoesDoFiltroFinanceiro,
  type CompanyKey,
  type LancamentoResumo,
  type OrdemDaListaDeLancamentos,
  type SituacaoDoFiltroFinanceiro,
  type StatusDosLancamentos,
} from "@plugga/shared";

import { diaCurto } from "./compras.ts";

/**
 * A tela de Lançamentos do Figma (02A a 02Q): o modelo de filtros que vai no endereço, a leitura dos links antigos, a consulta da API e os
 * textos da lista e do quadro. O mesmo link abre a mesma tela; o Status padrão é "Em aberto".
 */

export const ROTA_DOS_LANCAMENTOS = "/financeiro/lancamentos";

export const visoesDaTela = ["lista", "quadro"] as const;
export type VisaoDaTela = (typeof visoesDaTela)[number];

export type TipoDoFiltro = "saida" | "entrada";

export type FiltrosDaTela = {
  visao: VisaoDaTela;
  /** Só vale na Lista: o Quadro já é a situação. */
  status: StatusDosLancamentos;
  tipo?: TipoDoFiltro;
  empresa?: CompanyKey;
  busca?: string;
  categoriaId?: string;
  projetoId?: string;
  contaCorrenteId?: string;
  responsavelId?: string;
  venceDe?: string;
  venceAte?: string;
  ordem?: OrdemDaListaDeLancamentos;
  direcao: "asc" | "desc";
  pagina: number;
  /** As pernas das transferências (só pelo link): a API as lista por `situacao`. */
  situacao?: Extract<SituacaoDoFiltroFinanceiro, "transferencias">;
};

export const TAMANHO_DA_PAGINA_DA_TELA = 8;
export const STATUS_PADRAO: StatusDosLancamentos = "aberto";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
export const ehUuid = (valor: string | undefined): valor is string => Boolean(valor && UUID.test(valor));
const dia = (valor: string | undefined) => (valor && DIA.test(valor) && !Number.isNaN(Date.parse(`${valor}T12:00:00Z`)) ? valor : undefined);

const somarDias = (d: string, n: number): string => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
/** O último dia do mês de `d` ("2026-12-21" → "2026-12-31"). */
export const fimDoMes = (d: string): string => {
  const [a, m] = d.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(a, m, 0, 12)).toISOString().slice(0, 10);
};

/** Os links antigos (Situação e Vencimento, do tempo dos Cards) viram o modelo novo: Status, Tipo e período. */
function dosLinksAntigos(p: Record<string, string | undefined>, hoje: string): Partial<FiltrosDaTela> {
  const situacao = situacoesDoFiltroFinanceiro.find((s) => s === p.situacao);
  const saida = ["pagar", "pagar-aberto", "pagar-aprovado", "pagar-vencido"];
  const entrada = ["receber", "receber-gerado", "receber-cobranca", "receber-vencido"];
  const novo: Partial<FiltrosDaTela> = {};
  if (situacao === "transferencias") novo.situacao = "transferencias";
  else if (situacao === "cancelado") novo.status = "cancelados";
  else if (situacao === "pagar-aberto") { novo.status = "para_aprovar"; novo.tipo = "saida"; }
  else if (situacao === "vencidos") novo.status = "atraso";
  else if (situacao === "pagar-vencido" || situacao === "receber-vencido") { novo.status = "atraso"; novo.tipo = situacao === "pagar-vencido" ? "saida" : "entrada"; }
  else if (situacao && (saida.includes(situacao) || entrada.includes(situacao))) { novo.status = "aberto"; novo.tipo = saida.includes(situacao) ? "saida" : "entrada"; }
  else if (situacao === "pago") { novo.status = "pagos"; novo.tipo = "saida"; }
  else if (situacao === "recebido") { novo.status = "pagos"; novo.tipo = "entrada"; }
  else if (situacao === "concluido" || situacao === "conciliado") novo.status = "pagos";
  switch (p.vencimento) {
    case "vencidos": novo.status = "atraso"; break;
    case "hoje": novo.venceDe = hoje; novo.venceAte = hoje; break;
    case "7": novo.venceDe = hoje; novo.venceAte = somarDias(hoje, 7); break;
    case "mes": novo.venceAte = fimDoMes(hoje); break;
  }
  return novo;
}

/** Lê os filtros do endereço; valor desconhecido cai no padrão em vez de virar erro da API. */
export function lerFiltrosDaTela(p: Record<string, string | undefined>, hoje: string): FiltrosDaTela {
  const antigos = dosLinksAntigos(p, hoje);
  const visao = visoesDaTela.find((v) => v === p.visao) ?? "lista";
  const status = statusDosLancamentos.find((s) => s === p.status) ?? antigos.status ?? STATUS_PADRAO;
  const tipo = (["saida", "entrada"] as const).find((t) => t === p.tipo) ?? antigos.tipo;
  const empresa = companyKeys.find((e) => e === p.empresa);
  const ordem = ordensDaListaDeLancamentos.find((o) => o === p.ordem);
  const venceDe = dia(p.de) ?? antigos.venceDe;
  const venceAte = dia(p.ate) ?? antigos.venceAte;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(p.pagina ?? "1", 10) || 1));
  const busca = p.busca?.trim().slice(0, 120) || undefined;
  return {
    visao,
    status,
    direcao: p.dir === "desc" ? "desc" : "asc",
    pagina,
    ...(tipo ? { tipo } : {}),
    ...(empresa ? { empresa } : {}),
    ...(busca ? { busca } : {}),
    ...(ehUuid(p.categoria) ? { categoriaId: p.categoria } : {}),
    ...(ehUuid(p.centro) ? { projetoId: p.centro } : {}),
    ...(ehUuid(p.banco) ? { contaCorrenteId: p.banco } : {}),
    ...(ehUuid(p.responsavel) ? { responsavelId: p.responsavel } : {}),
    // O cancelado não vence: a API recusa Cancelados com período (400).
    ...(venceDe && status !== "cancelados" && !(venceAte && venceDe > venceAte) ? { venceDe } : {}),
    ...(venceAte && status !== "cancelados" && !(venceDe && venceDe > venceAte) ? { venceAte } : {}),
    ...(ordem ? { ordem } : {}),
    ...(antigos.situacao && !p.status ? { situacao: antigos.situacao } : {}),
  };
}

/** O endereço da tela. Lista, "Em aberto", página 1 e ordem de sempre são o padrão e não aparecem na URL. */
export function hrefDaTela(f: Partial<FiltrosDaTela>, lancamento?: string | null): string {
  const q = new URLSearchParams();
  if (f.visao && f.visao !== "lista") q.set("visao", f.visao);
  if (f.situacao) q.set("situacao", f.situacao);
  else if (f.status && f.status !== STATUS_PADRAO) q.set("status", f.status);
  if (f.tipo) q.set("tipo", f.tipo);
  if (f.empresa) q.set("empresa", f.empresa);
  if (f.busca) q.set("busca", f.busca);
  if (f.categoriaId) q.set("categoria", f.categoriaId);
  if (f.projetoId) q.set("centro", f.projetoId);
  if (f.contaCorrenteId) q.set("banco", f.contaCorrenteId);
  if (f.responsavelId) q.set("responsavel", f.responsavelId);
  if (f.venceDe) q.set("de", f.venceDe);
  if (f.venceAte) q.set("ate", f.venceAte);
  if (f.ordem) { q.set("ordem", f.ordem); if (f.direcao === "desc") q.set("dir", "desc"); }
  if (f.pagina && f.pagina > 1) q.set("pagina", String(f.pagina));
  if (lancamento) q.set("lancamento", lancamento);
  const texto = q.toString();
  return texto ? `${ROTA_DOS_LANCAMENTOS}?${texto}` : ROTA_DOS_LANCAMENTOS;
}

/** O que o atalho "Abrir os lançamentos" de uma tarefa abre: o que está em aberto da empresa da tarefa (as duas, sem filtro de empresa). */
export function hrefDoAtalhoDeLancamentos(empresaDaTarefa: "plugga" | "waze" | "ambas"): string {
  return hrefDaTela({ status: "aberto", ...(empresaDaTarefa === "ambas" ? {} : { empresa: empresaDaTarefa }) });
}

/** A consulta da API da Lista (com a página) ou do Quadro (sem status, ordem nem página). */
export function consultaDaTela(f: FiltrosDaTela, para: "lista" | "quadro", tamanho = TAMANHO_DA_PAGINA_DA_TELA): Record<string, string> {
  const c: Record<string, string> = {};
  if (f.tipo) c.tipo = f.tipo;
  if (f.empresa) c.empresa = f.empresa;
  if (f.busca) c.busca = f.busca;
  if (f.categoriaId) c.categoriaId = f.categoriaId;
  if (f.projetoId) c.projetoId = f.projetoId;
  if (f.contaCorrenteId) c.contaCorrenteId = f.contaCorrenteId;
  if (f.responsavelId) c.responsavelId = f.responsavelId;
  if (f.venceDe) c.venceDe = f.venceDe;
  if (f.venceAte) c.venceAte = f.venceAte;
  if (para === "quadro") return c;
  if (f.situacao) c.situacao = f.situacao;
  else c.status = f.status;
  if (f.ordem) { c.ordem = f.ordem; c.direcao = f.direcao; }
  c.pagina = String(f.pagina);
  c.tamanho = String(tamanho);
  return c;
}

/** Os filtros avançados ligados (Tipo, Categoria, Centro de custo, Banco, Responsável e o período), sem contar Status, Empresa e busca. */
export const quantosFiltrosAvancados = (f: FiltrosDaTela): number =>
  [f.tipo, f.categoriaId, f.projetoId, f.contaCorrenteId, f.responsavelId, f.venceDe || f.venceAte].filter(Boolean).length;

/** Há algo além da visão, do status padrão e da página? (mostra "Limpar filtros" e muda o texto do vazio) */
export const temFiltroNaTela = (f: FiltrosDaTela): boolean =>
  Boolean(f.status !== STATUS_PADRAO || f.empresa || f.busca || f.situacao || quantosFiltrosAvancados(f) > 0);

/** Limpar tudo menos a visão (o Status volta para "Em aberto"). */
export const semFiltros = (f: FiltrosDaTela): FiltrosDaTela => ({ visao: f.visao, status: STATUS_PADRAO, direcao: "asc", pagina: 1 });

/** Muda um ou mais filtros e volta para a página 1 (a ordem fica). */
export const comFiltros = (f: FiltrosDaTela, parcial: Partial<FiltrosDaTela>): FiltrosDaTela => {
  const novo: FiltrosDaTela = { ...f, ...parcial, pagina: 1 };
  for (const [chave, valor] of Object.entries(parcial)) if (valor === undefined) delete (novo as Record<string, unknown>)[chave];
  if (parcial.status && f.situacao) delete novo.situacao;
  if (novo.status === "cancelados") { delete novo.venceDe; delete novo.venceAte; }
  return novo;
};

/** Sem cabeçalho clicado, o que ainda está em aberto já vem por vencimento crescente: a coluna Vencimento mostra essa ordem. */
export function ordemEfetiva(f: Pick<FiltrosDaTela, "ordem" | "direcao" | "status">): { ordem: OrdemDaListaDeLancamentos | undefined; direcao: "asc" | "desc" } {
  if (f.ordem) return { ordem: f.ordem, direcao: f.direcao };
  const emAberto = f.status === "aberto" || f.status === "para_aprovar" || f.status === "atraso";
  return { ordem: emAberto ? "vencimento" : undefined, direcao: "asc" };
}

/** Clicar no cabeçalho da coluna: a primeira vez ordena de A a Z (ou do menor), a segunda inverte, a terceira volta à ordem de sempre. */
export function comOrdem(f: FiltrosDaTela, coluna: OrdemDaListaDeLancamentos): FiltrosDaTela {
  const novo: FiltrosDaTela = { ...f, pagina: 1 };
  const atual = ordemEfetiva(f);
  if (atual.ordem !== coluna) { novo.ordem = coluna; novo.direcao = "asc"; return novo; }
  if (atual.direcao === "asc") { novo.ordem = coluna; novo.direcao = "desc"; return novo; }
  delete novo.ordem;
  novo.direcao = "asc";
  return novo;
}

// ---------------------------------------------------------------- textos

export const ROTULO_DO_STATUS: Record<StatusDosLancamentos, string> = {
  aberto: "Em aberto",
  para_aprovar: "Para aprovar",
  atraso: "Em atraso",
  pagos: "Pagos",
  cancelados: "Cancelados",
  todos: "Todos",
};

/** As quatro abas do cabeçalho da lista; os outros status ficam nos filtros avançados. */
export const ABAS_DE_STATUS = ["aberto", "atraso", "pagos", "todos"] as const satisfies readonly StatusDosLancamentos[];

/** O total do cabeçalho da lista: "59 em aberto", "1 em atraso", "12 pagos", "8 lançamentos". */
export function totalDaLista(status: StatusDosLancamentos, total: number): string {
  const n = total.toLocaleString("pt-BR");
  switch (status) {
    case "aberto": return `${n} em aberto`;
    case "para_aprovar": return `${n} para aprovar`;
    case "atraso": return `${n} em atraso`;
    case "pagos": return total === 1 ? "1 pago" : `${n} pagos`;
    case "cancelados": return total === 1 ? "1 cancelado" : `${n} cancelados`;
    case "todos": return total === 1 ? "1 lançamento" : `${n} lançamentos`;
  }
}

/** "R$ 359,6 mil": o total curto do cabeçalho e das colunas do quadro (uma casa decimal, de mil em diante). */
export function valorCurtoDaTela(valor: string | number): string {
  const n = Math.abs(typeof valor === "number" ? valor : Number(valor));
  if (!Number.isFinite(n) || n === 0) return "R$ 0";
  const fmt = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  if (n >= 1e6) return `R$ ${fmt(n / 1e6)} mi`;
  if (n >= 1e3) return `R$ ${fmt(n / 1e3)} mil`;
  return `R$ ${Math.round(n).toLocaleString("pt-BR")}`;
}

/** A frase abaixo do total: "R$ 359,6 mil em entradas · R$ 155,7 mil em saídas", sem o lado que não existe. */
export function fraseDosTotais(totais: { entradas: string; saidas: string }): string {
  const partes: string[] = [];
  if (Number(totais.entradas) > 0) partes.push(`${valorCurtoDaTela(totais.entradas)} em entradas`);
  if (Number(totais.saidas) > 0) partes.push(`${valorCurtoDaTela(totais.saidas)} em saídas`);
  return partes.join(" · ");
}

/** O total líquido de uma coluna do quadro com sinal: "+ R$ 252,1 mil", "− R$ 48,2 mil" (entradas menos saídas). */
export function totalDaColuna(c: { totalEntradas: string; totalSaidas: string }): string {
  const liquido = Number(c.totalEntradas) - Number(c.totalSaidas);
  return `${liquido < 0 ? "−" : "+"} ${valorCurtoDaTela(liquido)}`;
}

export const MENOS = "−";

/** O que a linha vale nos totais: o saldo do que está em aberto e o recebido do que quitou (`valorVigente`). */
export const valorDaLinha = (l: Pick<LancamentoResumo, "valor" | "valorVigente">): string => l.valorVigente ?? l.valor;

/** O sinal e o valor da linha: "− R$ 27.350,00" (saída) ou "+ R$ 12.390,00" (entrada). `inteiro` tira os centavos (cards do quadro). */
export function valorComSinal(l: Pick<LancamentoResumo, "tipo" | "valor" | "valorVigente">, inteiro = false): string {
  const n = Number(valorDaLinha(l));
  const texto = n.toLocaleString("pt-BR", { minimumFractionDigits: inteiro ? 0 : 2, maximumFractionDigits: inteiro ? 0 : 2 });
  return `${l.tipo === "saida" ? MENOS : "+"} R$ ${texto}`;
}

// ---------------------------------------------------------------- linha e card

export type TomDoStatus = "atraso" | "pendente" | "aprovar" | "ok" | "neutro";
/** O selo de status da linha: "Em atraso", "Pendente", "Para aprovar", "Pago", "Recebido", "Conciliado" ou "Cancelado". */
export function statusDoLancamento(l: Pick<LancamentoResumo, "tipo" | "etapa" | "cancelado" | "prazo">): { rotulo: string; tom: TomDoStatus } {
  if (l.cancelado) return { rotulo: "Cancelado", tom: "neutro" };
  if (l.etapa === "conciliada") return { rotulo: "Conciliado", tom: "ok" };
  if (l.etapa === "paga") return { rotulo: "Pago", tom: "ok" };
  if (l.etapa === "recebida") return { rotulo: "Recebido", tom: "ok" };
  if (l.prazo?.situacao === "vencido") return { rotulo: "Em atraso", tom: "atraso" };
  if (l.etapa === "aberta") return { rotulo: "Para aprovar", tom: "aprovar" };
  return { rotulo: "Pendente", tom: "pendente" };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** A coluna Vencimento: a data e, embaixo, "há 17 dias", "hoje", "em 7 dias" (ou "paga", "recebida", "cancelada" depois de liquidar). */
export function vencimentoDaLinha(l: Pick<LancamentoResumo, "tipo" | "prazo" | "liquidadoEm" | "vencimento" | "cancelado" | "etapa">): { data: string; relativo: string; tom: "perigo" | null } {
  if (l.cancelado) return { data: diaCurto(l.vencimento), relativo: "cancelado", tom: null };
  if (l.liquidadoEm) return { data: diaCurto(l.liquidadoEm), relativo: l.etapa === "conciliada" ? "conciliado" : l.tipo === "saida" ? "pago" : "recebido", tom: null };
  const data = diaCurto(l.vencimento);
  if (!l.prazo) return { data, relativo: "", tom: null };
  const { dias } = l.prazo;
  if (l.prazo.situacao === "vencido") return { data, relativo: `há ${plural(-dias, "dia", "dias")}`, tom: "perigo" };
  if (l.prazo.situacao === "vence_hoje") return { data, relativo: "hoje", tom: null };
  return { data, relativo: dias === 1 ? "amanhã" : `em ${plural(dias, "dia", "dias")}`, tom: null };
}

/**
 * O título e o apoio da linha e do card: a despesa leva a descrição em cima e o fornecedor embaixo ("Kit solar 8,2 kWp" / "Solarvolt");
 * a receita leva o cliente em cima e a descrição embaixo ("Padaria Pão de Ouro" / "Gestão dez/2026").
 */
export function tituloEApoio(l: Pick<LancamentoResumo, "tipo" | "descricao" | "favorecido" | "competencia">): { titulo: string; apoio: string } {
  if (l.tipo === "saida") return { titulo: l.descricao || l.favorecido.nome, apoio: l.descricao ? l.favorecido.nome : "" };
  const competencia = l.competencia ? `Gestão ${competenciaCurta(l.competencia)}` : "";
  return { titulo: l.favorecido.nome, apoio: l.descricao || competencia };
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-10" → "out/2026". */
function competenciaCurta(competencia: string): string {
  const [ano, mes] = competencia.split("-").map(Number) as [number, number];
  return `${MESES[mes - 1]}/${ano}`;
}

export const primeiroNome = (nome: string): string => nome.trim().split(/\s+/)[0] ?? nome;

/** O primeiro nome de quem responde, ou o traço quando ninguém. */
export const responsavelDaLinha = (l: Pick<LancamentoResumo, "responsavel">): string | null => (l.responsavel ? primeiroNome(l.responsavel.nome) : null);

// ---------------------------------------------------------------- seleção e lote

/** Soma dos valores selecionados em centavos inteiros ("R$ 34.540" no texto do lote). */
export function somaDaSelecao(itens: readonly Pick<LancamentoResumo, "valor" | "valorVigente">[]): number {
  return itens.reduce((s, l) => s + Math.round(Number(valorDaLinha(l)) * 100), 0) / 100;
}

export const textoDaSelecao = (n: number, soma: number): string =>
  `${n} ${n === 1 ? "selecionado" : "selecionados"} · R$ ${soma.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`;

export type AcaoDoLote = "pagar" | "responsavel" | "comprovantes" | "aprovar";

export const pagavelNoLote = (l: Pick<LancamentoResumo, "tipo" | "etapa" | "cancelado" | "pagamentoBloqueado">): boolean =>
  l.tipo === "saida" && l.etapa === "aprovada" && !l.cancelado && !l.pagamentoBloqueado;

/** O que o menu do lote oferece para esta seleção: cada ação diz se vale e, quando não, por quê (a opção fica cinza com o motivo no title). */
export function acoesDoLote(selecao: readonly Pick<LancamentoResumo, "tipo" | "etapa" | "cancelado" | "comprovante" | "anexos" | "pagamentoBloqueado">[], gerente: boolean): { acao: AcaoDoLote; rotulo: string; habilitada: boolean; motivo?: string }[] {
  const saidas = selecao.filter((l) => l.tipo === "saida" && !l.cancelado);
  const aprovadas = saidas.filter(pagavelNoLote);
  const paraAprovar = saidas.filter((l) => l.etapa === "aberta");
  const comComprovante = selecao.filter((l) => l.comprovante || (l.tipo === "saida" ? l.etapa === "paga" || l.etapa === "conciliada" : l.etapa === "recebida" || l.etapa === "conciliada"));
  return [
    { acao: "pagar", rotulo: "Marcar como pago", habilitada: aprovadas.length > 0, ...(aprovadas.length > 0 ? {} : { motivo: saidas.some((l) => l.pagamentoBloqueado) ? "Pedido cancelado sem entrega. Cancele a conta." : "Escolha despesas aprovadas." }) },
    { acao: "responsavel", rotulo: "Mudar responsável", habilitada: selecao.some((l) => !l.cancelado) },
    { acao: "comprovantes", rotulo: "Baixar comprovantes", habilitada: comComprovante.length > 0, ...(comComprovante.length > 0 ? {} : { motivo: "Nenhum item escolhido tem comprovante." }) },
    { acao: "aprovar", rotulo: "Aprovar", habilitada: gerente && paraAprovar.length > 0, ...(!gerente ? { motivo: "Só a Gerente aprova." } : paraAprovar.length > 0 ? {} : { motivo: "Escolha despesas para aprovar." }) },
  ];
}
