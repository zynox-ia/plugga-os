import { EstadoDaApi } from "../../components/estado-da-api";
import type { AtalhosDaTarefa } from "../../components/financeiro/tarefas/quadro-de-tarefas";
import { TarefasDoFinanceiro } from "../../components/financeiro/tarefas/tarefas-do-financeiro";
import { podeAbrirPagina } from "../../lib/acesso-paginas";
import { fetchOpcoesDeTarefas, fetchOpcoesDoFinanceiro, fetchTarefas } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";

/**
 * Tarefas do Financeiro (Figma 01E a 01L), dentro da Visão geral: o menu marca a Visão geral e a trilha leva as três etapas. O atalho de cada tarefa
 * só vira link para quem abre a tela dele (quem tem só Fiscal ou só Conciliação não ganha um link para Lançamentos).
 */
export default async function TarefasDoFinanceiroPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/financeiro/tarefas");
  const parametros = await searchParams;
  const hoje = hojeEmManaus();
  const [deHoje, daSemana, opcoes, opcoesDoFinanceiro] = await Promise.all([
    fetchTarefas("financeiro", { periodo: "hoje" }),
    fetchTarefas("financeiro", { semana: hoje }),
    fetchOpcoesDeTarefas("financeiro"),
    podeAbrirPagina(sessao.acesso, "/financeiro/lancamentos") ? fetchOpcoesDoFinanceiro() : Promise.resolve(null),
  ]);
  if (!deHoje.ok) return <EstadoDaApi erro={deHoje.erro} eyebrow="Tarefas" />;
  const atalhos: AtalhosDaTarefa = {
    ...(podeAbrirPagina(sessao.acesso, "/financeiro/lancamentos") ? { lancamentos: { href: "/financeiro/lancamentos", rotulo: "Abrir os lançamentos" } } : {}),
    ...(podeAbrirPagina(sessao.acesso, "/financeiro/conciliacao") ? { conciliacao: { href: "/financeiro/conciliacao", rotulo: "Abrir a conciliação" } } : {}),
  };
  return <TarefasDoFinanceiro
    hoje={deHoje.dados.hoje}
    agoraInicial={new Date().toISOString()}
    visaoInicial={parametros.visao === "kanban" ? "kanban" : "dia"}
    hrefDaVisaoGeral="/financeiro/visao-geral"
    itensDeHoje={deHoje.dados.itens}
    itensDaSemana={daSemana.ok ? daSemana.dados.itens : []}
    opcoes={opcoes.ok ? opcoes.dados : null}
    opcoesDoFinanceiro={opcoesDoFinanceiro?.ok ? opcoesDoFinanceiro.dados : null}
    atalhos={atalhos}
  />;
}
