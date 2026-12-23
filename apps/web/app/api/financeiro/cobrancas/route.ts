import { proxyApiMutation, proxyar } from "../../../lib/proxy";

/** Nova cobrança manual (PLU-337): uma por cliente, empresa e competência; a repetida é 409 com o código da existente. */
export async function POST(request: Request): Promise<Response> {
  if ((request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return proxyar(request, { metodo: "POST", modelo: "/financeiro/cobrancas", corpo: "multipart" });
  }
  return proxyApiMutation(request, "POST", "/financeiro/cobrancas");
}
