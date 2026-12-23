import { diaDaSemanaDe, type OcorrenciaDeTarefa, type SituacaoDaOcorrencia } from "@plugga/shared";

import { diaDaPessoa, horaDaPessoa } from "./fuso.ts";
import { diasEntre } from "./ordens-de-servico.ts";
import { diaCurtoDaTarefa, previaDoRascunho, recorrenciaNoFusoDaPessoa, ROTULO_DA_EMPRESA_DA_TAREFA, type RascunhoDeTarefa } from "./tarefas.ts";

/**
 * Textos das janelas de Tarefas do Financeiro (Figma 01H a 01L): prévia da Nova tarefa, faixa de prazo e
 * próxima ocorrência dos Detalhes, selo da situação e o resumo da conclusão. Só funções puras: os dados
 * vêm do contrato, nenhum texto de exemplo do desenho fica aqui.
 */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIAS_CURTOS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** O rótulo curto do campo "Repete" (167 px de largura: o campo já diz "Repete", então "Dia útil" e não "Todo dia útil"). */
export const RECORRENCIA_NO_CAMPO = {
  dia_util: "Dia útil",
  dias_da_semana: "Semanal",
  mensal_dia: "Mensal",
  mensal_primeiro_dia_util: "1º dia útil",
} as const;

export const maiuscula = (texto: string): string => texto.charAt(0).toLocaleUpperCase("pt-BR") + texto.slice(1);

