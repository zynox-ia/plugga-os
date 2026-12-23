import { proxyar } from "../../../lib/proxy.ts";

/** Salva os grupos de uma empresa e um tipo (só a gerência do Financeiro; a API confere). */
export async function PUT(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "PUT", modelo: "/financeiro/grupos" });
}
