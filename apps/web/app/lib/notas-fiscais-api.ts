import type { CriarNota, EditarNota, ListaDasNotas, NotaFiscalDetalhada, OpcoesDasNotas } from "@plugga/shared";

import { enviar, lerErro, type RespostaDeEnvio } from "./clientes.ts";
import type { TipoDaNota } from "./notas-fiscais.ts";

/**
 * Notas fiscais (PLU-361), no navegador: as chamadas às rotas same-origin `/api/financeiro/notas-fiscais`, que levam a
 * sessão à API. Cada função devolve `{ ok, dados }` ou `{ ok: false, erro }`, com o erro no formato do formulário
 * (mensagem, código e problemas por campo).
 */

const BASE = "/api/financeiro/notas-fiscais";

const consultaEmTexto = (consulta: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [chave, valor] of Object.entries(consulta)) if (valor) q.set(chave, valor);
  const texto = q.toString();
  return texto ? `?${texto}` : "";
};

/** A mensagem de uma leitura que falhou: a do servidor, e a de "salvar" do `enviar` não serve a quem só lê. */
const leitura = <T>(resposta: RespostaDeEnvio<T>, mensagem: string): RespostaDeEnvio<T> =>
  resposta.ok || resposta.erro.codigo ? resposta : { ok: false, erro: { ...resposta.erro, mensagem: resposta.erro.mensagem.startsWith("Sem conexão") ? resposta.erro.mensagem : mensagem } };

export async function listarNotas(consulta: Record<string, string>, signal?: AbortSignal): Promise<RespostaDeEnvio<ListaDasNotas>> {
  return leitura(await enviar<ListaDasNotas>(`${BASE}${consultaEmTexto(consulta)}`, "GET", undefined, signal), "Não foi possível carregar as notas fiscais.");
}

export async function opcoesDasNotas(consulta: { tipo: TipoDaNota; empresa?: string; busca?: string; contraparteId?: string }, signal?: AbortSignal): Promise<RespostaDeEnvio<OpcoesDasNotas>> {
  return leitura(await enviar<OpcoesDasNotas>(`${BASE}/opcoes${consultaEmTexto(consulta)}`, "GET", undefined, signal), "Não foi possível carregar as opções.");
}

export async function obterNota(id: string, signal?: AbortSignal): Promise<RespostaDeEnvio<NotaFiscalDetalhada>> {
  return leitura(await enviar<NotaFiscalDetalhada>(`${BASE}/${id}`, "GET", undefined, signal), "Não foi possível carregar a nota.");
}

/** Multipart: `dados` (o JSON) e, se houver, o `arquivo`. */
async function enviarComArquivo<T>(caminho: string, metodo: "POST" | "PATCH", dados: unknown, arquivo: File | null): Promise<RespostaDeEnvio<T>> {
  const corpo = new FormData();
  corpo.set("dados", JSON.stringify(dados));
  if (arquivo) corpo.set("arquivo", arquivo, arquivo.name);
  try {
    const resposta = await fetch(caminho, { method: metodo, body: corpo });
    const json = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, erro: lerErro(json, "Não foi possível salvar. Tente de novo.") };
    return { ok: true, dados: json as T };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}

export const registrarNota = (dados: CriarNota, arquivo: File | null) => enviarComArquivo<NotaFiscalDetalhada>(BASE, "POST", dados, arquivo);
export const corrigirNota = (id: string, dados: EditarNota, arquivo: File | null) => enviarComArquivo<NotaFiscalDetalhada>(`${BASE}/${id}`, "PATCH", dados, arquivo);
export const cancelarNotaNaApi = (id: string, motivo: string) => enviar<NotaFiscalDetalhada>(`${BASE}/${id}/cancelar`, "POST", { motivo });
/** A API responde 204: sem corpo. */
export const excluirNotaNaApi = (id: string, motivo: string) => enviar<null>(`${BASE}/${id}/excluir`, "POST", { motivo });

export const enderecoDoArquivoDaNota = (id: string) => `${BASE}/${id}/arquivo`;
