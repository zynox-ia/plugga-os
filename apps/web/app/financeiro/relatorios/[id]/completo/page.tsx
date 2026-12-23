import { notFound } from "next/navigation";

import { RelatorioCompleto } from "../../../../components/financeiro/relatorios/detalhes/relatorio-completo";
import { exigirPagina } from "../../../../lib/exigir-pagina";
import { ROTA_DOS_RELATORIOS } from "../../../../lib/relatorios";

const ID_DE_RELATORIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O relatório completo para folhear (Figma 07O): a tela cheia com as folhas do relatório, as mesmas do PDF. `exigirPagina` confere a sessão e
 * a tela Relatórios; um endereço com id que não é de relatório vira "não encontrado".
 */
export default async function RelatorioCompletoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await exigirPagina(ROTA_DOS_RELATORIOS);
  if (!ID_DE_RELATORIO.test(id)) notFound();
  return <RelatorioCompleto relatorioId={id} />;
}
