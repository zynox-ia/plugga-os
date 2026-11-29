/**
 * A leitura dos ids que um relatório ou modelo salvo guarda e que a tela ainda não conhece (PLU-360): cliente, fornecedor,
 * projeto e conta fora do lote de 500 das opções. Sem o nome e a EMPRESA deles, a troca de empresa do modal não consegue
 * limpá-los, e salvar nesse intervalo grava uma combinação incompatível (uma conta da Plugga com a empresa Waze). Por isso
 * o modal só libera o "Gerar" depois que cada id é lido, e mostra o erro (com "Tentar de novo") se a leitura falhar.
 * Regra pura, sem React: quem lê (`buscar`) devolve `null` quando a leitura falha (resposta de erro, corpo fora do
 * contrato ou sem conexão).
 */

export type LeituraDoId = "lendo" | "pronto" | "erro";
export type SituacaoDosIds = { lendo: boolean; falhou: boolean };

export type ResolvedorDeIds = {
  /**
   * Pede o que ainda não foi pedido (ou, com `denovo`, o que falhou). Os ids já conhecidos pela tela, lidos ou em leitura
   * ficam de fora. Devolve quando a resposta chegou.
   */
  resolver(ids: readonly string[], conhecido: (id: string) => boolean, denovo?: boolean): Promise<void>;
  /**
   * O que falta para os ids estarem resolvidos: ainda sendo lidos (ou nem pedidos, no instante entre a troca dos filtros e o
   * pedido) ou com a leitura falha. Id conhecido da tela e id já lido não esperam nada.
   */
  situacao(ids: readonly string[], conhecido: (id: string) => boolean): SituacaoDosIds;
};

export function criarResolvedorDeIds<T>(
  /** Lê os itens desses ids; `null` é a falha. Um id que o servidor não devolve (apagado, fora do acesso) não é falha. */
  buscar: (ids: readonly string[]) => Promise<T | null>,
  /** Guarda o que foi lido. */
  aoLer: (lido: T) => void,
  /** Avisa que a situação de algum id mudou (a tela se redesenha). */
  aoMudar: () => void,
): ResolvedorDeIds {
  const leituras = new Map<string, LeituraDoId>();
  return {
    async resolver(ids, conhecido, denovo = false) {
      const faltam = [...new Set(ids)].filter((id) => {
        if (conhecido(id)) return false;
        const leitura = leituras.get(id);
        return leitura === undefined || (denovo && leitura === "erro");
      });
      if (!faltam.length) return;
      for (const id of faltam) leituras.set(id, "lendo");
      aoMudar();
      let lido: T | null = null;
      try { lido = await buscar(faltam); } catch { lido = null; }
      if (lido !== null) aoLer(lido);
      for (const id of faltam) leituras.set(id, lido === null ? "erro" : "pronto");
      aoMudar();
    },
    situacao(ids, conhecido) {
      let lendo = false;
      let falhou = false;
      for (const id of ids) {
        if (conhecido(id)) continue;
        const leitura = leituras.get(id);
        if (leitura === "pronto") continue;
        if (leitura === "erro") falhou = true;
        else lendo = true;
      }
      return { lendo, falhou };
    },
  };
}
