import { proxyar } from "../../../../lib/proxy";

/** Define a meta da empresa (`{ quarterlyGoal: "4400000" }`) ou a remove (`{ quarterlyGoal: null }`). Só a gestão do CRM. */
export async function PUT(request: Request, { params }: { params: Promise<{ companyId: string }> }): Promise<Response> {
  const { companyId } = await params;
  return proxyar(request, { metodo: "PUT", modelo: "/pipelines/meta-da-previsao/:companyId", ids: { companyId } });
}
