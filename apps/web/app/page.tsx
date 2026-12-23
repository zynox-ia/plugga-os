import { DashboardView } from "./components/dashboard-view";
import { EstadoDaApi } from "./components/estado-da-api";
import { fetchDashboard } from "./lib/api";
import { exigirPagina } from "./lib/exigir-pagina";

export default async function InicioPage() {
  const usuario = await exigirPagina("/");
  const dashboard = await fetchDashboard();
  if (!dashboard.ok) {
    return <EstadoDaApi erro={dashboard.erro} eyebrow="Dashboard" />;
  }

  return <DashboardView dashboard={dashboard.dados} usuario={{ name: usuario.name, acesso: usuario.acesso }} />;
}
