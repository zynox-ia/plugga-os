import { LIMITE_DO_ARQUIVO_DA_IMPORTACAO } from "@plugga/shared";

import { proxyar } from "../../../../../lib/proxy.ts";

/** Confere a planilha de categorias sem gravar (multipart: `arquivo` e `empresa`). */
export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/categorias/importacao/conferencia", corpo: "multipart", limiteDoCorpoBytes: LIMITE_DO_ARQUIVO_DA_IMPORTACAO + 64 * 1024 });
}
