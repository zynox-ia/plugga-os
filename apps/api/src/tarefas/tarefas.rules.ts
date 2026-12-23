import {
  alcancaDepartamento,
  caiNoDia,
  semanaDe,
  somarDias,
  type Acesso,
  type AcaoDaTarefa,
  type ColunaDoKanbanDeTarefas,
  type DepartamentoComTarefas,
  type PeriodoDeTarefas,
  type RegraDeRecorrencia,
  type SituacaoDaOcorrencia,
  type TipoDeTarefa,
} from "@plugga/shared";

import { RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";

/**
 * Regras das Tarefas (PLU-349, PLU-340), puras: geração das ocorrências por
 * dia, situação pelo prazo, períodos, Kanban e quem pode o quê.
 */

/** Quem é do departamento: alguma tela dele, ou a plataforma (a mesma regra do RLS). */
export function noDepartamento(acesso: Acesso | undefined, departamento: DepartamentoComTarefas): boolean {
  if (!acesso) return false;
  if (acesso.plataforma !== null) return true;
  return acesso.departamentos.some((d) => d.departamento === departamento && (d.telas === undefined || d.telas.length > 0));
}

/** Quem cria, conclui e encerra: membro ou gerente dele. A leitura só acompanha. */
export function mexeNoDepartamento(acesso: Acesso | undefined, departamento: DepartamentoComTarefas): boolean {
  return noDepartamento(acesso, departamento) && acesso !== undefined && alcancaDepartamento(acesso, departamento, "membro");
}

export function gerenteDoDepartamento(acesso: Acesso | undefined, departamento: DepartamentoComTarefas): boolean {
  if (!acesso) return false;
  return acesso.plataforma !== null || acesso.departamentos.some((d) => d.departamento === departamento && d.nivel === "gerente");
}

const MS_POR_MINUTO = 60_000;

/** O instante-limite da ocorrência: o dia às `horario`, em Manaus (UTC-4, sem horário de verão). */
export function prazoDaOcorrencia(dia: string, horario: string): Date {
  const [hora, minuto] = horario.split(":").map(Number) as [number, number];
  return new Date(inicioDoDiaEmManaus(dia).getTime() + (hora * 60 + minuto) * MS_POR_MINUTO);
}

export type TarefaParaGerar = {
  tipo: TipoDeTarefa;
  regra: RegraDeRecorrencia | null;
  /** Única: o dia. Recorrente: o início. */
  dia: string;
  /** Último dia já gerado, ou nulo. */
  geradaAte: string | null;
  encerrada: boolean;
};

/**
 * Os dias que faltam gerar até `ate` (inclusive). A única tem um só dia; a
 * recorrente, cada dia em que a regra cai, a partir do início ou do dia seguinte
 * ao último gerado. Encerrada não gera mais.
 */
export function diasParaGerar(tarefa: TarefaParaGerar, ate: string): string[] {
  if (tarefa.encerrada) return [];
  const desde = tarefa.geradaAte && tarefa.geradaAte >= tarefa.dia ? somarDias(tarefa.geradaAte, 1) : tarefa.dia;
  if (desde > ate) return [];
  if (tarefa.tipo === "unica" || !tarefa.regra) return tarefa.dia >= desde && tarefa.dia <= ate ? [tarefa.dia] : [];
  const dias: string[] = [];
  for (let cursor = desde; cursor <= ate; cursor = somarDias(cursor, 1)) {
    if (caiNoDia(tarefa.regra, cursor)) dias.push(cursor);
  }
  return dias;
}

export type OcorrenciaParaSituacao = { dia: string; prazoEm: Date; concluidaEm: Date | null };

/** Concluída; atrasada depois do horário-limite; vence hoje; ou no prazo. */
export function situacaoDaOcorrencia(o: OcorrenciaParaSituacao, agora: Date): SituacaoDaOcorrencia {
  if (o.concluidaEm) return "concluida";
  if (agora.getTime() > o.prazoEm.getTime()) return "atrasada";
  return o.dia === diaEmManaus(agora) ? "vence_hoje" : "no_prazo";
}

export function colunaDaSituacao(situacao: SituacaoDaOcorrencia): ColunaDoKanbanDeTarefas {
  return situacao === "concluida" ? "concluidas" : situacao === "atrasada" ? "atrasadas" : "pendentes";
}

/** Hoje e Esta semana incluem as atrasadas; Todas é tudo até o fim da semana. */
export function noPeriodo(periodo: PeriodoDeTarefas, dia: string, situacao: SituacaoDaOcorrencia, hoje: string): boolean {
  if (periodo === "atrasadas") return situacao === "atrasada";
  if (periodo === "todas") return true;
  if (situacao === "atrasada") return true;
  if (periodo === "hoje") return dia === hoje;
  const semana = semanaDe(hoje);
  return dia >= semana.inicio && dia <= semana.fim;
}

export type ContextoDaAcao = {
  departamento: DepartamentoComTarefas;
  acesso: Acesso | undefined;
  principalId: string;
  hoje: string;
  tarefa: { origem: "criada" | "do_departamento"; criadoPorId: string | null; encerrada: boolean; automacao: string | null };
  ocorrencia?: { dia: string; concluida: boolean; cancelada: boolean };
};

/**
 * Concluir: quem é do departamento, numa ocorrência de hoje ou de antes, nunca
 * numa automática. Encerrar: o gerente (ou a plataforma) sempre; quem criou, se a
 * tarefa é criada pela tela.
 */
export function acoesPermitidas(c: ContextoDaAcao): AcaoDaTarefa[] {
  if (!mexeNoDepartamento(c.acesso, c.departamento)) return [];
  const acoes: AcaoDaTarefa[] = [];
  const o = c.ocorrencia;
  if (o && !o.concluida && !o.cancelada && c.tarefa.automacao === null && o.dia <= c.hoje) acoes.push("concluir");
  const gerente = gerenteDoDepartamento(c.acesso, c.departamento);
  if (!c.tarefa.encerrada && (gerente || (c.tarefa.origem === "criada" && c.tarefa.criadoPorId === c.principalId))) acoes.push("encerrar");
  return acoes;
}

/** O que a conclusão precisa trazer. */
export function conferirConclusao(
  exige: { evidencia: boolean; resultado: boolean; instrucoes: number },
  dados: { resultado: string | null | undefined; temEvidencia: boolean; checklist: number[] | undefined },
): void {
  if (exige.resultado && !dados.resultado) throw new RequisicaoInvalida("Descreva o resultado.", [{ campo: "resultado", problema: "Esta tarefa pede o resultado." }]);
  if (exige.evidencia && !dados.temEvidencia) throw new RequisicaoInvalida("Anexe a evidência.", [{ campo: "evidencia", problema: "Esta tarefa pede a evidência." }]);
  if ((dados.checklist ?? []).some((i) => i >= exige.instrucoes)) {
    throw new RequisicaoInvalida("O checklist não confere com as instruções da tarefa.", [{ campo: "checklist", problema: "Marque só os itens da tarefa." }]);
  }
}

/**
 * O que a conclusão pede. No Financeiro concluir é sempre um clique (decisão do André, 21/12/2026): nem resultado nem evidência, mesmo nas
 * tarefas antigas configuradas para pedir; a Engenharia e a Energia seguem como estavam.
 */
export function exigenciasDaConclusao(
  departamento: string,
  tarefa: { exigeEvidencia: boolean; exigeResultado: boolean; instrucoes: number },
): { evidencia: boolean; resultado: boolean; instrucoes: number } {
  if (departamento === "financeiro") return { evidencia: false, resultado: false, instrucoes: tarefa.instrucoes };
  return { evidencia: tarefa.exigeEvidencia, resultado: tarefa.exigeResultado, instrucoes: tarefa.instrucoes };
}

/** Por quanto tempo depois de concluir a tarefa ainda pode ser reaberta com "Desfazer". */
export const JANELA_PARA_DESFAZER_MS = 2 * 60 * 1000;

/**
 * Por que a conclusão NÃO pode ser desfeita agora (nulo = pode): só no Financeiro, só tarefa concluída por uma pessoa (não a automática),
 * só quem concluiu ou o gerente do departamento, e só até 2 minutos depois de concluir.
 */
export function problemaDoDesfazer(c: {
  departamento: string;
  gerente: boolean;
  principalId: string;
  agora: Date;
  ocorrencia: { concluidaEm: Date | null; concluidaPorId: string | null; canceladaEm: Date | null; automatica: boolean };
}): { tipo: "estado" | "acesso"; mensagem: string } | null {
  const o = c.ocorrencia;
  if (c.departamento !== "financeiro") return { tipo: "estado", mensagem: "Desfazer a conclusão só existe no Financeiro." };
  if (o.canceladaEm || !o.concluidaEm) return { tipo: "estado", mensagem: "A tarefa não está concluída." };
  if (o.automatica) return { tipo: "estado", mensagem: "A tarefa foi concluída sozinha e não se desfaz." };
  if (!c.gerente && o.concluidaPorId !== c.principalId) return { tipo: "acesso", mensagem: "Desfazer é de quem concluiu a tarefa ou do gerente." };
  if (c.agora.getTime() - o.concluidaEm.getTime() > JANELA_PARA_DESFAZER_MS) return { tipo: "estado", mensagem: "O tempo para desfazer acabou." };
  return null;
}

/** Marca por instrução, na ordem. */
export const marcasDoChecklist = (instrucoes: number, marcados: number[] | undefined): boolean[] =>
  Array.from({ length: instrucoes }, (_, i) => (marcados ?? []).includes(i));

// ---------------------------------------------------------------- vínculo do atalho (chip do card) e troca de responsável

/** O que as consultas agregadas devolvem: uma linha por empresa (e tipo, nos lançamentos). */
export type AgregadosDosAtalhos = {
  lancamentos: { empresa: string; tipo: "entrada" | "saida"; quantidade: number; centavos: number }[];
  conciliacao: { empresa: string; quantidade: number }[];
};
export type AlcanceDosAtalhos = { saidas: boolean; entradas: boolean; conciliacao: boolean };
export const SEM_AGREGADOS: AgregadosDosAtalhos = { lancamentos: [], conciliacao: [] };

const empresaCabe = (tarefa: string, linha: string) => tarefa === "ambas" || tarefa === linha;
const emReais = (centavos: number) => `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;

/**
 * O número do chip do card, do que o atalho da tarefa abre: lançamentos em aberto (o mesmo recorte do `status=aberto` da lista de
 * Lançamentos, `ONDE_EM_ABERTO`: o chip e o total da lista são o mesmo número) ou linhas do extrato ainda sem conferir. Respeita a empresa da tarefa ("ambas" soma as duas) e o que a
 * pessoa alcança; sem acesso, sem atalho ou atalho sem contagem possível, nulo (a tela mostra só o texto do atalho).
 */
export function vinculoDoAtalho(
  atalho: string | null,
  empresa: string,
  agregados: AgregadosDosAtalhos,
  alcance: AlcanceDosAtalhos,
): { quantidade: number | null; valor: string | null } | null {
  if (atalho === "lancamentos") {
    if (!alcance.saidas && !alcance.entradas) return null;
    const linhas = agregados.lancamentos.filter((l) => empresaCabe(empresa, l.empresa) && (l.tipo === "saida" ? alcance.saidas : alcance.entradas));
    return { quantidade: linhas.reduce((t, l) => t + l.quantidade, 0), valor: emReais(linhas.reduce((t, l) => t + l.centavos, 0)) };
  }
  if (atalho === "conciliacao") {
    if (!alcance.conciliacao) return null;
    return { quantidade: agregados.conciliacao.filter((l) => empresaCabe(empresa, l.empresa)).reduce((t, l) => t + l.quantidade, 0), valor: null };
  }
  return null;
}

/**
 * Trocar o responsável da tarefa (em lote): a tarefa encerrada não troca, a pessoa não pode ser a substituta da própria tarefa, e quem
 * já é o responsável fica como está. Devolve o que impede, ou nulo.
 */
export function problemaDaTrocaDeResponsavel(novo: string, tarefas: readonly { titulo: string; substitutoId: string | null; encerrada: boolean }[]): string | null {
  const encerrada = tarefas.find((t) => t.encerrada);
  if (encerrada) return `A tarefa "${encerrada.titulo}" já foi encerrada.`;
  const substituta = tarefas.find((t) => t.substitutoId === novo);
  if (substituta) return `Essa pessoa já é a substituta de "${substituta.titulo}": escolha outra ou mude o substituto antes.`;
  return null;
}
