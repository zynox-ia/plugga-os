import { leadDocumentCategories, type LeadDocumentCategory } from "@plugga/shared";
import { File, FileSignature, FileText, Paperclip, Zap } from "lucide-react";
import { CATEGORIAS_DOCUMENTOS } from "../../lib/documentos-lead";
import type { OpcaoDoSeletor } from "./campos-da-ficha";

const ICONES_CATEGORIAS = {
  proposta: FileText,
  conta_de_energia: Zap,
  documento_do_cliente: File,
  procuracao_contrato: FileSignature,
  outros: Paperclip,
} as const;

/** Opções do seletor de categoria dos documentos do lead (valor, rótulo e ícone). */
export const OPCOES_CATEGORIAS_DOCUMENTOS: OpcaoDoSeletor[] = leadDocumentCategories.map((categoria: LeadDocumentCategory) => ({
  valor: categoria, rotulo: CATEGORIAS_DOCUMENTOS[categoria], icone: ICONES_CATEGORIAS[categoria],
}));
