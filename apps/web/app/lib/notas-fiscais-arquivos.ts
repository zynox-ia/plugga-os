import type { NotaFiscalDetalhada } from "@plugga/shared";

import { lerErro } from "./clientes.ts";
import type { RespostaDeEnvio } from "./clientes.ts";
import type { FormatoDoLote } from "./notas-fiscais-tela.ts";

/**
 * Notas fiscais, no navegador: o que a lista faz com arquivos. "Baixar arquivos" pede o .zip das notas marcadas e "Anexar" troca (ou põe) o
 * arquivo de uma nota, pelas rotas same-origin `/api/financeiro/notas-fiscais`.
 */

const BASE = "/api/financeiro/notas-fiscais";

export type ZipBaixado = { ok: true; nome: string; blob: Blob } | { ok: false; mensagem: string };

/** O nome que o servidor deu ao .zip (`Content-Disposition`); sem ele, o nome de sempre. */
export const nomeDoZip = (cabecalho: string | null): string => {
  const nome = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cabecalho ?? "")?.[1];
  try { return nome ? decodeURIComponent(nome) : "notas-fiscais.zip"; } catch { return "notas-fiscais.zip"; }
};

/** `POST /arquivos`: o .zip dos arquivos das notas escolhidas, no formato pedido. A nota sem arquivo (ou de outro formato) fica de fora; sem nenhuma, a API responde 404 com o motivo. */
export async function baixarArquivosDasNotas(ids: readonly string[], formato: FormatoDoLote): Promise<ZipBaixado> {
  try {
    const resposta = await fetch(`${BASE}/arquivos`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids, formato }) });
    if (!resposta.ok) return { ok: false, mensagem: lerErro(await resposta.json().catch(() => null), "Não foi possível montar o .zip. Tente de novo.").mensagem };
    return { ok: true, nome: nomeDoZip(resposta.headers.get("content-disposition")), blob: await resposta.blob() };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor. Tente de novo." };
  }
}

/** Entrega o .zip ao navegador (o arquivo salvo). */
export function salvarArquivo(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** `POST /:id/arquivo` (multipart): põe o arquivo na nota; o antigo, se houver, fica guardado. */
export async function anexarArquivoNaNota(id: string, arquivo: File): Promise<RespostaDeEnvio<NotaFiscalDetalhada>> {
  const corpo = new FormData();
  corpo.set("arquivo", arquivo, arquivo.name);
  try {
    const resposta = await fetch(`${BASE}/${id}/arquivo`, { method: "POST", body: corpo });
    const json = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, erro: lerErro(json, "Não foi possível anexar o arquivo. Tente de novo.") };
    return { ok: true, dados: json as NotaFiscalDetalhada };
  } catch {
    return { ok: false, erro: { mensagem: "Sem conexão com o servidor. Tente de novo.", porCampo: {} } };
  }
}