/** "a", "a e b", "a, b e c". */
export function listaEmPortugues(itens: readonly string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

const numeroDoDia = (dia: string): number => Number(dia.slice(8, 10));
const mesDoDia = (dia: string): string => MESES[Number(dia.slice(5, 7)) - 1]!;
const diaDaSemanaEDia = (dia: string): string => `${DIAS_CURTOS[diaDaSemanaDe(dia)]} ${numeroDoDia(dia)}`;

/** "22 dez 2026", de um dia de calendário (aaaa-mm-dd). */
export const dataCurta = (dia: string): string => `${numeroDoDia(dia)} ${MESES_CURTOS[Number(dia.slice(5, 7)) - 1]} ${dia.slice(0, 4)}`;

/**
 * A prévia sob a faixa "Quando" da Nova tarefa: "Próximas: ter 22, qua 23 e qui 24 de dezembro" (recorrente) ou
 * "Acontece em ter 22 de dezembro" (uma vez). Nulo enquanto a regra ou a data estão incompletas.
 */
export function textoDaPrevia(r: RascunhoDeTarefa, hoje: string): string | null {
  const dias = previaDoRascunho(r, hoje);
  if (dias.length === 0) return null;
  if (r.tipo === "unica") return `Acontece em ${diaDaSemanaEDia(dias[0]!)} de ${mesDoDia(dias[0]!)}`;
  const tres = dias.slice(0, 3);
  const mesmoMes = tres.every((d) => d.slice(0, 7) === tres[0]!.slice(0, 7));
  return `Próximas: ${mesmoMes
    ? `${listaEmPortugues(tres.map(diaDaSemanaEDia))} de ${mesDoDia(tres[0]!)}`
    : listaEmPortugues(tres.map((d) => `${diaDaSemanaEDia(d)} de ${mesDoDia(d)}`))}`;
}

/** "Todo dia útil · Plugga e Waze": a recorrência sem o "até 18:00" (o prazo tem faixa própria) e a empresa. */
export function resumoDaTarefa(o: Pick<OcorrenciaDeTarefa, "recorrenciaTexto" | "dia" | "empresa">): string {
  const recorrencia = recorrenciaNoFusoDaPessoa(o.recorrenciaTexto, o.dia).replace(/,?\s*até \d{2}:\d{2}$/, "");
  return `${recorrencia} · ${ROTULO_DA_EMPRESA_DA_TAREFA[o.empresa]}`;
}

/** O prazo em destaque da faixa: "Hoje, 18:00", "Amanhã, 18:00" ou "Sex 20/11, 18:00" (hora no relógio da pessoa). */
export const destaqueDoPrazo = (o: Pick<OcorrenciaDeTarefa, "dia" | "prazoEm">, hoje: string): string => `${maiuscula(diaCurtoDaTarefa(diaDaPessoa(o.prazoEm), hoje))}, ${horaDaPessoa(o.prazoEm)}`;

/** A próxima ocorrência depois do dia da aberta, para o lado direito da faixa: "Próxima amanhã" e "22 dez 2026". */
export function proximaDaTarefa(proximas: readonly string[], depoisDe: string, hoje: string): { titulo: string; data: string } | null {
  const proxima = proximas.find((dia) => dia > depoisDe);
  if (!proxima) return null;
  const distancia = diasEntre(hoje, proxima);
  const titulo = distancia <= 0 ? "Próxima hoje" : distancia === 1 ? "Próxima amanhã" : `Próxima em ${distancia} dias`;
  return { titulo, data: dataCurta(proxima) };
}

/** O selo da situação (Pendente, Atrasada, Concluída): vence hoje e no prazo são, as duas, pendentes. */
export const SELO_DA_SITUACAO: Record<SituacaoDaOcorrencia, { rotulo: string; tom: "pendente" | "atrasada" | "concluida" }> = {
  no_prazo: { rotulo: "Pendente", tom: "pendente" },
  vence_hoje: { rotulo: "Pendente", tom: "pendente" },
  atrasada: { rotulo: "Atrasada", tom: "atrasada" },
  concluida: { rotulo: "Concluída", tom: "concluida" },
};

/** Quem concluiu, para o lado direito da faixa da concluída: "Por Ana Lima" ou "Concluída sozinha". */
export function quemConcluiu(c: NonNullable<OcorrenciaDeTarefa["conclusao"]>): string | null {
  if (c.automatica) return "Concluída sozinha";
  return c.por ? `Por ${c.por.nome}` : null;
}

/** O dia da conclusão no relógio da pessoa, "21 dez 2026". */
export const diaDaConclusao = (em: string): string => dataCurta(diaDaPessoa(em));

/** A mensagem de erro da lib (minúscula, "dê um nome à tarefa.") com inicial maiúscula para a tela. */
export const mensagemDeErro = (texto: string | undefined): string | undefined => (texto ? maiuscula(texto) : undefined);

/** O texto do pop-up de encerrar: a recorrente para de se repetir; a única só sai da lista. */
export const MENSAGEM_DE_ENCERRAR = {
  recorrente: "Ela para de se repetir. O que já foi feito fica guardado.",
  unica: "Ela sai da lista. O que já foi feito fica guardado.",
} as const;

export type OpcaoDeCategoria = { tipo: "sem" } & { categoria: "" } | { tipo: "existente"; categoria: string } | { tipo: "criar"; categoria: string };

/**
 * A lista do campo de categoria: "Sem categoria" (quando nada foi digitado), as já usadas que combinam com o que foi digitado (sem
 * diferença de maiúscula ou acento) e, se o nome digitado ainda não existe, "Criar categoria 'X'" no fim.
 */
export function categoriasParaEscolher(existentes: readonly string[], digitado: string, { comSem = true }: { /** Falso quando o campo é obrigatório (o motivo da recusa): não há "sem". */ comSem?: boolean } = {}): OpcaoDeCategoria[] {
  const limpo = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
  const alvo = limpo(digitado);
  const nome = digitado.trim().replace(/\s+/g, " ");
  const unicas = existentes.filter((c, i) => c.trim() && existentes.findIndex((x) => limpo(x) === limpo(c)) === i);
  const combinam = unicas.filter((c) => !alvo || limpo(c).includes(alvo)).map((categoria): OpcaoDeCategoria => ({ tipo: "existente", categoria }));
  const jaExiste = unicas.some((c) => limpo(c) === alvo);
  return [
    ...(alvo || !comSem ? [] : [{ tipo: "sem", categoria: "" } as OpcaoDeCategoria]),
    ...combinam,
    ...(alvo && !jaExiste ? [{ tipo: "criar", categoria: nome } as OpcaoDeCategoria] : []),
  ];
}
