import {
  cobrancasDoClienteSchema,
  lancamentoSchema,
  listarLancamentosRespostaSchema,
  type AnexoDoLancamento,
  type FormaDoLancamento,
  type Lancamento,
  type LancamentoResumo,
} from "@plugga/shared";

import { enviar } from "../../../lib/clientes";
import { dataEmManaus, diaLegivel, hojeEmManaus } from "../../../lib/compras";

/**
 * Dados da aba Financeiro da ficha do cliente. As cobranças são as entradas do cliente em
 * `GET financeiro/lancamentos?clientId=` (a forma de pagamento já vem no resumo). Anexos e histórico só vêm
 * no detalhe (`GET financeiro/lancamentos/:id`), buscado por cobrança.
 */

export type SituacaoDaCobranca = "paga" | "vencida" | "em_aberto";

export const ROTULO_DA_SITUACAO: Record<SituacaoDaCobranca, string> = {
  paga: "Paga",
  vencida: "Vencida",
  em_aberto: "Em aberto",
};

export const ROTULO_DA_FORMA: Record<FormaDoLancamento, string> = {
  pix: "Pix",
  boleto: "Boleto",
  cartao_credito: "Cartão de crédito",
  transferencia: "Transferência",
  debito_automatico: "Débito automático",
};

const ETAPAS_LIQUIDADAS = new Set(["recebida", "conciliada"]);

/** Paga (recebida ou conciliada) > vencida (prazo vencido) > em aberto. */
export function situacaoDaCobranca(c: Pick<LancamentoResumo, "etapa" | "prazo">): SituacaoDaCobranca {
  if (ETAPAS_LIQUIDADAS.has(c.etapa)) return "paga";
  if (c.prazo?.situacao === "vencido") return "vencida";
  return "em_aberto";
}

/** Texto sob a data de vencimento: "Há 4 dias", "Em 27 dias", "Vence hoje" ou "Pagamento confirmado". */
export function textoDoPrazo(c: Pick<LancamentoResumo, "etapa" | "prazo">): string | null {
  if (ETAPAS_LIQUIDADAS.has(c.etapa)) return "Pagamento confirmado";
  if (!c.prazo) return null;
  const dias = Math.abs(c.prazo.dias);
  const unidade = dias === 1 ? "dia" : "dias";
  if (c.prazo.situacao === "vencido") return `Há ${dias} ${unidade}`;
  if (c.prazo.situacao === "vence_hoje") return "Vence hoje";
  return `Em ${dias} ${unidade}`;
}

export type Cobranca = { resumo: LancamentoResumo; detalhe: Lancamento | null };

const centavos = (valor: string): number => Math.round(Number(valor) * 100);

/** Valores em centavos. `null` = a API ainda não entrega (o Figma desenha o campo; a tela mostra "—"). */
export type ResumoDasCobrancas = {
  recebido: number;
  emAberto: number | null;
  vencido: number | null;
  /** Menor vencimento ainda por vir entre as que não foram pagas. */
  proximoVencimento: string | null;
};

/**
 * Recebido e próximo vencimento saem da lista de cobranças (não há endpoint de recebido por cliente).
 * Em aberto e vencido vêm de `GET financeiro/clientes/:id/cobrancas` (`emAberto` inclui as vencidas).
 */
export function resumirCobrancas(
  cobrancas: readonly Pick<LancamentoResumo, "etapa" | "prazo" | "valor" | "valorRecebido" | "vencimento" | "cancelado">[],
  totais: { emAberto: string; vencidas: string } | null,
  hoje: string = hojeEmManaus(),
): ResumoDasCobrancas {
  const resumo: ResumoDasCobrancas = {
    recebido: 0,
    emAberto: totais ? centavos(totais.emAberto) - centavos(totais.vencidas) : null,
    vencido: totais ? centavos(totais.vencidas) : null,
    proximoVencimento: null,
  };
  for (const c of cobrancas) {
    if (c.cancelado) continue;
    const situacao = situacaoDaCobranca(c);
    // A parcial soma o que já entrou; o que falta está em `totais`.
    if (situacao === "paga" || c.valorRecebido) resumo.recebido += centavos(c.valorRecebido ?? c.valor);
    if (situacao === "paga") continue;
    if (situacao === "em_aberto" && c.vencimento >= hoje && (!resumo.proximoVencimento || c.vencimento < resumo.proximoVencimento)) resumo.proximoVencimento = c.vencimento;
  }
  return resumo;
}

