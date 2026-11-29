import { CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES } from "../../../../../lib/limites-de-envio-da-engenharia";
import { proxyar } from "../../../../../lib/proxy";

type Contexto = { params: Promise<{ id: string }> };

/** Foto do laudo (multipart, campo `arquivo`); responde a ficha. */
export async function POST(request: Request, { params }: Contexto): Promise<Response> {
  const { id } = await params;
  return proxyar(request, { metodo: "POST", modelo: "/engenharia/ordens-de-servico/:id/fotos", ids: { id }, corpo: "multipart", limiteDoCorpoBytes: CORPO_MAXIMO_DA_FOTO_OU_DO_PDF_DA_ORDEM_BYTES });
}
