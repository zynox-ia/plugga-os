import {
  EVIDENCIA_DE_TAREFA_MAX_BYTES,
  tiposDeEvidenciaDeTarefa,
  type CriarTarefa,
  type ListarTarefasResposta,
  type DepartamentoComTarefas,
  type OcorrenciaDeTarefa,
  type Tarefa,
} from "@plugga/shared";

import { enviar, lerErro, type RespostaDeEnvio } from "../../lib/clientes";

/** Envios da tela de Tarefas pelo proxy same-origin (`/api/tarefas/:departamento/...`). */
const base = (departamento: DepartamentoComTarefas) => `/api/tarefas/${departamento}`;

export const criarTarefa = (departamento: DepartamentoComTarefas, corpo: CriarTarefa) => enviar<Tarefa>(base(departamento), "POST", corpo);
export const lerTarefa = (departamento: DepartamentoComTarefas, tarefaId: string) => enviar<Tarefa>(`${base(departamento)}/${tarefaId}`, "GET");
/** Encerrar: o motivo é opcional (o Financeiro não pede; a Engenharia segue pedindo). */
export const encerrarTarefa = (departamento: DepartamentoComTarefas, tarefaId: string, motivo?: string) => enviar<Tarefa>(`${base(departamento)}/${tarefaId}/encerrar`, "POST", motivo ? { motivo } : {});
/** Os itens marcados do checklist (pelo índice), sem concluir; vazio desmarca tudo. */
export const salvarChecklist = (departamento: DepartamentoComTarefas, ocorrenciaId: string, feitos: number[]) => enviar<OcorrenciaDeTarefa>(`${base(departamento)}/ocorrencias/${ocorrenciaId}/checklist`, "POST", { feitos });

/** Concluir: multipart com o resultado, o checklist ("0,2") e o arquivo `evidencia`. */
export async function concluirOcorrencia(departamento: DepartamentoComTarefas, ocorrenciaId: string, dados: { resultado: string; checklist: number[]; evidencia: File | null }): Promise<RespostaDeEnvio<OcorrenciaDeTarefa>> {
  const form = new FormData();
  if (dados.resultado.trim()) form.set("resultado", dados.resultado.trim());
  form.set("checklist", dados.checklist.join(","));
  if (dados.evidencia) form.set("evidencia", dados.evidencia);
  try {
    const resposta = await fetch(`${base(departamento)}/ocorrencias/${ocorrenciaId}/concluir`, { method: "POST", body: form });
    const corpo = await resposta.json().catch(() => null);
    return resposta.ok ? { ok: true, dados: corpo as OcorrenciaDeTarefa } : { ok: false, erro: lerErro(corpo, "Não foi possível concluir a tarefa. Tente de novo.") };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}

/** Concluir com um clique (Financeiro): sem resultado, sem evidência; vale o checklist como está salvo. */
export async function concluirEmUmClique(departamento: DepartamentoComTarefas, ocorrenciaId: string): Promise<RespostaDeEnvio<OcorrenciaDeTarefa>> {
  try {
    const resposta = await fetch(`${base(departamento)}/ocorrencias/${ocorrenciaId}/concluir`, { method: "POST", body: new FormData() });
    const corpo = await resposta.json().catch(() => null);
    return resposta.ok ? { ok: true, dados: corpo as OcorrenciaDeTarefa } : { ok: false, erro: lerErro(corpo, "Não foi possível concluir a tarefa. Tente de novo.") };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}

/** O "Desfazer" do aviso de conclusão: reabre a tarefa (só no Financeiro, por até 2 minutos). */
export const desfazerConclusao = (departamento: DepartamentoComTarefas, ocorrenciaId: string) => enviar<OcorrenciaDeTarefa>(`${base(departamento)}/ocorrencias/${ocorrenciaId}/desfazer`, "POST", {});

/** Confere a evidência antes do envio; a API confere de novo pelo conteúdo. */
export function problemaDaEvidencia(arquivo: File): string | null {
  if (!(tiposDeEvidenciaDeTarefa as readonly string[]).includes(arquivo.type)) return "envie PDF, JPG ou PNG.";
  if (arquivo.size > EVIDENCIA_DE_TAREFA_MAX_BYTES) return "o arquivo passa de 25 MB.";
  return null;
}

/** Trocar o responsável da tarefa de cada ocorrência, em lote (a valer da atual em diante; as concluídas não mudam). */
export const trocarResponsavel = (departamento: DepartamentoComTarefas, ocorrenciaIds: string[], responsavelId: string) =>
  enviar<{ tarefasAlteradas: number }>(`${base(departamento)}/responsavel`, "POST", { ocorrenciaIds, responsavelId });

/** A lista de uma semana (o dia pedido e os da semana dele), para as setas da faixa de dias. */
export const lerSemanaDeTarefas = (departamento: DepartamentoComTarefas, dia: string) =>
  enviar<ListarTarefasResposta>(`${base(departamento)}?${new URLSearchParams({ semana: dia })}`, "GET");
