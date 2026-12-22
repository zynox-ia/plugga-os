import { proxyar } from "../../../../../lib/proxy.ts";

/** As entradas e saídas por semana (ou por mês) do período do relatório: o gráfico da aba Entradas dos Detalhes (PLU-360). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/resultado/serie", consulta: new URL(request.url).search, semCache: true });
}
