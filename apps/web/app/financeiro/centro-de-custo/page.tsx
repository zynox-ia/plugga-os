import { CentroDeCustoView } from "../../components/financeiro/centro-de-custo-view";
import { EstadoDaApi } from "../../components/estado-da-api";
import { fetchProjetosDoCentroDeCusto } from "../../lib/api";
import { acoesDoCentroDeCusto, consultaDosProjetos, ehIdDeProjeto, lerFiltrosDosProjetos, listaDoContrato, primeiroDoParametro, ROTA_DO_CENTRO_DE_CUSTO, type ParametrosDoEndereco } from "../../lib/centro-de-custo";
import { exigirPagina } from "../../lib/exigir-pagina";

/**
 * Centro de custo (PLU-362): o que cada projeto recebeu, gastou e deu de resultado. Só leitura. A página é da tela
 * Centro de custo (`exigirPagina` confere a sessão e a tela antes de qualquer leitura). O servidor aplica os filtros
 * e a busca do endereço e devolve o resumo de cada projeto e os totais do topo; a falha de leitura é um estado de
 * erro com a causa, nunca uma lista vazia. `?projeto=<id>` abre a ficha em modal por cima da lista, e ela lê as
 * linhas do projeto quando abre.
 */
export default async function CentroDeCustoPage({ searchParams }: { searchParams: Promise<ParametrosDoEndereco> }) {
  const sessao = await exigirPagina(ROTA_DO_CENTRO_DE_CUSTO);
  const parametros = await searchParams;
  const filtros = lerFiltrosDosProjetos(parametros);
  const projeto = primeiroDoParametro(parametros.projeto);
  const resposta = await fetchProjetosDoCentroDeCusto(consultaDosProjetos(filtros));
  if (!resposta.ok) return <EstadoDaApi erro={resposta.erro} eyebrow="Centro de custo" />;
  const { projetos, total, totais, clientes } = listaDoContrato(resposta.dados);
  return <CentroDeCustoView filtros={filtros} projetos={projetos} total={total} totais={totais} clientes={clientes} projetoAberto={ehIdDeProjeto(projeto) ? projeto : null} acoes={acoesDoCentroDeCusto(sessao.acesso)} />;
}
