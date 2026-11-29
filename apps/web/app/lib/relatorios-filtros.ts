import type { CompanyKey, OpcaoDeCategoria, OpcoesDosRelatorios } from "@plugga/shared";

import {
  agrupamentoDoRelatorio, atalhosDoModal, baseDoRelatorio, diasDoPeriodo, obterModelo, tipoDoRelatorio,
  type AtalhoDoModal, type Filtros, type Modelo,
} from "./relatorios.ts";

/**
 * O que o modal de Novo/Editar relatório decide (PLU-360): o período de partida de cada modelo, as opções de cada filtro
 * de várias escolhas (que dependem do modelo, da empresa e do lado) e a limpeza dos filtros que deixam de valer quando
 * outro muda. Regra pura, sem React.
 */

/** Os filtros de várias opções, na ordem do modal. A empresa abre a seção Período; os demais, a seção Filtros. */
export const CAMPOS_DE_LISTA = ["empresa", "grupo", "categoria", "cliente", "fornecedor", "projeto", "conta"] as const;
export type CampoDeLista = (typeof CAMPOS_DE_LISTA)[number];

export const TEXTOS_DAS_LISTAS: Readonly<Record<CampoDeLista, { rotulo: string; vazio: string; um: string; varios: string }>> = {
  empresa: { rotulo: "Empresa", vazio: "Todas as empresas", um: "empresa", varios: "empresas" },
  grupo: { rotulo: "Grupo de categorias", vazio: "Todos", um: "grupo", varios: "grupos" },
  categoria: { rotulo: "Categoria", vazio: "Todas", um: "categoria", varios: "categorias" },
  cliente: { rotulo: "Cliente", vazio: "Todos", um: "cliente", varios: "clientes" },
  fornecedor: { rotulo: "Fornecedor", vazio: "Todos", um: "fornecedor", varios: "fornecedores" },
  projeto: { rotulo: "Projeto", vazio: "Todos", um: "projeto", varios: "projetos" },
  conta: { rotulo: "Conta corrente", vazio: "Todas", um: "conta", varios: "contas" },
};

export const tiposDaAnalise = { "": "Entradas e saídas", entrada: "Só entradas", saida: "Só saídas" } as const;

/** O período de partida do modelo: o mês, o trimestre em Contas em aberto e, no comparativo, o mês passado até o fim do atual. */
export function periodoInicial(modelo: Modelo, hoje: string): { atalho: AtalhoDoModal; de: string; ate: string } {
  if (modelo === "abertas") return { atalho: "trimestre", ...diasDoPeriodo({ atalho: "trimestre" }, hoje) };
  if (modelo === "comparativo") return { atalho: "personalizado", de: diasDoPeriodo({ atalho: "anterior" }, hoje).de, ate: diasDoPeriodo({ atalho: "mes" }, hoje).ate };
  return { atalho: "mes", ...diasDoPeriodo({ atalho: "mes" }, hoje) };
}

/** Os filtros de partida do modelo: nenhum, e a janela mensal no fluxo de caixa. */
export function filtrosIniciais(modelo: Modelo): Filtros {
  return modelo === "fluxo" ? { janela: "mes" } : {};
}

/** Os filtros durante a edição: o campo que a pessoa limpou fica `undefined` até o ajuste tirá-lo. */
export type FiltrosEmEdicao = { [K in keyof Filtros]?: Filtros[K] | undefined };

const empresasDoFiltro = (filtros: FiltrosEmEdicao): readonly CompanyKey[] => filtros.empresa ?? [];
const daEmpresa = (empresa: CompanyKey, escolhidas: readonly CompanyKey[]) => escolhidas.length === 0 || escolhidas.includes(empresa);

/** O plano que o recorte permite: as empresas escolhidas, o lado do relatório e, em Impostos, só as despesas de imposto. */
function planoDoRecorte(plano: readonly OpcaoDeCategoria[], modelo: Modelo, filtros: FiltrosEmEdicao): OpcaoDeCategoria[] {
  const tipo = tipoDoRelatorio(modelo, filtros);
  return plano.filter((c) => daEmpresa(c.empresa, empresasDoFiltro(filtros))
    && (!tipo || c.tipo === (tipo === "entrada" ? "receita" : "despesa")) && (modelo !== "impostos" || c.natureza === "imposto"));
}

