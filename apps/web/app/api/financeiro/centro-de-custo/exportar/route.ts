import { PRAZO_DO_ZIP_MS } from "../../../../lib/cobranca-manual.ts";
import { proxyar } from "../../../../lib/proxy.ts";

/** "Exportar resumo" dos projetos marcados no Centro de custo: o PDF ou o CSV. O corpo é `{ ids, formato }`; a resposta é o stream do arquivo. */
export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "/financeiro/centro-de-custo/exportar", resposta: "arquivo", tempoMaximoMs: PRAZO_DO_ZIP_MS, semCache: true });
}
