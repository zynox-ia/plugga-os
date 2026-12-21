import { proxyar } from "../../../lib/proxy";

/** Meta do trimestre da Previsão, uma por empresa (`quarterlyGoal` nulo enquanto não definida). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/pipelines/meta-da-previsao" });
}