const porNome = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "pt-BR");

export type OpcaoDeLista = { value: string; label: string };

/** As opções do filtro de grupo: o prefixo de 2 níveis com o nome do grupo, um só por código (as duas empresas se juntam). */
export function opcoesDeGrupo(plano: readonly OpcaoDeCategoria[], modelo: Modelo, filtros: FiltrosEmEdicao): OpcaoDeLista[] {
  const grupos = new Map<string, string>();
  for (const c of planoDoRecorte(plano, modelo, filtros)) if (!grupos.has(c.grupo.codigo)) grupos.set(c.grupo.codigo, c.grupo.nome);
  return [...grupos].map(([value, label]) => ({ value, label })).sort((a, b) => a.value.localeCompare(b.value, "pt-BR", { numeric: true }));
}

/** As opções do filtro de categoria, por código; com grupos escolhidos, só as deles. O nome repetido leva o código. */
export function opcoesDeCategoria(plano: readonly OpcaoDeCategoria[], modelo: Modelo, filtros: FiltrosEmEdicao): OpcaoDeLista[] {
  const grupos = filtros.grupo ?? [];
  const categorias = new Map<string, string>();
  for (const c of planoDoRecorte(plano, modelo, filtros)) {
    if ((!grupos.length || grupos.includes(c.grupo.codigo)) && !categorias.has(c.codigo)) categorias.set(c.codigo, c.nome);
  }
  const repetidos = new Set([...categorias.values()].filter((nome, i, todos) => todos.indexOf(nome) !== i));
  return [...categorias].map(([value, nome]) => ({ value, label: repetidos.has(nome) ? `${nome} (${value})` : nome })).sort(porNome);
}

/** Projetos e contas levam a empresa: com empresas escolhidas, só as delas. */
export function opcoesDePessoaOuCoisa(itens: readonly { id: string; nome: string; empresa?: CompanyKey }[], filtros: FiltrosEmEdicao): OpcaoDeLista[] {
  const escolhidas = empresasDoFiltro(filtros);
  return itens.filter((item) => !item.empresa || daEmpresa(item.empresa, escolhidas)).map((item) => ({ value: item.id, label: item.nome })).sort(porNome);
}

/** Cada filtro de lista vale para o modelo (só os campos dele) e para o lado: cliente só com entradas, fornecedor só com saídas. */
export function camposDeListaVisiveis(modelo: Modelo, filtros: FiltrosEmEdicao): CampoDeLista[] {
  const tipo = tipoDoRelatorio(modelo, filtros);
  const aceitos = obterModelo(modelo).campos;
  return CAMPOS_DE_LISTA.filter((campo) => campo !== "empresa" && aceitos.includes(campo)
    && (campo !== "cliente" || tipo !== "saida") && (campo !== "fornecedor" || tipo !== "entrada"));
}

/** A situação só vale fora da base Realizado, nos modelos que a aceitam; Contas em aberto não tem a "paga". */
export function situacoesPermitidas(modelo: Modelo, filtros: FiltrosEmEdicao): readonly ("realizada" | "aberta" | "vencida")[] {
  if (!obterModelo(modelo).campos.includes("situacao") || baseDoRelatorio(modelo, filtros) === "realizado") return [];
  return modelo === "abertas" ? ["aberta", "vencida"] : ["realizada", "aberta", "vencida"];
}

/**
 * Os filtros depois de uma mudança: sai o que o modelo não aceita, o que o lado do relatório exclui, o que a base
 * dispensa e as escolhas que as empresas ou os grupos deixaram de permitir. O que o cadastro não conhece (uma opção
 * achada pela busca) fica.
 */
