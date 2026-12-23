import { PRAZO_DO_ZIP_MS } from "../../../../lib/cobranca-manual";
import { proxyar } from "../../../../lib/proxy";

/** "Baixar arquivos" das notas marcadas na lista: o .zip com os PDF e XML (PLU-361). O corpo é `{ ids, formato }`; a resposta é o stream do .zip. */
export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/notas-fiscais/arquivos", resposta: "arquivo", tempoMaximoMs: PRAZO_DO_ZIP_MS, semCache: true });
}
