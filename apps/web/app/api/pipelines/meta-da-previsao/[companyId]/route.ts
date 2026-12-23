import { companyKeySchema } from "@plugga/shared";

import { proxyar } from "../../../../lib/proxy.ts";

/**
 * Define a meta da empresa (`{ quarterlyGoal: "4400000" }`) ou a remove (`{ quarterlyGoal: null }`). Só a gestão do CRM.
 * A chave da empresa não é um id, então o proxy não a aceita como `:companyId`: ela é conferida contra o catálogo
 * de empresas e entra no caminho já validada.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ companyId: string }> }): Promise<Response> {
  const empresa = companyKeySchema.safeParse((await params).companyId);
  if (!empresa.success) return Response.json({ codigo: "REQUISICAO_INVALIDA", message: "empresa inválida" }, { status: 400 });
  return proxyar(request, { metodo: "PUT", modelo: `/pipelines/meta-da-previsao/${empresa.data}` });
}
