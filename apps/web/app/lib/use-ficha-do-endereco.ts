"use client";

import { useRouter, useSearchParams } from "next/navigation";

/**
 * Ficha que abre em modal sobre a lista e mora no endereço (`?cliente=<id>`).
 *
 * Fechar troca o endereço na hora, sem esperar o servidor. Com `router.push` a ficha só sumia quando a lista
 * inteira voltava da API: passado meio segundo o modal reaparecia, cada novo clique recomeçava a espera, e
 * atualizar a página nesse meio-tempo abria a ficha de novo. A lista é relida depois, por trás.
 *
 * Devolve a ficha a mostrar (nula assim que o endereço deixa de citá-la) e a função de fechar.
 * Voltar no navegador reabre, porque quem manda é o endereço.
 */
export function useFichaDoEndereco<T>(parametro: string, ficha: T | null, semFicha: string): [T | null, () => void] {
  const router = useRouter();
  const noEndereco = useSearchParams().has(parametro);
  function fechar() {
    window.history.pushState(null, "", semFicha);
    router.refresh();
  }
  return [noEndereco ? ficha : null, fechar];
}
