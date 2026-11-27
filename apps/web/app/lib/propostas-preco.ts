/**
 * O preço da proposta por itens configuráveis (protótipo, PLU-315). Sobre o custo (kit com frete + mão de obra e
 * instalação) entram itens: valor fixo, por kWp, percentual do kit, percentual do serviço e percentual do preço de
 * venda. Cada item pode ser marcado como comissão e/ou lucro. Os quatro primeiros tipos somam ao custo; os
 * percentuais do preço (lucro, comissão, impostos) pesam sobre o valor final: valor = base ÷ (1 − soma deles).
 * Como a Waze precifica é pergunta aberta: os padrões abaixo são só um ponto de partida visível e editável.
 */
export type TipoDeItemDePreco = "percentual-do-preco" | "percentual-do-kit" | "percentual-do-servico" | "por-kwp" | "fixo";
export const tiposDeItemDePreco: readonly TipoDeItemDePreco[] = ["percentual-do-preco", "percentual-do-kit", "percentual-do-servico", "por-kwp", "fixo"];
export const ROTULO_DO_TIPO_DE_ITEM: Record<TipoDeItemDePreco, string> = {
  "percentual-do-preco": "% do preço de venda", "percentual-do-kit": "% do kit", "percentual-do-servico": "% do serviço", "por-kwp": "Por kWp", fixo: "Valor fixo",
};
/** Se o valor do item é um percentual (em pontos-base: 2000 = 20%) ou dinheiro (centavos; por kWp, centavos por kWp). */
export const itemEhPercentual = (tipo: TipoDeItemDePreco) => tipo === "percentual-do-preco" || tipo === "percentual-do-kit" || tipo === "percentual-do-servico";

export type ItemDePreco = { id: string; nome: string; tipo: TipoDeItemDePreco; valor: number; comissao: boolean; lucro: boolean };
export type ItemCalculado = ItemDePreco & { montante: number };

export const ITENS_DE_PRECO_PADRAO: readonly ItemDePreco[] = [
  { id: "lucro", nome: "Lucro", tipo: "percentual-do-preco", valor: 2000, comissao: false, lucro: true },
  { id: "comissao", nome: "Comissão do vendedor", tipo: "percentual-do-preco", valor: 500, comissao: true, lucro: false },
];

/** Os itens padrão com a margem total pedida (pontos-base): comissão de 5% e o resto de lucro. */
export function itensComMargemTotal(margemBp: number): ItemDePreco[] {
  const comissao = Math.min(500, margemBp);
  return ITENS_DE_PRECO_PADRAO.map((i) => (i.id === "lucro" ? { ...i, valor: margemBp - comissao } : { ...i, valor: comissao }));
}

export const itemNovo = (id: string, tipo: TipoDeItemDePreco): ItemDePreco => ({ id, nome: tipo === "percentual-do-preco" ? "Percentual" : ROTULO_DO_TIPO_DE_ITEM[tipo], tipo, valor: 0, comissao: false, lucro: false });

const somaDosPercentuaisDoPreco = (itens: readonly ItemDePreco[]) => itens.filter((i) => i.tipo === "percentual-do-preco").reduce((s, i) => s + i.valor, 0);

export function validarItensDePreco(itens: readonly ItemDePreco[]): { mensagem: string } | null {
  const soma = somaDosPercentuaisDoPreco(itens);
  return soma >= 10_000 ? { mensagem: `Os percentuais do preço somam ${soma / 100}%; precisam ficar abaixo de 100%.` } : null;
}

export type PrecoDaProposta = {
  custoDoKit: number;
  maoDeObra: number;
  /** Kit mais mão de obra. */
  custo: number;
  itens: ItemCalculado[];
  valor: number;
  /** O que passou do custo: lucro, comissão e o resto dos itens. */
  margem: number;
  comissao: number;
  lucro: number;
};

export function calcularPreco({ custoDoKit, maoDeObra, potenciaKwp, itens }: { custoDoKit: number; maoDeObra: number; potenciaKwp: number; itens: readonly ItemDePreco[] }): PrecoDaProposta {
  const custo = custoDoKit + maoDeObra;
  const somaDoPreco = validarItensDePreco(itens) ? 0 : somaDosPercentuaisDoPreco(itens);
  const fixos = itens.map((i) => {
    if (i.tipo === "percentual-do-kit") return Math.round((custoDoKit * i.valor) / 10_000);
    if (i.tipo === "percentual-do-servico") return Math.round((maoDeObra * i.valor) / 10_000);
    if (i.tipo === "por-kwp") return Math.round(i.valor * potenciaKwp);
    if (i.tipo === "fixo") return i.valor;
    return 0;
  });
  const base = custo + fixos.reduce((s, v) => s + v, 0);
  const valor = somaDoPreco > 0 ? Math.round((base * 10_000) / (10_000 - somaDoPreco)) : base;
  const calculados: ItemCalculado[] = itens.map((i, k) => ({ ...i, montante: i.tipo === "percentual-do-preco" ? (somaDoPreco > 0 ? Math.round((valor * i.valor) / 10_000) : 0) : (fixos[k] ?? 0) }));
  const total = (marca: "comissao" | "lucro") => calculados.filter((i) => i[marca]).reduce((s, i) => s + i.montante, 0);
  return { custoDoKit, maoDeObra, custo, itens: calculados, valor, margem: valor - custo, comissao: total("comissao"), lucro: total("lucro") };
}
