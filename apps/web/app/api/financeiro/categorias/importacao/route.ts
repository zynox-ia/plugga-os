import { LIMITE_DO_ARQUIVO_DA_IMPORTACAO } from "@plugga/shared";

import { proxyar } from "../../../../lib/proxy.ts";

/** Grava as categorias novas da planilha (multipart: `arquivo` e `empresa`). A folga é a do envelope do multipart. */
export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/categorias/importacao", corpo: "multipart", limiteDoCorpoBytes: LIMITE_DO_ARQUIVO_DA_IMPORTACAO + 64 * 1024 });
}
