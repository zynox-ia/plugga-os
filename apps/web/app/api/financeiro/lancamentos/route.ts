import { proxyApiMutation, proxyar } from "../../../lib/proxy";

/** Lista dos lançamentos (com o resumo dos metric cards) e a nova conta a pagar avulsa (PLU-336). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/lancamentos", consulta: new URL(request.url).search });
}

export async function POST(request: Request): Promise<Response> {
  // Com o comprovante, o envio é multipart (`dados` com o JSON e o `arquivo`): o lançamento e o anexo nascem juntos.
  if ((request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return proxyar(request, { metodo: "POST", modelo: "/financeiro/lancamentos", corpo: "multipart" });
  }
  return proxyApiMutation(request, "POST", "/financeiro/lancamentos");
}
