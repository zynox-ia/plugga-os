import type { CaixaDeNotificacoes, CategoriaDeNotificacao, EscolhaDeNotificacao, PreferenciasDeNotificacao } from "@plugga/shared";

/** Regras e chamadas das notificações (Figma 03A e 03B). */

export type CanalEscolhido = "sistema" | "email";

/** Nome curto para a frase da barra; o da tabela fica na tela. */
const NOME_NA_FRASE: Record<CategoriaDeNotificacao, string> = {
  aprovacoes: "Aprovações", tarefas: "Tarefas", ordens_de_servico: "Ordens de serviço", compras: "Compras", integracoes: "Integrações",
};
const emLista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

export const mudou = (antes: readonly EscolhaDeNotificacao[], agora: EscolhaDeNotificacao, canal: CanalEscolhido): boolean =>
  antes.find((item) => item.categoria === agora.categoria)?.[canal] !== agora[canal];

/** Quantas caixas mudaram e o que isso quer dizer: "Compras e Integrações passam a chegar por e-mail." */
export function resumoDasMudancas(antes: readonly EscolhaDeNotificacao[], depois: readonly EscolhaDeNotificacao[]): { total: number; frase: string } {
  let total = 0;
  const frases: string[] = [];
  for (const canal of ["sistema", "email"] as const) {
    for (const liga of [true, false]) {
      const nomes = depois.filter((item) => item[canal] === liga && mudou(antes, item, canal)).map((item) => NOME_NA_FRASE[item.categoria]);
      if (nomes.length === 0) continue;
      total += nomes.length;
      const onde = canal === "email" ? "por e-mail" : "no sistema";
      // Todos os nomes são plurais: a frase não muda com a quantidade.
      frases.push(`${emLista.format(nomes)} ${liga ? "passam a chegar" : "deixam de chegar"} ${onde}.`);
    }
  }
  return { total, frase: frases.join(" ") };
}

/** "agora", "5 min", "3 h", "2 dias": cabe na coluna do sino. */
export function tempoCurto(em: string, agora = new Date()): string {
  const minutos = Math.floor((agora.getTime() - new Date(em).getTime()) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `${minutos} min`;
  if (minutos < 24 * 60) return `${Math.floor(minutos / 60)} h`;
  const dias = Math.floor(minutos / (24 * 60));
  return dias === 1 ? "1 dia" : `${dias} dias`;
}

async function pedir<T>(caminho: string, metodo: "GET" | "POST" | "PUT", corpo?: object): Promise<T> {
  const resposta = await fetch(`/api/notificacoes${caminho}`, {
    method: metodo,
    cache: "no-store",
    ...(corpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) } : {}),
  }).catch(() => null);
  if (!resposta) throw new Error("Verifique sua conexão e tente novamente.");
  if (!resposta.ok) throw new Error(resposta.status === 429 ? "Muitas tentativas. Aguarde um minuto e tente novamente." : "O sistema não respondeu como devia. Tente novamente.");
  return (await resposta.json()) as T;
}

export const lerCaixa = () => pedir<CaixaDeNotificacoes>("", "GET");
/** Sem ids, todas. */
export const marcarLidas = (ids?: string[]) => pedir<CaixaDeNotificacoes>("/lidas", "POST", ids ? { ids } : {});
export const lerPreferencias = () => pedir<PreferenciasDeNotificacao>("/preferencias", "GET");
export const gravarPreferencias = (escolhas: readonly EscolhaDeNotificacao[]) => pedir<PreferenciasDeNotificacao>("/preferencias", "PUT", { escolhas });
