import type { CategoriaFinanceira, CompanyKey, ContaCorrente, OpcoesDoFinanceiro } from "@plugga/shared";

/**
 * Configurações do Financeiro (PLU-340, W8): as contas correntes e as categorias
 * do Plugga OS em cada empresa, as mesmas dos menus dos lançamentos.
 */

export type AbaDasConfiguracoes = "contas" | "categorias";

/** Contas da empresa escolhida (ou das duas), ativas primeiro e depois pelo nome. */
export function contasDaTela(opcoes: Pick<OpcoesDoFinanceiro, "contasCorrentes">, empresa: CompanyKey | null): ContaCorrente[] {
  return opcoes.contasCorrentes
    .filter((c) => !empresa || c.empresa === empresa)
    .sort((a, b) => Number(b.ativa) - Number(a.ativa) || a.empresa.localeCompare(b.empresa) || a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * O saldo da conta na tabela: o calculado no Plugga OS. Sem ele, a nota diz por quê:
 * a conta não tem saldo inicial, ou tem e a API o esconde de quem só acompanha
 * pagar ou só receber (o saldo parcial enganaria).
 */
export function saldoDaConta(c: Pick<ContaCorrente, "saldoCalculado" | "saldoInicial">): { valor: string | null; nota: string } {
  if (c.saldoCalculado) return { valor: c.saldoCalculado, nota: "saldo inicial mais o pago e o recebido" };
  if (c.saldoInicial) return { valor: null, nota: "visível só para quem acompanha pagar e receber" };
  return { valor: null, nota: "sem saldo inicial" };
}

/** "Itaú · ag 0412 · cc 23456-7", só com o que a conta tem cadastrado. */
export function detalheDaConta(c: Pick<ContaCorrente, "banco" | "agencia" | "numero">): string {
  return [c.banco, c.agencia ? `ag ${c.agencia}` : null, c.numero ? `cc ${c.numero}` : null].filter(Boolean).join(" · ");
}

const normalizar = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();

export type GrupoDeCategorias = { chave: string; codigo: string; nome: string; categorias: CategoriaFinanceira[] };

/**
 * As categorias agrupadas pelos dois primeiros níveis do código ("1.01 · Receitas de gestão de energia"). Receitas primeiro e,
 * em cada tipo, na ordem dos grupos (a dos Grupos); sem grupo cadastrado, na do código. A busca casa nome, código e o nome do
 * grupo, sem acento. O plano é de cada empresa: com as duas na tela, o grupo junta código e nome, para a categoria da Waze não
 * aparecer sob o nome do grupo da Plugga.
 */
export function categoriasAgrupadas(opcoes: Pick<OpcoesDoFinanceiro, "categorias" | "grupos">, empresa: CompanyKey | null, busca = ""): GrupoDeCategorias[] {
  const q = normalizar(busca);
  const chaveDe = (codigo: string, nome: string) => `${codigo}|${normalizar(nome)}`;
  const ordem = new Map<string, number>();
  for (const g of opcoes.grupos ?? []) {
    if (empresa && g.empresa !== empresa) continue;
    const chave = chaveDe(g.codigo, g.nome);
    ordem.set(chave, Math.min(g.ordem, ordem.get(chave) ?? g.ordem));
  }
  const grupos = new Map<string, GrupoDeCategorias>();
  const ordenadas = opcoes.categorias
    .filter((c) => !empresa || c.empresa === empresa)
    .filter((c) => !q || normalizar(`${c.nome} ${c.codigo} ${c.grupo.codigo} ${c.grupo.nome}`).includes(q))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }) || a.empresa.localeCompare(b.empresa));
  for (const categoria of ordenadas) {
    const chave = chaveDe(categoria.grupo.codigo, categoria.grupo.nome);
    const grupo = grupos.get(chave) ?? { chave, codigo: categoria.grupo.codigo, nome: categoria.grupo.nome, categorias: [] };
    grupo.categorias.push(categoria);
    grupos.set(chave, grupo);
  }
  const posicao = (g: GrupoDeCategorias) => [g.categorias[0]!.tipo === "receita" ? 0 : 1, ordem.get(g.chave) ?? Number.MAX_SAFE_INTEGER] as const;
  return [...grupos.values()].sort((a, b) => posicao(a)[0] - posicao(b)[0] || posicao(a)[1] - posicao(b)[1] || a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

/** "17 categorias em 9 grupos". */
export function contagemDasCategorias(grupos: GrupoDeCategorias[]): string {
  const n = grupos.reduce((s, g) => s + g.categorias.length, 0);
  return `${n === 1 ? "1 categoria" : `${n} categorias`} em ${grupos.length === 1 ? "1 grupo" : `${grupos.length} grupos`}`;
}

/** Os bancos do menu da conta (Figma 08D); o que não está aqui entra em "Outro banco", como texto. */
export const BANCOS = ["Itaú", "Banco do Brasil", "Sicoob", "Bradesco", "Caixa", "Santander", "Inter", "Nubank", "Banco da Amazônia"] as const;

/** O banco da lista com o mesmo nome do cadastro, sem diferenciar acento nem maiúscula. */
export const bancoDaLista = (banco: string): string | null => BANCOS.find((b) => normalizar(b) === normalizar(banco)) ?? null;

const centavos = (valor: string) => Math.round(Number(valor) * 100);
const emDecimal = (c: number) => (c / 100).toFixed(2);

/**
 * A faixa de cima das contas: quantas ativas, o total dos saldos visíveis, a parte de cada conta na barra (só saldo positivo)
 * e o total por empresa. Sem nenhum saldo visível, `total` é nulo.
 */
export function resumoDasContas(contas: readonly ContaCorrente[]) {
  const ativas = contas.filter((c) => c.ativa);
  const comSaldo = ativas.filter((c) => c.saldoCalculado);
  const soma = (lista: readonly ContaCorrente[]) => lista.reduce((s, c) => s + centavos(c.saldoCalculado!), 0);
  const empresas = [...new Set(comSaldo.map((c) => c.empresa))].sort();
  return {
    ativas: ativas.length,
    total: comSaldo.length ? emDecimal(soma(comSaldo)) : null,
    partes: empresas.flatMap((e) => comSaldo.filter((c) => c.empresa === e && centavos(c.saldoCalculado!) > 0)
      .map((c, indice) => ({ id: c.id, empresa: e, indice, peso: centavos(c.saldoCalculado!) }))),
    porEmpresa: empresas.map((e) => ({ empresa: e, total: emDecimal(soma(comSaldo.filter((c) => c.empresa === e))) })),
  };
}
