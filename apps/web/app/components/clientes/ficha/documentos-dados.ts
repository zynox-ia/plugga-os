import {
  LEAD_DOCUMENT_MAX_BYTES,
  clientDocumentsResponseSchema,
  leadDocumentSchema,
  listDealsResponseSchema,
  listPipelinesResponseSchema,
  type LeadDocument,
  type LeadDocumentCategory,
} from "@plugga/shared";

import { enviar, lerErro } from "../../../lib/clientes";
import { tamanhoDocumento } from "../../../lib/documentos-lead";

/**
 * Dados da aba Documentos da ficha do cliente. Não existe documento direto no cliente: os arquivos vivem nos
 * negócios (`/leads/:dealId/documentos`). A lista vem de `GET clientes/:id/documentos`, que junta os dos negócios do cliente;
 * o envio continua pelo negócio.
 */

export type NegocioDoCliente = { id: string; titulo: string };
export type DocumentoDoCliente = LeadDocument & { negocio: NegocioDoCliente };

export type GrupoDeDocumentos = "todos" | "contratos" | "cliente";

/** Rótulos das categorias da API (Figma: Proposta, Energia, Cadastro; contrato e procuração são uma categoria só). */
export const ROTULO_DA_CATEGORIA: Record<LeadDocumentCategory, string> = {
  proposta: "Proposta",
  conta_de_energia: "Energia",
  documento_do_cliente: "Cadastro",
  procuracao_contrato: "Procuração/contrato",
  outros: "Outros",
};

export const GRUPO_DA_CATEGORIA: Record<LeadDocumentCategory, Exclude<GrupoDeDocumentos, "todos">> = {
  proposta: "contratos",
  procuracao_contrato: "contratos",
  conta_de_energia: "cliente",
  documento_do_cliente: "cliente",
  outros: "cliente",
};

export const FORMATOS_ACEITOS = ".pdf,.jpg,.jpeg,.png";
const EXTENSOES_ACEITAS = /\.(pdf|jpe?g|png)$/i;

export function formatoDoDocumento(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime === "image/jpeg") return "JPG";
  if (mime === "image/png") return "PNG";
  if (mime.includes("wordprocessingml")) return "DOCX";
  if (mime.includes("spreadsheetml")) return "XLSX";
  return "Arquivo";
}

export function totalEmBytes(documentos: readonly Pick<LeadDocument, "sizeBytes">[]): string {
  return tamanhoDocumento(documentos.reduce((soma, d) => soma + d.sizeBytes, 0));
}

export const enderecoDoDocumento = (d: Pick<LeadDocument, "id" | "dealId">, parte: "download" | "preview"): string => `/api/leads/${d.dealId}/documentos/${d.id}/${parte}`;

/** Motivo de o arquivo não poder ser anexado, ou null. */
export function problemaDoArquivo(arquivo: Pick<File, "name" | "size">): string | null {
  if (!EXTENSOES_ACEITAS.test(arquivo.name)) return "Formato não aceito. Use PDF, JPG ou PNG.";
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.size > LEAD_DOCUMENT_MAX_BYTES) return "O arquivo passa de 25 MB.";
  return null;
}

export type ResultadoDosDocumentos =
  | { tipo: "ok"; documentos: DocumentoDoCliente[] }
  | { tipo: "sem_acesso" }
  | { tipo: "erro"; mensagem: string };

/** Documentos prontos e não arquivados de todos os negócios do cliente (`GET clientes/:id/documentos`, do mais recente ao mais antigo). */
export async function carregarDocumentosDoCliente(clienteId: string, signal?: AbortSignal): Promise<ResultadoDosDocumentos> {
  const resposta = await enviar<unknown>(`/api/clientes/${clienteId}/documentos`, "GET", undefined, signal);
  if (!resposta.ok) return resposta.erro.codigo === "ACESSO_NEGADO" ? { tipo: "sem_acesso" } : { tipo: "erro", mensagem: resposta.erro.mensagem };
  const lido = clientDocumentsResponseSchema.safeParse(resposta.dados);
  if (!lido.success) return { tipo: "erro", mensagem: "Não foi possível interpretar os documentos." };
  return { tipo: "ok", documentos: lido.data.documents.map((d): DocumentoDoCliente => ({ ...d, negocio: { id: d.negocio.id, titulo: d.negocio.title } })) };
}

