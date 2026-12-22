import { redirect } from "next/navigation";

import { ehIdDeProjeto, hrefDoProjeto, ROTA_DO_CENTRO_DE_CUSTO } from "../../../lib/centro-de-custo";
import { exigirPagina } from "../../../lib/exigir-pagina";

/**
 * O endereço antigo do projeto em página inteira: o centro de custo de um projeto abre agora em janela por cima da
 * lista (`?projeto=<id>`), então este endereço só leva até lá. Um valor que não é id vai para a lista.
 */
export default async function ProjetoDoCentroDeCustoPage({ params }: { params: Promise<{ projeto: string }> }) {
  const { projeto: id } = await params;
  await exigirPagina(hrefDoProjeto(id));
  redirect(ehIdDeProjeto(id) ? `${ROTA_DO_CENTRO_DE_CUSTO}?projeto=${encodeURIComponent(id)}` : ROTA_DO_CENTRO_DE_CUSTO);
}
