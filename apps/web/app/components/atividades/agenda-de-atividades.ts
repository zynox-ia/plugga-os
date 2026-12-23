import type { Activity, ActivityType, Deal } from "@plugga/shared";

import { formatadorNoFuso, instanteNoFuso } from "../../lib/fuso.ts";
import { filtrarOpcoes } from "../../lib/menu-com-busca.ts";

/**
 * Regras puras da tela Atividades (Figma 10A–10J): estado exibido, rótulos,
 * formatação no fuso da pessoa, filtros no cliente e agrupamento por mês.
 * Nada aqui inventa dado: tudo vem do que a API de atividades já devolve.
 */

export type EstadoDaAtividade = "pendente" | "atrasada" | "concluida" | "cancelada";
export type TipoDoFiltro = ActivityType | "todos";
export type SegmentoDaAgenda = "todas" | "proximas" | "pendentes" | "atrasadas";
export type PeriodoDaAgenda = "todos" | "hoje" | "7dias" | "30dias";
export type VisaoDaAgenda = "agenda" | "calendario";

export const TIPOS_DA_AGENDA: Record<ActivityType, string> = {
  task: "Tarefa interna", call: "Ligação", meeting: "Reunião", visit: "Visita", email: "E-mail", whatsapp: "WhatsApp", internal_task: "Tarefa interna",
};
/** Tipos do Figma (10A/10C), na ordem do desenho. */
export const TIPOS_DO_FIGMA: { valor: Exclude<TipoDoFiltro, "todos">; rotulo: string }[] = [
  { valor: "visit", rotulo: "Visita" }, { valor: "call", rotulo: "Ligação" }, { valor: "meeting", rotulo: "Reunião" },
  { valor: "email", rotulo: "E-mail" }, { valor: "whatsapp", rotulo: "WhatsApp" }, { valor: "internal_task", rotulo: "Tarefa interna" },
];
export const ROTULO_DO_ESTADO: Record<EstadoDaAtividade, string> = { pendente: "Pendente", atrasada: "Atrasada", concluida: "Concluída", cancelada: "Cancelada" };
export const ROTULO_DO_PERIODO: Record<PeriodoDaAgenda, string> = { todos: "Todo o período", hoje: "Hoje", "7dias": "Próximos 7 dias", "30dias": "Últimos 30 dias" };

export type FiltrosDaAgenda = {
  busca: string;
  segmento: SegmentoDaAgenda;
  responsavelId: string;
  tipo: TipoDoFiltro;
  periodo: PeriodoDaAgenda;
  estado: EstadoDaAtividade | "todos";
};

export const FILTROS_INICIAIS: FiltrosDaAgenda = { busca: "", segmento: "todas", responsavelId: "todos", tipo: "todos", periodo: "todos", estado: "todos" };

export function estadoDaAtividade(atividade: Activity, agora: Date): EstadoDaAtividade {
  if (atividade.currentRound.status === "done") return "concluida";
  if (atividade.currentRound.status === "cancelled") return "cancelada";
  // Sem prazo a atividade nunca fica atrasada.
  const prazo = atividade.currentRound.dueAt;
  return prazo !== null && new Date(prazo).getTime() < agora.getTime() ? "atrasada" : "pendente";
}

