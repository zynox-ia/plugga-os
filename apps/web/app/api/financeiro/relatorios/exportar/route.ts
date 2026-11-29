import { proxyar } from "../../../../lib/proxy.ts";

/** O arquivo de um relatório ainda não salvo: a definição vai na query, a mesma do resultado (PLU-360). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/exportar", consulta: new URL(request.url).search, resposta: "arquivo", tempoMaximoMs: 60_000, semCache: true });
}
