import { alcancaDepartamento } from "@plugga/shared";
import { cookies, headers } from "next/headers";

import { EstadoDaApi } from "../../components/estado-da-api";
import { CentroDeCustoTela } from "../../components/financeiro/centro-de-custo/centro-de-custo-tela";
import { fetchOpcoesDoFinanceiro, fetchProjetosDoCentroDeCusto } from "../../lib/api";
import { acoesDoCentroDeCusto, listaDoContrato, ROTA_DO_CENTRO_DE_CUSTO, type ParametrosDoEndereco } from "../../lib/centro-de-custo";
import { consultaDaTela, COOKIE_DA_TELA_DO_CENTRO, lerFiltrosDaTela, telaDoPedido } from "../../lib/centro-de-custo-tela";
import { exigirPagina } from "../../lib/exigir-pagina";

/**
 * Centro de custo (Figma 06A a 06D, PLU-362): o que cada projeto recebeu, gastou e deu de resultado, em Cards, Lista ou Por cliente. A página é da
 * tela Centro de custo (`exigirPagina` confere a sessão e a tela antes de qualquer leitura). O servidor aplica empresa, situação e busca do
 * endereço e devolve o resumo de cada projeto e os totais do topo; a falha de leitura é um estado de erro com a causa, nunca uma lista vazia.
 * `?projeto=<id>` abre a janela de detalhes do projeto por cima da lista.
 */
export default async function CentroDeCustoPage({ searchParams }: { searchParams: Promise<ParametrosDoEndereco> }) {
  const sessao = await exigirPagina(ROTA_DO_CENTRO_DE_CUSTO);
  const parametros = await searchParams;
  const filtros = lerFiltrosDaTela(parametros);
  const acoes = acoesDoCentroDeCusto(sessao.acesso);
  const [cookie, cabecalhos] = await Promise.all([cookies(), headers()]);
  const tela = telaDoPedido(cookie.get(COOKIE_DA_TELA_DO_CENTRO)?.value, cabecalhos.get("sec-ch-ua-mobile"), cabecalhos.get("user-agent"));

  // As opções (categorias, contas, fornecedores) servem só ao Novo lançamento: sem elas a tela abre e o botão fica desligado.
  const [resposta, opcoes] = await Promise.all([
    fetchProjetosDoCentroDeCusto(consultaDaTela(filtros)),
    acoes.entrada || acoes.saida ? fetchOpcoesDoFinanceiro() : Promise.resolve(null),
  ]);
  if (!resposta.ok) return <EstadoDaApi erro={resposta.erro} eyebrow="Centro de custo" />;

  return <CentroDeCustoTela
    lista={listaDoContrato(resposta.dados)}
    tela={tela}
    acoes={acoes}
    opcoes={opcoes?.ok ? opcoes.dados : null}
    usuario={{ id: sessao.id, nome: sessao.name }}
    gerente={sessao.acesso.plataforma !== null || alcancaDepartamento(sessao.acesso, "financeiro", "gerente")}
  />;
}
