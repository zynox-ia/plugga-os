import { proxyApiMutation } from "../../../../lib/proxy.ts";

/** Cria um relatório ou um modelo da equipe (PLU-360); a lista vem direto do servidor, sem proxy. */
export async function POST(request: Request): Promise<Response> {
  return proxyApiMutation(request, "POST", "/financeiro/relatorios/salvos", undefined, true);
}
