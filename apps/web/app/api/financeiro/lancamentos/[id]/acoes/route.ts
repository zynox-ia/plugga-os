import { CORPO_MAXIMO_DO_ENVIO_DA_NOTA_BYTES } from "@plugga/shared";

import { proxyApiMutation, proxyar } from "../../../../../lib/proxy";

/**
 * Uma ação da etapa por requisição (aprovar, cancelar…); devolve o lançamento atualizado. "Registrar NF" pode vir em multipart
 * (`dados` com o JSON da ação e o `arquivo` da nota): o arquivo vai na mesma requisição da ação.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if ((request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return proxyar(request, { metodo: "POST", modelo: "/financeiro/lancamentos/:id/acoes", ids: { id }, corpo: "multipart", limiteDoCorpoBytes: CORPO_MAXIMO_DO_ENVIO_DA_NOTA_BYTES });
  }
  return proxyApiMutation(request, "POST", "/financeiro/lancamentos/:id/acoes", { id });
}
