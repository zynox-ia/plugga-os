import {
  lancamentosDaLinhaSchema, relatorioCompletoSchema, relatorioSalvoSchema, resultadoDoRelatorioSchema, serieDoRelatorioSchema,
  type FormatoDaPagina, type RelatorioCompleto, type RelatorioSalvo, type ResultadoDoRelatorio, type SerieDoRelatorio, type TipoDeLancamento,
} from "@plugga/shared";

import {
  consultaDaDefinicao, consultaDaExportacao, lancamentoDoContrato, mensagemDoErro, nomeDoArquivoBaixado, resultadoDoContrato,
  type DefinicaoDaFicha, type FormatoDaExportacao, type LancamentoDaLinhaNaTela, type Resultado,
} from "../../../../lib/relatorios";

/**
 * As chamadas dos Detalhes do relatório à API (pelas rotas same-origin `/api/financeiro/relatorios`): ler o relatório salvo e o
 * resultado, os lançamentos de cada linha, apagar e baixar o arquivo. Cada uma devolve o problema em texto, nunca lança.
 */

const BASE = "/api/financeiro/relatorios";
const SEM_CONEXAO = "Sem conexão com o servidor. Tente de novo.";

export type Lido<T> = { ok: true; dados: T } | { ok: false; mensagem: string; status: number };

async function ler<T>(url: string, tratar: (corpo: unknown) => T | null, padrao: string, sinal?: AbortSignal): Promise<Lido<T>> {
  try {
    const resposta = await fetch(url, { cache: "no-store", ...(sinal ? { signal: sinal } : {}) });
    const corpo: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) return { ok: false, mensagem: mensagemDoErro(corpo, padrao), status: resposta.status };
    const dados = tratar(corpo);
    return dados === null ? { ok: false, mensagem: "A resposta do servidor não pôde ser lida.", status: 502 } : { ok: true, dados };
  } catch (erro) {
    if (erro instanceof DOMException && erro.name === "AbortError") throw erro;
    return { ok: false, mensagem: SEM_CONEXAO, status: 0 };
  }
}

export const lerRelatorioSalvo = (id: string, sinal?: AbortSignal) =>
  ler<RelatorioSalvo>(`${BASE}/salvos/${encodeURIComponent(id)}`, (c) => { const r = relatorioSalvoSchema.safeParse(c); return r.success ? r.data : null; }, "Não foi possível ler este relatório.", sinal);

/** O relatório calculado: em centavos para a tela e o contrato original (o fluxo, as fatias e a série usam as contas dele). */
export type ResultadoLido = { resultado: Resultado; bruto: ResultadoDoRelatorio };

export const lerResultado = (definicao: DefinicaoDaFicha, sinal?: AbortSignal) =>
  ler<ResultadoLido>(`${BASE}/resultado?${consultaDaDefinicao(definicao).toString()}`, (c) => {
    const r = resultadoDoRelatorioSchema.safeParse(c);
    return r.success ? { resultado: resultadoDoContrato(r.data), bruto: r.data } : null;
  }, "Não foi possível calcular este relatório.", sinal);

/** `GET /resultado/serie`: entradas e saídas por semana (ou por mês) do período, com os rótulos prontos. */
export const lerSerie = (definicao: DefinicaoDaFicha, sinal?: AbortSignal) =>
  ler<SerieDoRelatorio>(`${BASE}/resultado/serie?${consultaDaDefinicao(definicao).toString()}`, (c) => { const r = serieDoRelatorioSchema.safeParse(c); return r.success ? r.data : null; }, "Não foi possível calcular as semanas.", sinal);

export type LancamentoDoRelatorio = LancamentoDaLinhaNaTela;

/**
 * Os lançamentos de um grupo inteiro (todas as linhas dele), do mais recente ao mais antigo, lidos quando o grupo abre. A API
 * devolve até 500; `total` é a quantidade de todos.
 */
