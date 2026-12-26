import { alcancaDepartamento, alcancaTela } from "@plugga/shared";
import { redirect } from "next/navigation";

import { EstadoDaApi } from "../../components/estado-da-api";
import { TelaDeCompras } from "../../components/compras/tela/tela";
import { fetchOpcoesDeCompra, fetchPedidoDeCompra, fetchPedidosDeCompra, fetchQuadroDeCompras } from "../../lib/api";
import { consultaDaApi, hojeEmManaus, hrefDeCompras, lerFiltrosDeCompras, temFiltroSoDaLista } from "../../lib/compras";
import { ehUuid } from "../../lib/estoque";
import { exigirPagina } from "../../lib/exigir-pagina";
import { falhaDaFicha } from "../../lib/ficha-do-pedido";
import { podeCriarPedido } from "../../lib/papel-em-compras";

export default async function ComprasPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/suprimentos/compras");
  const parametros = await searchParams;
  const filtros = lerFiltrosDeCompras(parametros);
  // No quadro não há Responsável nem Período: um link antigo com eles vai para o endereço limpo.
  if (temFiltroSoDaLista(parametros)) redirect(hrefDeCompras(filtros, parametros.pedido));
  const consulta = consultaDaApi(filtros, hojeEmManaus());
  const naLista = filtros.visao === "lista";
  const lista = (situacao?: "em_andamento" | "concluido") =>
    naLista ? fetchPedidosDeCompra({ ...consulta, busca: filtros.busca, situacao }) : Promise.resolve(null);

  // As abas da lista (Em andamento, Atrasados, Concluídos e Todos) saem de três consultas; o quadro
  // alimenta também o "Comprando agora" da lista.
  const [quadro, emAndamento, concluidos, todos, opcoes, ficha] = await Promise.all([
    fetchQuadroDeCompras(consulta),
    lista("em_andamento"),
    lista("concluido"),
    lista(),
    fetchOpcoesDeCompra(),
    ehUuid(parametros.pedido) ? fetchPedidoDeCompra(parametros.pedido) : Promise.resolve(null),
  ]);
  if (!quadro.ok) return <EstadoDaApi erro={quadro.erro} eyebrow="Compras" />;
  for (const resposta of [emAndamento, concluidos, todos]) if (resposta && !resposta.ok) return <EstadoDaApi erro={resposta.erro} eyebrow="Compras" />;
  if (!opcoes.ok) return <EstadoDaApi erro={opcoes.erro} eyebrow="Compras" />;

  return (
    <TelaDeCompras
      filtros={filtros}
      colunas={quadro.dados.colunas}
      listas={emAndamento?.ok && concluidos?.ok && todos?.ok ? { emAndamento: emAndamento.dados, concluidos: concluidos.dados, todos: todos.dados } : null}
      opcoes={opcoes.dados}
      ficha={ficha?.ok ? ficha.dados : null}
      falhaDaFicha={falhaDaFicha(parametros.pedido, ficha)}
      podeCriar={podeCriarPedido(sessao.acesso)}
      podeCadastrarFornecedor={alcancaDepartamento(sessao.acesso, "suprimentos", "membro") && alcancaTela(sessao.acesso, "suprimentos.fornecedores")}
    />
  );
}
