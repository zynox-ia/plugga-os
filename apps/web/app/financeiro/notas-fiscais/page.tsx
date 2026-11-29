import { NotasFiscaisView } from "../../components/financeiro/notas-fiscais-view";
import { fetchNotasFiscais, fetchOpcoesDoFinanceiro } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";
import { consultaDasNotas, visaoDasNotas } from "../../lib/notas-fiscais";
import { lerIntervalo } from "../../lib/periodo-livre";

/**
 * Notas fiscais (PLU-361): as notas de entrada e de saída das duas empresas, lidas da API. A página é da tela Fiscal
 * (`exigirPagina` confere a sessão e a tela). A primeira lista vem do servidor, já com o lado e o período do endereço;
 * a falha de leitura chega à tela como estado de erro, com "Tentar de novo", em vez de derrubar a rota.
 */
export default async function NotasFiscaisPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await exigirPagina("/financeiro/notas-fiscais");
  const { lado, de, ate, visao } = await searchParams;
  const hoje = hojeEmManaus();
  const ladoInicial = lado === "saidas" ? "saida" : "entrada";
  const intervaloInicial = lerIntervalo(de, ate);
  const [lista, opcoes] = await Promise.all([
    fetchNotasFiscais(consultaDasNotas(ladoInicial, intervaloInicial ? { intervalo: intervaloInicial } : {}, hoje)),
    fetchOpcoesDoFinanceiro(),
  ]);
  return <NotasFiscaisView hoje={hoje} ladoInicial={ladoInicial} intervaloInicial={intervaloInicial} visaoInicial={visaoDasNotas(visao)} opcoes={opcoes.ok ? opcoes.dados : null}
    inicial={lista.ok ? { lista: lista.dados, erro: null } : { lista: null, erro: "Tente de novo em instantes. Se continuar, avise quem cuida do sistema." }} />;
}