/**
 * Negócios do cliente, só para o envio (o documento vai ao negócio mais recente; o Figma não pergunta o negócio).
 * Não há endpoint por cliente: percorre os pipelines ativos e fica com os negócios do `clienteId`.
 */
export async function carregarNegociosParaEnvio(clienteId: string, signal?: AbortSignal): Promise<NegocioDoCliente[]> {
  const pipelines = await enviar<unknown>("/api/pipelines", "GET", undefined, signal);
  const lidos = pipelines.ok ? listPipelinesResponseSchema.safeParse(pipelines.dados) : null;
  if (!lidos?.success) return [];
  const ativos = lidos.data.pipelines.filter((p) => !p.archivedAt && p.dealCount > 0);
  const listas = await Promise.all(ativos.map(async (pipeline) => {
    const resposta = await enviar<unknown>(`/api/leads?${new URLSearchParams({ pipelineId: pipeline.id, status: "all" }).toString()}`, "GET", undefined, signal);
    const negocios = resposta.ok ? listDealsResponseSchema.safeParse(resposta.dados) : null;
    return negocios?.success ? negocios.data.deals.filter((d) => d.client?.id === clienteId) : [];
  }));
  return listas.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((d) => ({ id: d.id, titulo: d.title }));
}

/** Arquivar o documento (é o "excluir" da tela: o arquivo sai da lista e fica preservado no servidor). */
export async function arquivarDocumento(documento: DocumentoDoCliente): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const resposta = await enviar<unknown>(`/api/leads/${documento.dealId}/documentos/${documento.id}/arquivar`, "POST", {});
  if (!resposta.ok) return { ok: false, mensagem: resposta.erro.mensagem };
  const lido = leadDocumentSchema.safeParse(resposta.dados);
  if (!lido.success || !lido.data.archivedAt) return { ok: false, mensagem: "Não foi possível confirmar a exclusão. Atualize a lista para conferir." };
  return { ok: true };
}

export type EnvioEmCurso = { cancelar: () => void; resultado: Promise<{ ok: true; documento: LeadDocument } | { ok: false; mensagem: string; cancelado?: boolean }> };

/** Envia um arquivo ao negócio com progresso real (XMLHttpRequest, porque `fetch` não informa o envio). */
export function enviarDocumento(dealId: string, arquivo: File, categoria: LeadDocumentCategory, aoProgredir: (percentual: number) => void): EnvioEmCurso {
  const xhr = new XMLHttpRequest();
  const resultado = new Promise<{ ok: true; documento: LeadDocument } | { ok: false; mensagem: string; cancelado?: boolean }>((resolver) => {
    xhr.open("POST", `/api/leads/${dealId}/documentos`);
    xhr.upload.onprogress = (evento) => { if (evento.lengthComputable) aoProgredir(Math.min(99, Math.round((evento.loaded / evento.total) * 100))); };
    xhr.onerror = () => resolver({ ok: false, mensagem: "Sem conexão. Tente de novo." });
    xhr.onabort = () => resolver({ ok: false, mensagem: "Envio cancelado.", cancelado: true });
    xhr.onload = () => {
      let dados: unknown = null;
      try { dados = JSON.parse(xhr.responseText); } catch { /* resposta sem JSON */ }
      if (xhr.status < 200 || xhr.status >= 300) { resolver({ ok: false, mensagem: lerErro(dados, "Não foi possível enviar o arquivo.").mensagem }); return; }
      const lido = leadDocumentSchema.safeParse(dados);
      if (!lido.success || lido.data.dealId !== dealId) { resolver({ ok: false, mensagem: "Resposta incompleta. Atualize a lista para conferir se o arquivo foi enviado." }); return; }
      aoProgredir(100);
      resolver({ ok: true, documento: lido.data });
    };
    const corpo = new FormData();
    corpo.append("arquivo", arquivo);
    corpo.append("category", categoria);
    xhr.send(corpo);
  });
  return { cancelar: () => xhr.abort(), resultado };
}
