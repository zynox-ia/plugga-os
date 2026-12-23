import { fetchEquipe } from "../lib/api";
import { exigirPagina } from "../lib/exigir-pagina";
import { configuracoesParaAcesso } from "../lib/organizacao";
import { ConfiguracoesView } from "./configuracoes-view";

export const metadata = { title: "Configurações · plugga-os" };

/** Autoriza cada seção antes de carregar dados no servidor. */
export default async function ConfiguracoesPage({ searchParams }: { searchParams?: Promise<{ aba?: string }> }) {
  const usuario = await exigirPagina("/configuracoes");
  const veEquipe = configuracoesParaAcesso(usuario.acesso).some((secao) => secao.id === "equipe");
  const params = searchParams ? await searchParams : {};
  const equipe = veEquipe ? await fetchEquipe() : null;
  return <ConfiguracoesView abaInicial={params.aba ?? null} equipeInicial={equipe?.ok ? equipe.dados : null} />;
}
