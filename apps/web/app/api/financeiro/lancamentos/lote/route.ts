import { proxyApiMutation } from "../../../../lib/proxy";

/** A mesma ação em vários lançamentos da lista (aprovar, registrar pagamento, mudar responsável), um a um, com o resultado de cada. */
export async function POST(request: Request): Promise<Response> {
  return proxyApiMutation(request, "POST", "/financeiro/lancamentos/lote");
}
