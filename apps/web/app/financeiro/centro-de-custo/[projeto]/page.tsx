import { notFound } from "next/navigation";

import { PaginaDoProjeto } from "../../../components/financeiro/pagina-do-projeto";
import { exigirPagina } from "../../../lib/exigir-pagina";
import { hrefDoProjeto } from "../../../lib/prototipo-centro-de-custo";

/**
 * O centro de custo de um projeto em página inteira (PLU-362), PROTÓTIPO com dados
 * de exemplo; só no desenvolvimento e nos testes. A primeira forma, mantida para o
 * André comparar com a ficha em modal (`/financeiro/centro-de-custo?projeto=<id>`).
 * Os exemplos chegam por `import()` dentro do ramo do NODE_ENV escrito por extenso,
 * para não existirem no build de produção (ver a página da lista).
 */
export default async function ProjetoDoCentroDeCustoPage({ params }: { params: Promise<{ projeto: string }> }) {
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    const { projeto: id } = await params;
    // A guarda vem antes de qualquer leitura, inclusive a dos exemplos.
    await exigirPagina(hrefDoProjeto(id));
    const { PROJETOS_DE_EXEMPLO, projetoDeExemplo } = await import("../../../lib/prototipo-centro-de-custo-exemplos");
    const projeto = projetoDeExemplo(id);
    if (!projeto) notFound();
    const outros = PROJETOS_DE_EXEMPLO.filter((p) => p.cliente.id === projeto.cliente.id && p.id !== projeto.id);
    return <PaginaDoProjeto projeto={projeto} outros={outros} />;
  }
  notFound();
}
