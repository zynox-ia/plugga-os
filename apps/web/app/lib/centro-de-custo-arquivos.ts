import { vencimentosDoClienteRespostaSchema } from "@plugga/shared";

import { lerErro } from "./clientes.ts";
import { nomeDoArquivoBaixado, nomeDoResumoPadrao, vencimentoNaTela, type FormatoDoResumo, type VencimentoNaTela } from "./centro-de-custo-tela.ts";

/**
 * Centro de custo, no navegador: o que a tela pede à API pelas rotas same-origin `/api/financeiro/centro-de-custo`: o resumo dos projetos
 * escolhidos para baixar (PDF ou CSV) e os próximos vencimentos de um cliente.
 */

const BASE = "/api/financeiro/centro-de-custo";

export type ArquivoBaixado = { ok: true; nome: string; blob: Blob } | { ok: false; mensagem: string };

/** `POST /exportar`: o resumo dos projetos `ids`, na ordem em que vierem, no formato pedido. */
export async function baixarResumoDosProjetos(ids: readonly string[], formato: FormatoDoResumo): Promise<ArquivoBaixado> {
  try {
    const resposta = await fetch(`${BASE}/exportar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids, formato }) });
    if (!resposta.ok) return { ok: false, mensagem: lerErro(await resposta.json().catch(() => null), "Não foi possível exportar o resumo. Tente de novo.").mensagem };
    return { ok: true, nome: nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), nomeDoResumoPadrao(formato)), blob: await resposta.blob() };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor. Tente de novo." };
  }
}

/** Entrega o arquivo ao navegador (o arquivo salvo). */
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

export type VencimentosLidos = { ok: true; itens: VencimentoNaTela[] } | { ok: false; mensagem: string };

/** `GET /clientes/:id/vencimentos`: o que o cliente tem a receber e a pagar nos projetos, do mais próximo ao mais distante (até 4). */
export async function lerVencimentosDoCliente(clienteId: string, signal?: AbortSignal): Promise<VencimentosLidos> {
  try {
    const resposta = await fetch(`${BASE}/clientes/${encodeURIComponent(clienteId)}/vencimentos`, { signal: signal ?? null, cache: "no-store" });
    const corpo: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, mensagem: lerErro(corpo, "Não foi possível carregar os vencimentos.").mensagem };
    const lido = vencimentosDoClienteRespostaSchema.safeParse(corpo);
    if (!lido.success) return { ok: false, mensagem: "A resposta dos vencimentos veio fora do formato esperado." };
    return { ok: true, itens: lido.data.itens.map(vencimentoNaTela) };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor. Tente de novo." };
  }
}
