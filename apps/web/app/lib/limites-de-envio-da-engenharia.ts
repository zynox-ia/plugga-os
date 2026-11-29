import { ARQUIVO_DE_ORDEM_MAX_BYTES, DOCUMENTO_DE_OBRA_MAX_BYTES, PRINT_DA_CONFERENCIA_MAX_BYTES } from "@plugga/shared";

/**
 * O teto do corpo de cada envio de arquivo da Engenharia no proxy da web (PLU-365): o maior arquivo que a API aceita
 * mais uma folga para os outros campos do formulário e a moldura do multipart. Essas rotas ficam fora do matcher do
 * middleware (o Next 15 trunca em 10 MiB o corpo que ele clona), então é o proxy que conta os bytes reais.
 */
const FOLGA_DO_FORMULARIO_BYTES = 1024 * 1024;

export const CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES = ARQUIVO_DE_ORDEM_MAX_BYTES + FOLGA_DO_FORMULARIO_BYTES;
export const CORPO_MAXIMO_DO_DOCUMENTO_DA_OBRA_BYTES = DOCUMENTO_DE_OBRA_MAX_BYTES + FOLGA_DO_FORMULARIO_BYTES;
export const CORPO_MAXIMO_DA_CONFERENCIA_BYTES = PRINT_DA_CONFERENCIA_MAX_BYTES + FOLGA_DO_FORMULARIO_BYTES;
