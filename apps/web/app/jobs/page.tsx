import { EntradaDeTela } from "../components/entrada";
import { EstadoDaApi } from "../components/estado-da-api";
import { JobsView } from "../components/jobs-view";
import { fetchJobs } from "../lib/api";
import { exigirPagina } from "../lib/exigir-pagina";
import { resolverEstado } from "../lib/estado-da-api";
import { FALLBACK_JOB_RUNS } from "../lib/mock/jobs";

export default async function JobsPage() {
  await exigirPagina("/jobs");
  const estado = resolverEstado(await fetchJobs(), (resposta) => resposta.items, FALLBACK_JOB_RUNS);
  if (estado.estado === "erro") return <EstadoDaApi erro={estado.erro} eyebrow="Plataforma" />;

  return <EntradaDeTela><JobsView items={estado.dados} isLive={estado.estado === "ok"} /></EntradaDeTela>;
}
