import { ContratosView } from "../../components/contratos-view";
import { EstadoDaApi } from "../../components/estado-da-api";
import { fetchContracts } from "../../lib/api";
import { exigirPagina } from "../../lib/exigir-pagina";

export default async function ContratosPage() {
  await exigirPagina("/comercial/contratos");
  const resultado = await fetchContracts();
  if (!resultado.ok) return <EstadoDaApi erro={resultado.erro} eyebrow="Comercial" />;

  return <ContratosView items={resultado.dados.items} />;
}
