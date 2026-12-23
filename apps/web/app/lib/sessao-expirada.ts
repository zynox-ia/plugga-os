// Extensão explícita: este módulo também roda sob `node --test` (test/sessao-expirada.test.ts).
import { paginaPublica } from "./public-paths.ts";

/** Para quem não usa `fetch` (o envio com progresso, por XHR) avisar do 401. */
export const EVENTO_DE_401 = "plugga:401";

/** Endereço do login que devolve a pessoa para onde ela estava. */
export function enderecoDoLogin(caminho: string, busca: string): string {
  return `/login?redirectTo=${encodeURIComponent(`${caminho}${busca}`)}`;
}

/**
 * Trata o 401 num lugar só, para todas as telas. Um 401 pode ter outro motivo
 * (código de verificação errado), então `/api/auth/me` confirma que a sessão
 * acabou antes de avisar. A resposta segue para a tela sem alteração.
 */
export function vigiarSessao(
  original: typeof fetch,
  { origem, pagina, aoExpirar }: { origem: string; pagina: () => string; aoExpirar: () => void },
): { fetch: typeof fetch; conferir: () => Promise<void> } {
  async function conferir() {
    if (paginaPublica(pagina())) return;
    try {
      const sessao = await original("/api/auth/me", { cache: "no-store" });
      if (sessao.status === 401) aoExpirar();
    } catch {
      // Sem conexão não é sessão vencida: quem pediu já mostra o erro dele.
    }
  }

  const vigiado: typeof fetch = async (entrada, opcoes) => {
    const resposta = await original(entrada, opcoes);
    if (resposta.status === 401) {
      const url = new URL(entrada instanceof Request ? entrada.url : String(entrada), origem);
      if (url.origin === origem && url.pathname.startsWith("/api/") && url.pathname !== "/api/auth/me") void conferir();
    }
    return resposta;
  };

  return { fetch: vigiado, conferir };
}
