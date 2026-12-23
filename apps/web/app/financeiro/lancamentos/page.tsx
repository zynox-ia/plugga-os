import { alcancaDepartamento } from "@plugga/shared";
import { redirect } from "next/navigation";

import { EstadoDaApi } from "../../components/estado-da-api";
import { LancamentosTela } from "../../components/financeiro/lancamentos/lancamentos-tela";
import { fetchLancamento, fetchLancamentos, fetchOpcoesDoFinanceiro, fetchQuadroFinanceiro, fetchResumoDosLancamentos } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";
import { consultaDaTela, ehUuid, hrefDaTela, lerFiltrosDaTela } from "../../lib/lancamentos-tela";

/**
 * Lançamentos (Figma 02A a 02Q): a Lista paginada, o Quadro e a janela do lançamento. Filtros, visão, página e janela vão no endereço, então
 * o mesmo link abre a mesma tela (o atalho das Tarefas, por exemplo, abre o que está em aberto da empresa da tarefa).
 */
export default async function LancamentosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/financeiro/lancamentos");
  const parametros = await searchParams;
  const hoje = hojeEmManaus();
  const filtros = lerFiltrosDaTela(parametros, hoje);
  const quadro = filtros.visao === "quadro";
  const lancamento = ehUuid(parametros.lancamento) ? parametros.lancamento : null;

  const [lista, colunas, resumo, ficha, opcoes] = await Promise.all([
    quadro ? Promise.resolve(null) : fetchLancamentos(consultaDaTela(filtros, "lista")),
    quadro ? fetchQuadroFinanceiro(consultaDaTela(filtros, "quadro")) : Promise.resolve(null),
    quadro ? fetchResumoDosLancamentos(filtros.empresa ? { empresa: filtros.empresa } : {}) : Promise.resolve(null),
    lancamento ? fetchLancamento(lancamento) : Promise.resolve(null),
    fetchOpcoesDoFinanceiro(),
  ]);
  if (lista && !lista.ok) return <EstadoDaApi erro={lista.erro} eyebrow="Lançamentos" />;
  if (colunas && !colunas.ok) return <EstadoDaApi erro={colunas.erro} eyebrow="Lançamentos" />;
  if (resumo && !resumo.ok) return <EstadoDaApi erro={resumo.erro} eyebrow="Lançamentos" />;

  const dados = lista?.ok ? lista.dados : null;
  // Página além da última (um link velho, ou o filtro que encolheu a lista): vai para a última.
  if (dados?.paginas && filtros.pagina > dados.paginas) redirect(hrefDaTela({ ...filtros, pagina: dados.paginas }, lancamento));
  const resumoDaTela = dados ? { resumo: dados.resumo, alcance: dados.alcance } : resumo!.ok ? resumo!.dados : null;
  return <LancamentosTela
    hoje={hoje}
    filtros={filtros}
    lista={dados}
    quadro={colunas?.ok ? colunas.dados : null}
    resumo={resumoDaTela!.resumo}
    alcance={resumoDaTela!.alcance}
    ficha={ficha?.ok ? ficha.dados : null}
    // 404 é "não existe ou não é seu"; o resto é falha de leitura, com outro aviso.
    falhaDaFicha={ficha && !ficha.ok ? (ficha.erro.tipo === "naoEncontrado" ? "nao_encontrada" : "indisponivel") : null}
    // As opções servem aos formulários e filtros: sem elas a lista abre, e criar, editar e filtrar por categoria ficam desligados.
    opcoes={opcoes.ok ? opcoes.dados : null}
    usuario={{ id: sessao.id, nome: sessao.name }}
    gerente={sessao.acesso.plataforma !== null || alcancaDepartamento(sessao.acesso, "financeiro", "gerente")}
  />;
}
