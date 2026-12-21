import { FOTO_DO_PERFIL_MAX_BYTES } from "@plugga/shared";

import { proxyar } from "../../../../lib/proxy";

export function GET(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "GET", modelo: "/auth/perfil/foto", resposta: "arquivo" });
}

export function PUT(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "PUT", modelo: "/auth/perfil/foto", corpo: "multipart", limiteDoCorpoBytes: FOTO_DO_PERFIL_MAX_BYTES + 65_536, semCache: true });
}

export function DELETE(request: Request): Promise<Response> {
  return proxyar(request, { metodo: "DELETE", modelo: "/auth/perfil/foto", semCache: true });
}
