import { EstadoDaApi } from "../../components/estado-da-api";
import { TelaDeEstoque } from "../../components/estoque/tela/tela";
import { fetchItemDeEstoque, fetchItensDeEstoque, fetchMovimentacoesDeEstoque } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { consultaDeItens, consultaDeMovimentacoes, ehUuid, lerFiltrosDeEstoque } from "../../lib/estoque";
import { acessoDoEstoque } from "../../lib/estoque-acesso";
import { exigirPagina } from "../../lib/exigir-pagina";

export default async function EstoquePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirPagina("/suprimentos/estoque");
  const parametros = await searchParams;
  const filtros = lerFiltrosDeEstoque(parametros);
  const movimentos = filtros.visao === "movimentacoes";
  const filtrado = Boolean(filtros.busca || filtros.empresa || filtros.categoria || filtros.saldo);

  // `todos` alimenta o resumo e os menus de item; os inativos só vêm com busca.
  const [todos, filtrados, inativos, movs, ficha] = await Promise.all([
    fetchItensDeEstoque(),
    movimentos || !filtrado ? Promise.resolve(null) : fetchItensDeEstoque(consultaDeItens(filtros)),
    movimentos || !filtros.busca ? Promise.resolve(null) : fetchItensDeEstoque({ ...consultaDeItens(filtros), saldo: undefined, situacao: "inativos" }),
    movimentos ? fetchMovimentacoesDeEstoque(consultaDeMovimentacoes(filtros)) : Promise.resolve(null),
    ehUuid(parametros.item) ? fetchItemDeEstoque(parametros.item) : Promise.resolve(null),
  ]);
  if (!todos.ok) return <EstadoDaApi erro={todos.erro} eyebrow="Estoque" />;
  if (filtrados && !filtrados.ok) return <EstadoDaApi erro={filtrados.erro} eyebrow="Estoque" />;
  if (movs && !movs.ok) return <EstadoDaApi erro={movs.erro} eyebrow="Estoque" />;

  return (
    <TelaDeEstoque
      filtros={filtros}
      itens={filtrados?.ok ? filtrados.dados.itens : todos.dados.itens}
      ativos={todos.dados.itens}
      inativos={inativos?.ok ? inativos.dados.itens : []}
      movimentacoes={movs?.ok ? movs.dados : null}
      ficha={ficha?.ok ? ficha.dados : null}
      fichaNaoEncontrada={Boolean(parametros.item) && !(ficha?.ok)}
      hoje={hojeEmManaus()}
      acesso={acessoDoEstoque(sessao.acesso)}
    />
  );
}
