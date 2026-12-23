import { lerErro } from "./clientes.ts";
import { nomeDoArquivoBaixado } from "./centro-de-custo-tela.ts";
import { montarZip } from "./zip-simples.ts";
import { nomeDoArquivoDoRelatorio, type FormatoDoLote } from "./relatorios-tela.ts";

/**
 * Relatórios, no navegador: baixa o arquivo de um ou de vários relatórios salvos pela rota same-origin `GET /api/financeiro/relatorios/salvos/:id/exportar`.
 * Um relatório baixa o arquivo como a API o manda; vários viram um .zip (sem compressão: PDF e CSV já vêm prontos) com um arquivo por relatório.
 */

const BASE = "/api/financeiro/relatorios/salvos";
const SIMULTANEOS = 3;

export type ArquivoDoLote = { ok: true; nome: string; blob: Blob; baixados: number; falhas: number } | { ok: false; mensagem: string };

type Lido = { ok: true; nome: string; bytes: Uint8Array } | { ok: false; mensagem: string };

async function lerUm(id: string, formato: FormatoDoLote, padrao: string): Promise<Lido> {
  try {
    const resposta = await fetch(`${BASE}/${encodeURIComponent(id)}/exportar?formato=${formato}`, { cache: "no-store" });
    if (!resposta.ok) return { ok: false, mensagem: lerErro(await resposta.json().catch(() => null), "Não foi possível exportar o relatório.").mensagem };
    return { ok: true, nome: nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), padrao), bytes: new Uint8Array(await resposta.arrayBuffer()) };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor." };
  }
}

/** Baixa os relatórios `escolhidos` no formato pedido: o arquivo dele, se for um; um .zip, se forem vários. Os que falham ficam de fora e são contados. */
export async function baixarRelatorios(escolhidos: readonly { id: string; nome: string }[], formato: FormatoDoLote): Promise<ArquivoDoLote> {
  const lidos: Lido[] = new Array(escolhidos.length);
  let proximo = 0;
  const trabalhar = async () => {
    for (let i = proximo++; i < escolhidos.length; i = proximo++) lidos[i] = await lerUm(escolhidos[i]!.id, formato, `${escolhidos[i]!.nome}.${formato}`);
  };
  await Promise.all(Array.from({ length: Math.min(SIMULTANEOS, escolhidos.length) }, trabalhar));

  const boas = lidos.flatMap((l, i) => (l.ok ? [{ ...l, relatorio: escolhidos[i]! }] : []));
  const falhas = lidos.length - boas.length;
  if (boas.length === 0) return { ok: false, mensagem: lidos.flatMap((l) => (l.ok ? [] : [l.mensagem]))[0] ?? "Não foi possível exportar os relatórios. Tente de novo." };
  if (boas.length === 1 && escolhidos.length === 1) {
    const um = boas[0]!;
    return { ok: true, nome: um.nome, blob: new Blob([um.bytes as BlobPart], { type: formato === "pdf" ? "application/pdf" : "text/csv" }), baixados: 1, falhas };
  }
  const usados = new Set<string>();
  const zip = montarZip(boas.map((b) => ({ nome: nomeDoArquivoDoRelatorio(b.relatorio.nome, formato, usados), bytes: b.bytes })));
  return { ok: true, nome: formato === "pdf" ? "relatorios-pdf.zip" : "relatorios-csv.zip", blob: new Blob([zip as BlobPart], { type: "application/zip" }), baixados: boas.length, falhas };
}