export function normalizarTexto(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_LONGOS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

export type PartesDoInstante = { ano: number; mes: number; dia: number; hora: number; minuto: number; semana: number };

const formatadorDePartes = formatadorNoFuso("en-US", {
  year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23",
});
const SEMANA: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Ano, mês (1–12), dia, hora, minuto e dia da semana (0 = domingo) do instante, no fuso da pessoa. */
export function partesDoInstante(instante: string | Date): PartesDoInstante {
  const data = typeof instante === "string" ? new Date(instante) : instante;
  const partes = formatadorDePartes.formatToParts(data);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value ?? "0";
  return { ano: Number(valor("year")), mes: Number(valor("month")), dia: Number(valor("day")), hora: Number(valor("hour")), minuto: Number(valor("minute")), semana: SEMANA[valor("weekday")] ?? 0 };
}

const dois = (numero: number) => String(numero).padStart(2, "0");
export const horaDoInstante = (instante: string | Date): string => { const p = partesDoInstante(instante); return `${dois(p.hora)}:${dois(p.minuto)}`; };
export const diaMesDoInstante = (instante: string | Date): string => { const p = partesDoInstante(instante); return `${dois(p.dia)} ${MESES_CURTOS[p.mes - 1]}`; };
/** "18 dez · 10:00" */
export const prazoCurto = (instante: string | Date): string => `${diaMesDoInstante(instante).replace(/^0/, "")} · ${horaDoInstante(instante)}`;
/** "18 dez 2026 · 10:00" */
export const prazoComAno = (instante: string | Date): string => { const p = partesDoInstante(instante); return `${p.dia} ${MESES_CURTOS[p.mes - 1]} ${p.ano} · ${dois(p.hora)}:${dois(p.minuto)}`; };
/** "15 dez · 09:12", como no histórico. */
export const instanteDoHistorico = prazoCurto;
export const diaDaSemanaCurto = (instante: string | Date): string => DIAS_CURTOS[partesDoInstante(instante).semana]!;
export const diaDaSemanaLongo = (instante: string | Date): string => DIAS_LONGOS[partesDoInstante(instante).semana]!;
export const diaDoMes = (instante: string | Date): string => dois(partesDoInstante(instante).dia);
export const mesAbreviadoMaiusculo = (instante: string | Date): string => MESES_CURTOS[partesDoInstante(instante).mes - 1]!.toUpperCase();
export const tituloDoMes = (instante: string | Date): string => { const p = partesDoInstante(instante); return `${capitalizar(MESES_LONGOS[p.mes - 1]!)} de ${p.ano}`; };
const capitalizar = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** Chave AAAA-MM-DD do dia, no fuso da pessoa. */
export function chaveDoDia(instante: string | Date): string {
  const p = partesDoInstante(instante);
  return `${p.ano}-${dois(p.mes)}-${dois(p.dia)}`;
}

export function duracaoPorExtenso(inicio: string, fim: string): string {
  const minutos = Math.max(0, Math.round((new Date(fim).getTime() - new Date(inicio).getTime()) / 60_000));
  if (minutos === 0) return "Sem duração";
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  const textoDeHoras = `${horas} ${horas === 1 ? "hora" : "horas"}`;
  return resto === 0 ? textoDeHoras : `${textoDeHoras} e ${resto} min`;
}

/** "começa em 2 horas", "começou há 1 dia", "começa agora". */
export function inicioRelativo(inicio: string, agora: Date): string {
  const diferenca = new Date(inicio).getTime() - agora.getTime();
  const minutos = Math.round(Math.abs(diferenca) / 60_000);
  if (minutos < 1) return "começa agora";
  const unidade = minutos < 60 ? `${minutos} min` : minutos < 1440 ? `${Math.round(minutos / 60)} ${Math.round(minutos / 60) === 1 ? "hora" : "horas"}` : `${Math.round(minutos / 1440)} ${Math.round(minutos / 1440) === 1 ? "dia" : "dias"}`;
  return diferenca > 0 ? `começa em ${unidade}` : `começou há ${unidade}`;
}

/** "Atrasada há 1 dia", "Atrasada há 3 horas". */
export function atrasoPorExtenso(prazo: string, agora: Date): string {
  const minutos = Math.max(1, Math.round((agora.getTime() - new Date(prazo).getTime()) / 60_000));
  if (minutos < 60) return `Atrasada há ${minutos} min`;
  if (minutos < 1440) { const horas = Math.round(minutos / 60); return `Atrasada há ${horas} ${horas === 1 ? "hora" : "horas"}`; }
  const dias = Math.round(minutos / 1440);
  return `Atrasada há ${dias} ${dias === 1 ? "dia" : "dias"}`;
}

export type ContextoDaAgenda = {
  agora: Date;
  /** Nome do negócio/cliente do alvo da atividade, ou "" quando não resolvido. */
  nomeDoAlvo: (atividade: Activity) => string;
};

function dentroDoPeriodo(prazo: string, periodo: PeriodoDaAgenda, agora: Date): boolean {
  if (periodo === "todos") return true;
  const hoje = chaveDoDia(agora);
  const dia = chaveDoDia(prazo);
  if (periodo === "hoje") return dia === hoje;
  const instante = new Date(prazo).getTime();
  const base = agora.getTime();
  if (periodo === "7dias") return dia >= hoje && instante <= base + 7 * 86_400_000;
  return instante >= base - 30 * 86_400_000 && instante <= base;
}

/** Aplica busca, segmento e filtros do modal sobre a lista carregada. */
export function filtrarAtividades(atividades: readonly Activity[], filtros: FiltrosDaAgenda, contexto: ContextoDaAgenda): Activity[] {
  const termo = normalizarTexto(filtros.busca);
  return atividades.filter((atividade) => {
    const estado = estadoDaAtividade(atividade, contexto.agora);
    if (filtros.segmento === "proximas" && (estado === "concluida" || estado === "cancelada")) return false;
    if (filtros.segmento === "pendentes" && estado !== "pendente") return false;
    if (filtros.segmento === "atrasadas" && estado !== "atrasada") return false;
    if (filtros.estado !== "todos" && estado !== filtros.estado) return false;
    if (filtros.responsavelId !== "todos" && atividade.currentRound.ownerId !== filtros.responsavelId) return false;
    // As tarefas antigas (`task`) são o mesmo "Tarefa interna" do desenho.
    if (filtros.tipo !== "todos" && atividade.type !== filtros.tipo && !(filtros.tipo === "internal_task" && atividade.type === "task")) return false;
    if (!dentroDoPeriodo(atividade.currentRound.startsAt, filtros.periodo, contexto.agora)) return false;
    if (termo && !normalizarTexto(`${atividade.title} ${contexto.nomeDoAlvo(atividade)}`).includes(termo)) return false;
    return true;
  });
}

/** Mais cedo primeiro; em empate, o título decide para a ordem não mudar entre cargas. */
export function ordenarPorPrazo(atividades: readonly Activity[]): Activity[] {
  return [...atividades].sort((a, b) => a.currentRound.startsAt.localeCompare(b.currentRound.startsAt) || a.title.localeCompare(b.title, "pt-BR") || a.id.localeCompare(b.id));
}

/** Se a atividade já foi encerrada (concluída ou cancelada). */
export const estaEncerrada = (atividade: Activity): boolean => atividade.currentRound.status === "done" || atividade.currentRound.status === "cancelled";

/** Agenda: as abertas primeiro, da mais próxima para a mais distante; as encerradas (concluídas e canceladas) depois, da mais recente para a mais antiga. */
export function ordenarAgenda(atividades: readonly Activity[]): Activity[] {
  const abertas = ordenarPorPrazo(atividades.filter((atividade) => !estaEncerrada(atividade)));
  const encerradas = ordenarPorPrazo(atividades.filter(estaEncerrada)).reverse();
  return [...abertas, ...encerradas];
}

export function contarPorEstado(atividades: readonly Activity[], agora: Date): { total: number; pendentes: number; atrasadas: number } {
  let pendentes = 0; let atrasadas = 0;
  for (const atividade of atividades) {
    const estado = estadoDaAtividade(atividade, agora);
    if (estado === "pendente") pendentes += 1;
    if (estado === "atrasada") atrasadas += 1;
  }
  return { total: atividades.length, pendentes, atrasadas };
}

export type GrupoDoMes = { chave: string; titulo: string; atividades: Activity[] };

/** Agrupa por mês (já ordenadas) para a visão Calendário. */
export function agruparPorMes(atividades: readonly Activity[]): GrupoDoMes[] {
  const grupos: GrupoDoMes[] = [];
  for (const atividade of atividades) {
    const p = partesDoInstante(atividade.currentRound.startsAt);
    const chave = `${p.ano}-${dois(p.mes)}`;
    const ultimo = grupos.at(-1);
    if (ultimo?.chave === chave) ultimo.atividades.push(atividade);
    else grupos.push({ chave, titulo: tituloDoMes(atividade.currentRound.startsAt), atividades: [atividade] });
  }
  return grupos;
}

/** "Dezembro e janeiro" (meses distintos presentes, na ordem). */
export function rotuloDosMeses(grupos: readonly GrupoDoMes[]): string {
  const nomes = grupos.map((grupo) => MESES_LONGOS[Number(grupo.chave.slice(5)) - 1]!);
  if (nomes.length === 0) return "";
  const texto = nomes.length === 1 ? nomes[0]! : `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
  return capitalizar(texto);
}

export function paginar<T>(itens: readonly T[], pagina: number, porPagina: number): { itens: T[]; pagina: number; totalDePaginas: number; primeiro: number; ultimo: number } {
  const totalDePaginas = Math.max(1, Math.ceil(itens.length / porPagina));
  const atual = Math.min(Math.max(1, pagina), totalDePaginas);
  const inicio = (atual - 1) * porPagina;
  const fatia = itens.slice(inicio, inicio + porPagina);
  return { itens: fatia, pagina: atual, totalDePaginas, primeiro: itens.length === 0 ? 0 : inicio + 1, ultimo: inicio + fatia.length };
}

export type EventoDoHistorico = { id: string; cor: "verde" | "ambar"; texto: string; quando: string };

/**
 * Histórico exibido na ficha: criada, reagendada (compara o prazo de cada
 * registro com o anterior), concluída e reaberta. `nomeDe` resolve o autor.
 */
export function eventosDoHistorico(
  entradas: readonly { id: string; kind: "created" | "updated" | "completed" | "reopened" | "cancelled"; occurredAt: string; actor: { type: "user" | "agent" | "system"; id: string | null }; snapshot: Activity }[],
  nomeDe: (id: string | null) => string,
): EventoDoHistorico[] {
  const ordenadas = [...entradas].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const eventos: EventoDoHistorico[] = [];
  let anterior: Activity | null = null;
  for (const entrada of ordenadas) {
    const autor = entrada.actor.type === "user" ? nomeDe(entrada.actor.id) : entrada.actor.type === "system" ? "o sistema" : "um agente";
    if (entrada.kind === "created") eventos.push({ id: entrada.id, cor: "verde", texto: `Criada por ${autor}`, quando: entrada.occurredAt });
    else if (entrada.kind === "completed") eventos.push({ id: entrada.id, cor: "verde", texto: `Concluída por ${autor}`, quando: entrada.occurredAt });
    else if (entrada.kind === "cancelled") eventos.push({ id: entrada.id, cor: "ambar", texto: `Cancelada por ${autor}`, quando: entrada.occurredAt });
    else if (entrada.kind === "reopened") eventos.push({ id: entrada.id, cor: "ambar", texto: `Reaberta por ${autor}`, quando: entrada.occurredAt });
    else if (anterior && anterior.currentRound.startsAt !== entrada.snapshot.currentRound.startsAt) {
      eventos.push({ id: entrada.id, cor: "ambar", texto: `Reagendada de ${diaMesDoInstante(anterior.currentRound.startsAt).replace(/^0/, "")} para ${diaMesDoInstante(entrada.snapshot.currentRound.startsAt).replace(/^0/, "")}`, quando: entrada.occurredAt });
    } else eventos.push({ id: entrada.id, cor: "ambar", texto: `Atualizada por ${autor}`, quando: entrada.occurredAt });
    anterior = entrada.snapshot;
  }
  return eventos;
}

// ---------- Desempenho da equipe (10A) ----------

export type LinhaDeDesempenho = { responsavelId: string; concluidas: number; pendentes: number; atrasadas: number; total: number };

/** Atividades com início nos últimos 30 dias (e as que ainda vão acontecer), por responsável: concluídas, pendentes e atrasadas. */
export function atividadesPorResponsavel(atividades: readonly Activity[], agora: Date): LinhaDeDesempenho[] {
  const corte = agora.getTime() - 30 * 86_400_000;
  const linhas = new Map<string, LinhaDeDesempenho>();
  for (const atividade of atividades) {
    if (new Date(atividade.currentRound.startsAt).getTime() < corte) continue;
    const id = atividade.currentRound.ownerId;
    const linha = linhas.get(id) ?? { responsavelId: id, concluidas: 0, pendentes: 0, atrasadas: 0, total: 0 };
    const estado = estadoDaAtividade(atividade, agora);
    if (estado === "cancelada") continue;
    if (estado === "concluida") linha.concluidas += 1; else if (estado === "atrasada") linha.atrasadas += 1; else linha.pendentes += 1;
    linha.total += 1;
    linhas.set(id, linha);
  }
  return [...linhas.values()].sort((a, b) => b.total - a.total || a.responsavelId.localeCompare(b.responsavelId));
}

/** Das atividades encerradas: concluídas até o prazo, concluídas depois dele e canceladas. `total` soma as três. */
export function entregasNoPrazo(atividades: readonly Activity[]): { noPrazo: number; atrasadas: number; canceladas: number; total: number } {
  let noPrazo = 0; let atrasadas = 0; let canceladas = 0;
  for (const atividade of atividades) {
    const rodada = atividade.currentRound;
    if (rodada.status === "cancelled") { canceladas += 1; continue; }
    if (rodada.status !== "done" || !rodada.completedAt) continue;
    if (rodada.dueAt === null || new Date(rodada.completedAt).getTime() <= new Date(rodada.dueAt).getTime()) noPrazo += 1; else atrasadas += 1;
  }
  return { noPrazo, atrasadas, canceladas, total: noPrazo + atrasadas + canceladas };
}

/** Concluídas em cada uma das últimas `semanas` janelas de 7 dias; a última termina agora (S1 é a mais antiga). */
export function concluidasPorSemana(atividades: readonly Activity[], agora: Date, semanas = 6): number[] {
  const contagem = Array.from({ length: semanas }, () => 0);
  const semana = 7 * 86_400_000;
  for (const atividade of atividades) {
    const concluidaEm = atividade.currentRound.status === "done" ? atividade.currentRound.completedAt : null;
    if (!concluidaEm) continue;
    const atras = agora.getTime() - new Date(concluidaEm).getTime();
    if (atras < 0 || atras >= semanas * semana) continue;
    contagem[semanas - 1 - Math.floor(atras / semana)]! += 1;
  }
  return contagem;
}

// ---------- Negócios parados (10I) ----------

/** Negócio parado como o pop-up mostra: título, etapa, responsável e dias sem movimento (a API decide quem está parado). */
export type NegocioParado = { id: string; titulo: string; etapa: string; responsavel: string; dias: number };

/** Dia e horário das atividades criadas pelo 10I, que não tem campo de data: o próximo dia útil, das 9h às 18h de quem cria. */
export function proximoDiaUtil(agora: Date): { startsAt: string; dueAt: string } {
  let dia = new Date(agora.getTime() + 86_400_000);
  while (partesDoInstante(dia).semana === 0 || partesDoInstante(dia).semana === 6) dia = new Date(dia.getTime() + 86_400_000);
  const instante = (hora: string) => instanteNoFuso(`${chaveDoDia(dia)}T${hora}`).toISOString();
  return { startsAt: instante("09:00"), dueAt: instante("18:00") };
}

/** "Nova tarefa" da agenda: os leads abertos e os clientes ativos em que a pessoa pode criar atividade. */
export function opcoesDeAlvoDaTarefa(
  negocios: Record<string, { titulo: string; etapa: string; aberto: boolean }>, clientes: Record<string, string>, inativos: readonly string[],
  pode: { deal: boolean; client: boolean },
): { value: string; label: string; description?: string; grupo: string }[] {
  const porNome = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "pt-BR");
  const leads = pode.deal ? Object.entries(negocios).filter(([, negocio]) => negocio.aberto)
    .map(([id, negocio]) => ({ value: `deal:${id}`, label: negocio.titulo, description: negocio.etapa, grupo: "Leads" })).sort(porNome) : [];
  const fichas = pode.client ? Object.entries(clientes).filter(([id]) => !inativos.includes(id))
    .map(([id, nome]) => ({ value: `client:${id}`, label: nome, grupo: "Clientes" })).sort(porNome) : [];
  return [...leads, ...fichas];
}

/**
 * A lista de alvos enquanto se digita. Com 2 letras ou mais, os clientes vêm da busca na API (`encontrados`), que já
 * filtrou por nome, contato e documento; antes disso, dos que a tela já carregou. Os leads são filtrados aqui.
 */
export function opcoesDeAlvoNaBusca(
  negocios: Parameters<typeof opcoesDeAlvoDaTarefa>[0], termo: string, iniciais: Record<string, string>, inativos: readonly string[],
  encontrados: readonly { id: string; name: string }[] | null, pode: { deal: boolean; client: boolean },
) {
  const q = termo.trim();
  const noServidor = q.length >= 2;
  const clientes = noServidor ? Object.fromEntries((encontrados ?? []).map((cliente) => [cliente.id, cliente.name])) : iniciais;
  const todas = opcoesDeAlvoDaTarefa(negocios, clientes, noServidor ? [] : inativos, pode);
  const leads = filtrarOpcoes(todas.filter((opcao) => opcao.grupo === "Leads"), q);
  const fichas = todas.filter((opcao) => opcao.grupo === "Clientes");
  return [...leads, ...(noServidor ? fichas : filtrarOpcoes(fichas, q))];
}

/** Clientes citados nas atividades que a tela ainda não sabe nomear. */
export function clientesSemNome(atividades: readonly Pick<Activity, "target">[], nomes: Record<string, string>): string[] {
  return [...new Set(atividades.flatMap(({ target }) => (target.kind === "client" && !(target.clientId in nomes) ? [target.clientId] : [])))];
}

/** Nome e dados do negócio para a agenda. O arquivado entra para nomear o que já foi feito nele, sem receber tarefa nova. */
export function negocioDaAgenda(
  negocio: Pick<Deal, "id" | "title" | "pipelineId" | "stageId" | "status" | "archivedAt" | "createdAt"> & { owner: { name: string } },
  etapas: ReadonlyMap<string, string>,
) {
  return {
    id: negocio.id, titulo: negocio.title, pipelineId: negocio.pipelineId, etapa: etapas.get(negocio.stageId) ?? "Etapa",
    responsavel: negocio.owner.name, criadoEm: negocio.createdAt, aberto: negocio.status === "open" && !negocio.archivedAt,
  };
}

export function alvoDaOpcao(valor: string): Activity["target"] | null {
  const [tipo, id] = valor.split(":");
  if (!id) return null;
  return tipo === "deal" ? { kind: "deal", dealId: id } : { kind: "client", clientId: id };
}
