import { alcancaDepartamento, alcancaTela, companyKeys, type CompanyKey } from "@plugga/shared";

import { VisaoGeralDoFinanceiro } from "../../components/financeiro/visao-geral/visao-geral";
import { EstadoDaApi } from "../../components/estado-da-api";
import { podeAbrirPagina } from "../../lib/acesso-paginas";
import { fetchCaixaDiaADia, fetchLancamentos, fetchOpcoesDeTarefas, fetchOpcoesDoFinanceiro, fetchResumoDosLancamentos, fetchTarefas } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";
import { consultaDosLancamentos } from "../../lib/financeiro";

/**
 * Visão geral do Financeiro (Figma 01A). Abre para qualquer pessoa do departamento; cada leitura só roda se a pessoa
 * alcança aquele dado (saídas ou entradas), e a API devolve só o que ela pode ver. Quem só tem a Conciliação, por
 * exemplo, vê as tarefas de hoje e nada de lançamentos.
 */
export default async function VisaoGeralDoFinanceiroPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/financeiro/visao-geral");
  const parametros = await searchParams;
  const empresa = companyKeys.find((item): item is CompanyKey => item === parametros.empresa);
  const consulta = empresa ? { empresa } : {};
  const saidas = alcancaTela(sessao.acesso, "financeiro.pagar");
  const entradas = alcancaTela(sessao.acesso, "financeiro.receber");
  const comLancamentos = saidas || entradas;
  const lista = (vencimento: "vencidos" | "hoje" | "7") => comLancamentos ? fetchLancamentos(consultaDosLancamentos({ visao: "lista", vencimento, ...consulta }, "lista")) : Promise.resolve(null);
  const [resumo, caixa, opcoes, tarefas, opcoesDeTarefas, vencidos, deHoje, proximos, paraAprovar] = await Promise.all([
    comLancamentos ? fetchResumoDosLancamentos(consulta) : Promise.resolve(null),
    comLancamentos ? fetchCaixaDiaADia(consulta) : Promise.resolve(null),
    comLancamentos ? fetchOpcoesDoFinanceiro() : Promise.resolve(null),
    fetchTarefas("financeiro", { periodo: "hoje", ...consulta }),
    fetchOpcoesDeTarefas("financeiro"),
    lista("vencidos"),
    lista("hoje"),
    lista("7"),
    saidas ? fetchLancamentos(consultaDosLancamentos({ visao: "lista", situacao: "pagar-aberto", ...consulta }, "lista")) : Promise.resolve(null),
  ]);
  if (resumo && !resumo.ok) return <EstadoDaApi erro={resumo.erro} eyebrow="Visão geral" />;
  const dadosDe = <T,>(resposta: { ok: true; dados: T } | { ok: false; erro: unknown } | null): T | null => (resposta?.ok ? resposta.dados : null);
  return <VisaoGeralDoFinanceiro
    hoje={hojeEmManaus()}
    empresa={empresa}
    usuario={{ id: sessao.id, nome: sessao.name }}
    resumo={resumo?.ok ? resumo.dados.resumo : null}
    alcance={resumo?.ok ? resumo.dados.alcance : { saidas: false, entradas: false }}
    caixa={dadosDe(caixa)}
    opcoes={dadosDe(opcoes)}
    opcoesDeTarefas={dadosDe(opcoesDeTarefas)}
    tarefas={dadosDe(tarefas)}
    vencidos={dadosDe(vencidos)}
    deHoje={dadosDe(deHoje)}
    proximos={dadosDe(proximos)}
    paraAprovar={dadosDe(paraAprovar)}
    abreConciliacao={podeAbrirPagina(sessao.acesso, "/financeiro/conciliacao")}
    abreLancamentos={comLancamentos}
    gerente={sessao.acesso.plataforma !== null || alcancaDepartamento(sessao.acesso, "financeiro", "gerente")}
  />;
}
