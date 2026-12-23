import { proxyar } from "../../../lib/proxy.ts";

/** Possível duplicidade ao criar lead (`?email=&phone=&document=&excludeDealId=`): só avisa, nunca bloqueia. */
export async function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/leads/duplicidade", consulta: new URL(request.url).search });
}
