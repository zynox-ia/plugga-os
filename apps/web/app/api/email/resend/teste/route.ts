import { proxyar } from "../../../../lib/proxy";

/** E-mail de teste do Resend: só sai por clique do desenvolvedor; a API devolve o status. */
export async function POST(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "POST", modelo: "email/resend/teste" });
}
