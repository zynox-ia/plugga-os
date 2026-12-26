import type { CotacaoDoFornecedor, FornecedorNaLista, ResultadoDaCotacaoRecente, ResumoDoAnoDosFornecedores } from "@plugga/shared";

/** Contas da tela de Fornecedores (Figma 02A a 02L). Só arruma o que a API já calculou. */

export const POR_PAGINA = { cards: 6, lista: 8 } as const;

/** O resumo do ano que a API somou, com a parte de cada categoria e de quem mais vendeu. */
export function resumoDoAno({ total, porCategoria, maisComprado }: ResumoDoAnoDosFornecedores) {
  const soma = total === null ? null : Number(total);
  const parte = (valor: string) => (soma ? Math.round((Number(valor) / soma) * 100) : 0);
  return {
    total: soma,
    porCategoria: porCategoria.map((c) => ({ categoria: c.categoria, valor: Number(c.valor), percentual: parte(c.valor) })),
    maisComprado: maisComprado?.compradoNoAno && soma ? { fornecedor: maisComprado, percentual: parte(maisComprado.compradoNoAno) } : null,
  };
}

export type ColunaDeOrdem = "nome" | "cotacoes" | "entrega" | "comprado";
export type OrdemDeFornecedores = { coluna: ColunaDeOrdem; direcao: "asc" | "desc" };
export const ORDEM_INICIAL: OrdemDeFornecedores = { coluna: "comprado", direcao: "desc" };

export const proximaOrdemDeFornecedores = (atual: OrdemDeFornecedores, coluna: ColunaDeOrdem): OrdemDeFornecedores =>
  atual.coluna === coluna
    ? { coluna, direcao: atual.direcao === "asc" ? "desc" : "asc" }
    : { coluna, direcao: coluna === "nome" || coluna === "entrega" ? "asc" : "desc" };

/** Inativos sempre por último; sem dado vai para o fim do grupo, em qualquer direção; empate pelo nome. */
export function ordenarFornecedores<T extends FornecedorNaLista>(itens: readonly T[], ordem: OrdemDeFornecedores): T[] {
  const valor = (f: T): number | null =>
    ordem.coluna === "comprado" ? (f.compradoNoAno === null ? null : Number(f.compradoNoAno))
      : ordem.coluna === "entrega" ? f.prazoMedioDeEntregaDias
        : f.cotacoes === 0 ? null : f.vitorias;
  const nome = (f: T) => f.nomeFantasia || f.nome;
  const sinal = ordem.direcao === "asc" ? 1 : -1;
  return [...itens].sort((a, b) => {
    if (a.ativo !== b.ativo) return a.ativo ? -1 : 1;
    const pelosNomes = nome(a).localeCompare(nome(b), "pt-BR");
    if (ordem.coluna === "nome") return sinal * pelosNomes;
    const [va, vb] = [valor(a), valor(b)];
    if (va === null || vb === null) return va === vb ? pelosNomes : va === null ? 1 : -1;
    return sinal * (va - vb) || pelosNomes;
  });
}

export const textoDeVitorias = (vitorias: number, cotacoes: number): string | null => (cotacoes === 0 ? null : `venceu ${vitorias} de ${cotacoes}`);

export function textoDoPrazo(dias: number | null, uteis = false): string | null {
  if (dias === null) return null;
  const numero = dias.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const unidade = dias === 1 ? "dia" : "dias";
  return `${numero} ${unidade}${uteis ? (dias === 1 ? " útil" : " úteis") : ""}`;
}

/** A cotação do histórico nas três situações do desenho. */
export function resultadoNaFicha(c: Pick<CotacaoDoFornecedor, "resultado" | "pedido">): ResultadoDaCotacaoRecente {
  if (c.resultado === "venceu") return "venceu";
  return c.pedido.situacao === "cotacoes" || c.pedido.situacao === "aprovacao_compra" ? "em_analise" : "nao_venceu";
}

export const ROTULO_DO_RESULTADO_RECENTE: Record<ResultadoDaCotacaoRecente, string> = { venceu: "Venceu", em_analise: "Em análise", nao_venceu: "Não venceu" };

export const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

/** Altura de cada barra em % do maior mês; o maior fica em destaque. Mês sem compra não tem barra. */
export function barrasDoAno(meses: readonly (string | null)[]) {
  const maior = Math.max(0, ...meses.map((m) => Number(m ?? 0)));
  return MESES.map((mes, i) => {
    const valor = meses[i] ?? null;
    return { mes, valor, altura: valor === null || maior === 0 ? 0 : Math.max(8, Math.round((Number(valor) / maior) * 100)), destaque: valor !== null && Number(valor) === maior };
  });
}

export function paginar<T>(itens: readonly T[], pagina: number, porPagina: number) {
  const paginas = Math.max(1, Math.ceil(itens.length / porPagina));
  const atual = Math.min(Math.max(1, pagina), paginas);
  const inicio = (atual - 1) * porPagina;
  const visiveis = itens.slice(inicio, inicio + porPagina);
  return { visiveis, atual, paginas, texto: itens.length ? `Mostrando ${inicio + 1}–${inicio + visiveis.length} de ${itens.length}` : "" };
}
