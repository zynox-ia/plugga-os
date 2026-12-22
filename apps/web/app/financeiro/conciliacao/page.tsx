import { alcancaDepartamento, alcancaTela } from "@plugga/shared";

import { EstadoDaApi } from "../../components/estado-da-api";
import { ConciliacaoTela } from "../../components/financeiro/conciliacao/conciliacao-tela";
import { fetchOpcoesDoFinanceiro, fetchPainelDaConciliacao } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { consultaDaConciliacao, lerFiltrosDaConciliacao } from "../../lib/conciliacao";
import { exigirPagina } from "../../lib/exigir-pagina";

/** Conciliação (Figma 04A a 04G5): o extrato do banco de um lado, os lançamentos do Plugga OS do outro, e a ação que liga os dois. */
export default async function ConciliacaoPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/financeiro/conciliacao");
  const filtros = lerFiltrosDaConciliacao(await searchParams, hojeEmManaus());
  const [painel, opcoes] = await Promise.all([
    fetchPainelDaConciliacao(consultaDaConciliacao(filtros)),
    fetchOpcoesDoFinanceiro(),
  ]);
  if (!painel.ok) return <EstadoDaApi erro={painel.erro} eyebrow="Conciliação" />;
  return <ConciliacaoTela filtros={filtros} painel={painel.dados} opcoes={opcoes.ok ? opcoes.dados : null} gerente={alcancaDepartamento(sessao.acesso, "financeiro", "gerente")}
    buscaCliente={alcancaTela(sessao.acesso, "financeiro.receber")} usuario={{ id: sessao.id, nome: sessao.name }} />;
}
