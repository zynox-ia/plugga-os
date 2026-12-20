import { ASSINATURA_MAX_BYTES } from "@plugga/shared";
import { proxyar } from "../../../../../../lib/proxy";

type Contexto = { params: Promise<{ id: string; papel: string }> };
export async function POST(request: Request, { params }: Contexto): Promise<Response> {
  const { id, papel } = await params;
  if (papel !== "tecnico" && papel !== "representante") return Response.json({ message: "Assinatura inválida." }, { status: 400 });
  return proxyar(request, { metodo: "POST", modelo: `/engenharia/ordens-de-servico/:id/assinaturas-visita/${papel}`, ids: { id }, corpo: "multipart", limiteDoCorpoBytes: ASSINATURA_MAX_BYTES + 65_536, semCache: true });
}