export function ajustarFiltros(modelo: Modelo, filtros: FiltrosEmEdicao, opcoes: Pick<OpcoesDosRelatorios, "plano" | "projetos" | "contas">): Filtros {
  const descricao = obterModelo(modelo);
  const bruto: Record<string, unknown> = {};
  for (const [campo, valor] of Object.entries(filtros)) {
    const vazio = valor === undefined || (Array.isArray(valor) && valor.length === 0);
    if (!vazio && descricao.campos.includes(campo as never)) bruto[campo] = valor;
  }
  const proximos = bruto as Filtros;
  if (descricao.tipoFixo) delete proximos.tipo;
  if (descricao.baseFixa) delete proximos.base;
  if (tipoDoRelatorio(modelo, proximos) === "saida") delete proximos.cliente;
  if (tipoDoRelatorio(modelo, proximos) === "entrada") delete proximos.fornecedor;
  if (!situacoesPermitidas(modelo, proximos).includes(proximos.situacao as never)) delete proximos.situacao;
  if (proximos.agrupamento === "atraso" && modelo !== "abertas") delete proximos.agrupamento;
  if (proximos.agrupamento === agrupamentoDoRelatorio(modelo, {}) && proximos.agrupamento !== "periodo") delete proximos.agrupamento;
  if (agrupamentoDoRelatorio(modelo, proximos) !== "periodo") delete proximos.janela;

  const doRecorte = planoDoRecorte(opcoes.plano, modelo, proximos);
  const conhecidas = new Set(opcoes.plano.map((c) => c.codigo));
  const grupos = proximos.grupo ?? [];
  if (proximos.categoria) {
    const mantidas = proximos.categoria.filter((codigo) => !conhecidas.has(codigo)
      || doRecorte.some((c) => c.codigo === codigo && (!grupos.length || grupos.includes(c.grupo.codigo))));
    if (mantidas.length) proximos.categoria = mantidas; else delete proximos.categoria;
  }
  const empresas = empresasDoFiltro(proximos);
  for (const [campo, lista] of [["projeto", opcoes.projetos.itens], ["conta", opcoes.contas.itens]] as const) {
    const atuais = proximos[campo];
    if (!atuais) continue;
    const mantidos = atuais.filter((id) => {
      const item = lista.find((candidato) => candidato.id === id);
      return !item || daEmpresa(item.empresa, empresas);
    });
    if (mantidos.length) proximos[campo] = mantidos; else delete proximos[campo];
  }
  return proximos;
}

/** Um projeto ou uma conta que a tela já viu, de dentro do lote ou achado por busca ou por id, com a empresa dele. */
export type ItemComEmpresa = { id: string; nome: string; empresa: CompanyKey };

/**
 * As opções com o que a tela viu fora do lote de 500 (achado pela busca do servidor ou resolvido pelo id salvo): projetos
 * e contas levam a empresa, e é ela que limpa a escolha quando a empresa do filtro muda. Sem isto, uma conta achada pela
 * busca ficava no filtro depois da troca de empresa, sumia do menu e o resultado dava zero.
 */
export function opcoesConhecidas<T extends Pick<OpcoesDosRelatorios, "projetos" | "contas">>(
  opcoes: T, vistos: { projetos: readonly ItemComEmpresa[]; contas: readonly ItemComEmpresa[] },
): T {
  const uniao = (lista: T["projetos"], extras: readonly ItemComEmpresa[]): T["projetos"] => {
    const ids = new Set(lista.itens.map((item) => item.id));
    return { ...lista, itens: [...lista.itens, ...extras.filter((item) => !ids.has(item.id))] };
  };
  return { ...opcoes, projetos: uniao(opcoes.projetos, vistos.projetos), contas: uniao(opcoes.contas, vistos.contas) };
}

/** Os ids que o relatório guarda nos filtros de cliente, fornecedor, projeto e conta, sem repetir. */
export function idsDasListas(filtros: FiltrosEmEdicao): string[] {
  return [...new Set([filtros.cliente, filtros.fornecedor, filtros.projeto, filtros.conta].flatMap((lista) => lista ?? []))];
}

/** O rótulo do atalho (ou "Personalizado"). */
export const rotuloDoAtalho = (atalho: AtalhoDoModal) => atalhosDoModal[atalho];
