import { EstadoDaApi } from "../../components/estado-da-api";
import { TelaDeFornecedores } from "../../components/fornecedores/tela/tela";
import { fetchCotacoesDoFornecedor, fetchDesempenhoDoFornecedor, fetchFornecedor, fetchFornecedores } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";
import { lerFiltrosDeFornecedores } from "../../lib/fornecedores";
import { podeVerCompras } from "../../lib/papel-em-compras";

export default async function FornecedoresPage({
  searchParams,
}: {
  searchParams: Promise<{ busca?: string; situacao?: string; categoria?: string; fornecedor?: string }>;
}) {
  const sessao = await exigirPagina("/suprimentos/fornecedores");
  const parametros = await searchParams;
  const filtros = lerFiltrosDeFornecedores(parametros);
  const id = parametros.fornecedor;
  const filtrado = Boolean(filtros.busca || filtros.situacao !== "todos" || filtros.categoria);

  // A ficha chega inteira: cadastro, números e histórico de cotações. O resumo do ano é do cadastro todo, sem os filtros.
  const [lista, semFiltros, ficha, desempenho, cotacoes] = await Promise.all([
    fetchFornecedores(filtros),
    filtrado ? fetchFornecedores({ situacao: "todos" }) : Promise.resolve(null),
    id ? fetchFornecedor(id) : Promise.resolve(null),
    id ? fetchDesempenhoDoFornecedor(id) : Promise.resolve(null),
    id ? fetchCotacoesDoFornecedor(id) : Promise.resolve(null),
  ]);
  if (!lista.ok) return <EstadoDaApi erro={lista.erro} eyebrow="Fornecedores" />;

  return (
    <TelaDeFornecedores
      itens={lista.dados.itens}
      todos={semFiltros === null ? lista.dados.itens : semFiltros.ok ? semFiltros.dados.itens : []}
      contagem={lista.dados.contagem}
      filtros={filtros}
      ficha={ficha?.ok ? { fornecedor: ficha.dados, desempenho: desempenho?.ok ? desempenho.dados : null, cotacoes: cotacoes?.ok ? cotacoes.dados : null } : null}
      fichaNaoEncontrada={ficha !== null && !ficha.ok}
      podeAbrirCompras={podeVerCompras(sessao.acesso)}
      ano={hojeEmManaus().slice(0, 4)}
    />
  );
}
