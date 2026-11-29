import { notFound } from "next/navigation";

import { EstadoDaApi } from "../../../components/estado-da-api";
import { PaginaDoProjeto } from "../../../components/financeiro/pagina-do-projeto";
import { fetchProjetoDoCentroDeCusto } from "../../../lib/api";
import { acoesDoCentroDeCusto, ehIdDeProjeto, hrefDoProjeto, projetoDoContrato, ROTA_DO_CENTRO_DE_CUSTO } from "../../../lib/centro-de-custo";
import { exigirPagina } from "../../../lib/exigir-pagina";

/**
 * O centro de custo de um projeto em página inteira (PLU-362), a mesma ficha do modal com todas as seções numa
 * rolagem só. O endereço é o id do projeto: um valor que não é id, ou um projeto que a API não conhece ou a
 * sessão não lê, é 404; outra falha de leitura é um estado de erro, com o caminho de volta à lista.
 */
export default async function ProjetoDoCentroDeCustoPage({ params }: { params: Promise<{ projeto: string }> }) {
  const { projeto: id } = await params;
  const sessao = await exigirPagina(hrefDoProjeto(id));
  if (!ehIdDeProjeto(id)) notFound();
  const resposta = await fetchProjetoDoCentroDeCusto(id);
  if (!resposta.ok) {
    if (resposta.erro.tipo === "naoEncontrado") notFound();
    return <EstadoDaApi erro={resposta.erro} eyebrow="Centro de custo" voltar={{ href: ROTA_DO_CENTRO_DE_CUSTO, rotulo: "Voltar ao Centro de custo" }} />;
  }
  return <PaginaDoProjeto projeto={projetoDoContrato(resposta.dados.projeto)} acoes={acoesDoCentroDeCusto(sessao.acesso)} />;
}