export function lerLancamentosDoGrupo(definicao: DefinicaoDaFicha, lado: TipoDeLancamento, chaveDoGrupo: string, sinal?: AbortSignal) {
  const consulta = consultaDaDefinicao(definicao);
  consulta.set("lado", lado);
  consulta.set("chaveDoGrupo", chaveDoGrupo);
  return ler<{ itens: LancamentoDoRelatorio[]; total: number }>(`${BASE}/resultado/lancamentos?${consulta.toString()}`, (c) => {
    const r = lancamentosDaLinhaSchema.safeParse(c);
    return r.success ? { itens: r.data.itens.map(lancamentoDoContrato), total: r.data.total } : null;
  }, "Não foi possível ler os lançamentos.", sinal);
}

/** `GET /salvos/:id/completo`: o relatório inteiro em páginas (as mesmas do PDF), no formato de página pedido. */
export const lerRelatorioCompleto = (id: string, pagina: FormatoDaPagina, sinal?: AbortSignal) =>
  ler<RelatorioCompleto>(`${BASE}/salvos/${encodeURIComponent(id)}/completo?pagina=${pagina}`, (c) => { const r = relatorioCompletoSchema.safeParse(c); return r.success ? r.data : null; }, "Não foi possível montar o relatório completo.", sinal);

/** `DELETE /salvos/:id` (a API responde 204; o banco recusa quem não é o autor nem a gerência). Devolve o problema, ou nulo. */
export async function apagarRelatorioSalvo(id: string): Promise<string | null> {
  try {
    const resposta = await fetch(`${BASE}/salvos/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (resposta.ok) return null;
    return mensagemDoErro(await resposta.json().catch(() => null), "Não foi possível excluir o relatório. Tente de novo.");
  } catch {
    return SEM_CONEXAO;
  }
}

/** Guarda a definição do relatório como modelo da equipe (`POST /salvos`, espécie `modelo`). Devolve o problema, ou nulo. */
export async function salvarComoModeloDaEquipe(relatorio: Pick<RelatorioSalvo, "nome" | "modelo" | "filtros" | "periodo">): Promise<string | null> {
  try {
    const resposta = await fetch(`${BASE}/salvos`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ especie: "modelo", nome: relatorio.nome, modelo: relatorio.modelo, filtros: relatorio.filtros, periodo: relatorio.periodo }),
    });
    if (resposta.ok) return null;
    return mensagemDoErro(await resposta.json().catch(() => null), "Não foi possível salvar o modelo. Tente de novo.");
  } catch {
    return SEM_CONEXAO;
  }
}

/** O nome do parâmetro da exportação que escolhe o formato da página (`pagina=apresentacao|a4`, só no PDF). */
export const PARAMETRO_DO_FORMATO_DA_PAGINA = "pagina";

/**
 * Baixa o arquivo do relatório: do salvo (`salvos/:id/exportar`) ou, com `recorte`, da definição que a ficha mostra (período já
 * resolvido, para o arquivo ser o mesmo recorte). Devolve o problema em texto, ou nulo quando o arquivo foi entregue ao navegador.
 */
export async function baixarRelatorio(opcoes: { relatorio: Pick<RelatorioSalvo, "id" | "nome">; formato: FormatoDaExportacao; pagina?: FormatoDaPagina; recorte?: DefinicaoDaFicha }): Promise<string | null> {
  const { relatorio, formato, pagina, recorte } = opcoes;
  const consulta = recorte ? consultaDaExportacao(recorte, formato, relatorio.nome) : new URLSearchParams({ formato });
  if (formato === "pdf" && pagina) consulta.set(PARAMETRO_DO_FORMATO_DA_PAGINA, pagina);
  const url = recorte ? `${BASE}/exportar?${consulta.toString()}` : `${BASE}/salvos/${encodeURIComponent(relatorio.id)}/exportar?${consulta.toString()}`;
  try {
    const resposta = await fetch(url, { cache: "no-store" });
    if (!resposta.ok) return mensagemDoErro(await resposta.json().catch(() => null), "Não foi possível gerar o arquivo. Tente de novo.");
    entregarAoNavegador(await resposta.blob(), nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), `relatorio.${formato}`));
    return null;
  } catch {
    return SEM_CONEXAO;
  }
}

function entregarAoNavegador(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
