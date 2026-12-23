import { proxyar } from "../../../../../lib/proxy.ts";

/** O modelo da planilha de categorias, só com o cabeçalho. */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/categorias/importacao/modelo", resposta: "arquivo" });
}