export const reais = (centavosDoValor: number | null, inteiro = false): string => centavosDoValor === null ? "—" : 
(centavosDoValor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", ...(inteiro ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {}) });

export const percentual = (parte: number | null, total: number): string => (parte === null ? "—" : `${total > 0 ? Math.round((parte / total) * 100) : 0}%`);

/** O arquivo que o botão Baixar entrega: boleto se houver, senão o comprovante, senão a NF. */
export function arquivoParaBaixar(detalhe: Lancamento | null): AnexoDoLancamento | null {
  if (!detalhe) return null;
  const atuais = detalhe.arquivos.filter((a) => !a.substituido);
  for (const tipo of ["boleto", "comprovante", "nf"] as const) {
    const achado = atuais.find((a) => a.tipo === tipo);
    if (achado) return achado;
  }
  return atuais[0] ?? null;
}

export const ROTULO_DO_ANEXO: Record<string, string> = { boleto: "boleto", comprovante: "comprovante", nf: "nota fiscal" };

export const enderecoDoAnexo = (anexo: AnexoDoLancamento): string => `/api${anexo.url}`;

export const competenciaLegivel = (competencia: string | null): string | null => (competencia ? competencia.split("-").reverse().join("/") : null);

export { dataEmManaus, diaLegivel };

export type ResultadoDasCobrancas =
  | { tipo: "ok"; cobrancas: Cobranca[]; totais: { emAberto: string; vencidas: string } | null }
  | { tipo: "sem_acesso" }
  | { tipo: "erro"; mensagem: string };

/** Busca as cobranças (entradas) do cliente e, em paralelo, o detalhe de cada uma (no máximo 40). */
export async function carregarCobrancas(cliente: { id: string }, signal?: AbortSignal): Promise<ResultadoDasCobrancas> {
  const consulta = new URLSearchParams({ clientId: cliente.id });
  const [resposta, totaisBrutos] = await Promise.all([
    enviar<unknown>(`/api/financeiro/lancamentos?${consulta.toString()}`, "GET", undefined, signal),
    enviar<unknown>(`/api/financeiro/clientes/${cliente.id}/cobrancas`, "GET", undefined, signal),
  ]);
  const lidos = totaisBrutos.ok ? cobrancasDoClienteSchema.safeParse(totaisBrutos.dados) : null;
  const totais = lidos?.success ? { emAberto: lidos.data.emAberto.valor, vencidas: lidos.data.vencidas.valor } : null;
  if (!resposta.ok) {
    // Sem o departamento Financeiro a API responde ACESSO_NEGADO.
    return resposta.erro.codigo === "ACESSO_NEGADO"
      ? { tipo: "sem_acesso" }
      : { tipo: "erro", mensagem: resposta.erro.mensagem };
  }
  const lista = listarLancamentosRespostaSchema.safeParse(resposta.dados);
  if (!lista.success) return { tipo: "erro", mensagem: "Não foi possível interpretar a lista de cobranças." };
  const doCliente = lista.data.itens.filter((c) => !c.cancelado);
  const cobrancas = await Promise.all(doCliente.map(async (resumo, indice): Promise<Cobranca> => {
    if (indice >= 40) return { resumo, detalhe: null };
    const detalhe = await enviar<unknown>(`/api/financeiro/lancamentos/${resumo.id}`, "GET", undefined, signal);
    const lido = detalhe.ok ? lancamentoSchema.safeParse(detalhe.dados) : null;
    return { resumo, detalhe: lido?.success ? lido.data : null };
  }));
  return { tipo: "ok", cobrancas, totais };
}
