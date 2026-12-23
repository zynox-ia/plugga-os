import { ClientesView } from "../components/clientes-view";
import { EstadoDaApi } from "../components/estado-da-api";
import { fetchClient, fetchClientOwners, fetchClients } from "../lib/api";
import { exigirPagina } from "../lib/exigir-pagina";
import { SessaoDaPagina } from "../lib/use-session-user";

export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; active?: string; cliente?: string }>;
}) {
  const usuario = await exigirPagina("/clientes");
  const { q, active, cliente } = await searchParams;
  const filtros = { q: q || undefined, active: active === "true" || active === "false" ? active : undefined };
  // A situação filtra na tela, sobre a lista da busca: assim "42 ativos · 6 inativos" vale para todos os clientes encontrados.
  const busca = { q: filtros.q };

  const [lista, responsaveis, ficha] = await Promise.all([
    fetchClients(busca),
    fetchClientOwners(),
    cliente ? fetchClient(cliente) : Promise.resolve(null),
  ]);
  if (!lista.ok) return <EstadoDaApi erro={lista.erro} eyebrow="Clientes" />;

  return (
    <SessaoDaPagina usuario={usuario}>
      <ClientesView
        itens={lista.dados.items}
        filtros={filtros}
        responsaveis={responsaveis.ok ? responsaveis.dados.items : []}
        ficha={ficha?.ok ? ficha.dados : null}
        fichaNaoEncontrada={ficha !== null && !ficha.ok}
      />
    </SessaoDaPagina>
  );
}
