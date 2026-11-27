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

/**
 * O teto do preço, em centavos (R$ 100 milhões). Antes de qualquer conta com os itens, cada parcela e a soma são
 * conferidas contra ele: acima disso há erro e o valor fica zerado, e nenhuma multiplicação passa de 10^14, bem
 * abaixo do maior inteiro seguro.
 */
export const TETO_DO_PRECO = 10_000_000_000;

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
  /** Por que o preço não pôde ser calculado (acima do teto); nulo quando está tudo certo. */
  erro: string | null;
};

const MENSAGEM_DO_TETO = "O preço passa de R$ 100 milhões; confira os valores e as quantidades.";

export function calcularPreco({ custoDoKit, maoDeObra, potenciaKwp, itens }: { custoDoKit: number; maoDeObra: number; potenciaKwp: number; itens: readonly ItemDePreco[] }): PrecoDaProposta {
  const custo = custoDoKit + maoDeObra;
  const vazio = (erro: string | null): PrecoDaProposta => ({ custoDoKit, maoDeObra, custo, itens: itens.map((i) => ({ ...i, montante: 0 })), valor: 0, margem: 0, comissao: 0, lucro: 0, erro });
  const dentroDoTeto = (n: number) => Number.isFinite(n) && n >= 0 && n <= TETO_DO_PRECO;
  if (!dentroDoTeto(custoDoKit) || !dentroDoTeto(maoDeObra) || !dentroDoTeto(custo)) return vazio(MENSAGEM_DO_TETO);
  const somaDoPreco = validarItensDePreco(itens) ? 0 : somaDosPercentuaisDoPreco(itens);
  // Cada item é conferido antes de virar dinheiro: valor × kWp pode estourar o inteiro seguro, então a conta é feita em ponto flutuante só para conferir.
  const bruto = itens.map((i) => (i.tipo === "percentual-do-kit" ? (custoDoKit * i.valor) / 10_000 : i.tipo === "percentual-do-servico" ? (maoDeObra * i.valor) / 10_000 : i.tipo === "por-kwp" ? i.valor * potenciaKwp : i.tipo === "fixo" ? i.valor : 0));
  if (!bruto.every(dentroDoTeto) || !dentroDoTeto(custo + bruto.reduce((s, v) => s + v, 0))) return vazio(MENSAGEM_DO_TETO);
  const fixos = bruto.map((v) => Math.round(v));
  const base = custo + fixos.reduce((s, v) => s + v, 0);
  const valor = somaDoPreco > 0 ? Math.round((base * 10_000) / (10_000 - somaDoPreco)) : base;
  if (!dentroDoTeto(valor)) return vazio(MENSAGEM_DO_TETO);
  const calculados: ItemCalculado[] = itens.map((i, k) => ({ ...i, montante: i.tipo === "percentual-do-preco" ? 0 : (fixos[k] ?? 0) }));
  // Os percentuais do preço repartem exatamente valor − base: cada um leva o piso do seu valor exato e o resíduo vai, um centavo
  // por vez, para os maiores restos (maior resto primeiro, em caso de empate o primeiro da lista); nenhum item fica negativo.
  if (somaDoPreco > 0) {
    const doPreco = calculados.flatMap((i, k) => (i.tipo === "percentual-do-preco" ? [{ k, exato: (valor * i.valor) / 10_000 }] : []));
    const pisos = doPreco.map(({ exato }) => Math.floor(exato));
    let residuo = valor - base - pisos.reduce((s, v) => s + v, 0);
    const porResto = doPreco.map(({ k, exato }, n) => ({ n, k, resto: exato - (pisos[n] ?? 0) }));
    const ordem = [...porResto].sort((x, y) => (residuo >= 0 ? y.resto - x.resto : x.resto - y.resto) || x.n - y.n);
    const passo = residuo >= 0 ? 1 : -1;
    for (let volta = 0; residuo !== 0 && volta < 4; volta += 1) {
      for (const { n } of ordem) {
        if (residuo === 0) break;
        if (passo < 0 && (pisos[n] ?? 0) <= 0) continue;
        pisos[n] = (pisos[n] ?? 0) + passo;
        residuo -= passo;
      }
    }
    doPreco.forEach(({ k }, n) => { calculados[k] = { ...calculados[k]!, montante: pisos[n] ?? 0 }; });
  }
  const total = (marca: "comissao" | "lucro") => calculados.filter((i) => i[marca]).reduce((s, i) => s + i.montante, 0);
  return { custoDoKit, maoDeObra, custo, itens: calculados, valor, margem: valor - custo, comissao: total("comissao"), lucro: total("lucro"), erro: null };
}
