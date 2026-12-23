import { proxyApiMutation, proxyar } from "../../../../lib/proxy.ts";

/** Os relatórios ou os modelos da equipe (`?especie=`): a janela Novo relatório lê os modelos da equipe daqui (PLU-360). */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/financeiro/relatorios/salvos", consulta: new URL(request.url).search, semCache: true });
}

/** Cria um relatório ou um modelo da equipe (PLU-360). */
export async function POST(request: Request): Promise<Response> {
  return proxyApiMutation(request, "POST", "/financeiro/relatorios/salvos", undefined, true);
}
