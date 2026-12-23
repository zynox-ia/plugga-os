"use client";

import type { AcaoDoLancamento, Lancamento, TipoDeAnexo } from "@plugga/shared";

import { formularioDoAnexo, type BaixaDoComprovante } from "../../lib/anexo-do-lancamento";
import { lerErro, type RespostaDeEnvio } from "../../lib/clientes";

/** Envia um anexo (multipart: `arquivo` e `tipo`) e devolve o lançamento atualizado. */
export async function enviarAnexo(lancamentoId: string, tipo: TipoDeAnexo, arquivo: File, baixa?: BaixaDoComprovante): Promise<RespostaDeEnvio<Lancamento>> {
  const formulario = formularioDoAnexo(tipo, arquivo, baixa);
  try {
    const resposta = await fetch(`/api/financeiro/lancamentos/${lancamentoId}/anexos`, { method: "POST", body: formulario });
    const dados = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, erro: lerErro(dados, "Não foi possível enviar o arquivo. Tente de novo.") };
    return { ok: true, dados: dados as Lancamento };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}

/** Uma ação com o arquivo da nota (multipart: `dados` com o JSON da ação e o `arquivo`): "Registrar NF". Devolve o lançamento atualizado. */
export async function enviarAcaoComArquivo(lancamentoId: string, acao: AcaoDoLancamento, arquivo: File): Promise<RespostaDeEnvio<Lancamento>> {
  const formulario = new FormData();
  formulario.set("dados", JSON.stringify(acao));
  formulario.set("arquivo", arquivo);
  try {
    const resposta = await fetch(`/api/financeiro/lancamentos/${lancamentoId}/acoes`, { method: "POST", body: formulario });
    const dados = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, erro: lerErro(dados, "Não foi possível registrar a NF. Tente de novo.") };
    return { ok: true, dados: dados as Lancamento };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}
