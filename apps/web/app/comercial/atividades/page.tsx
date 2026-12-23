import { negocioDaAgenda } from "../../components/atividades/agenda-de-atividades";
import { AtividadesView, type NegocioDaAgenda } from "../../components/atividades/atividades-view";
import { EstadoDaApi } from "../../components/estado-da-api";
import { fetchClientOwners, fetchClients, fetchDeals, fetchPipelinesAtivos } from "../../lib/api";
import { exigirPagina } from "../../lib/exigir-pagina";
import { SessaoDaPagina } from "../../lib/use-session-user";

export default async function AtividadesPage({ searchParams }: { searchParams: Promise<{ visao?: string; filtros?: string; parados?: string }> }) {
  const usuario = await exigirPagina("/comercial/atividades");
  const { visao, filtros, parados } = await searchParams;
  const resultado = await fetchPipelinesAtivos();
  if (!resultado.ok) return <EstadoDaApi erro={resultado.erro} eyebrow="Atividades" />;

  // Nomes de negócio e cliente: a API de atividades devolve só os ids do alvo.
  const pipelines = resultado.dados.pipelines.filter((pipeline) => pipeline.archivedAt === null);
  const [porPipeline, clientes, donosDeClientes] = await Promise.all([
    Promise.all(pipelines.map((pipeline) => fetchDeals(pipeline.id, "all", "include"))),
    fetchClients({}),
    fetchClientOwners(),
  ]);
  const negocios: Record<string, NegocioDaAgenda> = {};
  porPipeline.forEach((resposta, indice) => {
    if (!resposta.ok) return;
    const etapas = new Map(pipelines[indice]!.stages.map((etapa) => [etapa.id, etapa.name]));
    for (const negocio of resposta.dados.deals) negocios[negocio.id] = negocioDaAgenda(negocio, etapas);
  });
  const nomesDeClientes: Record<string, string> = {};
  if (clientes.ok) for (const cliente of clientes.dados.items) nomesDeClientes[cliente.id] = cliente.name;

  return (
    <SessaoDaPagina usuario={usuario}>
      <AtividadesView
        negocios={negocios}
        clientes={nomesDeClientes}
        clientesInativos={clientes.ok ? clientes.dados.items.filter((cliente) => !cliente.active).map((cliente) => cliente.id) : []}
        pessoas={resultado.dados.responsaveis}
        responsaveisDeClientes={donosDeClientes.ok ? donosDeClientes.dados.items.map(({ id, name }) => ({ id, name })) : undefined}
        visaoInicial={visao === "calendario" ? "calendario" : "agenda"}
        abrirInicial={filtros === "1" ? "filtros" : parados === "1" ? "parados" : null}
      />
    </SessaoDaPagina>
  );
}
