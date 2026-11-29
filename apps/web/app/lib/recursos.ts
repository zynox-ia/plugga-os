/**
 * Portão de recurso em construção. Um módulo que ainda não está completo não
 * pode ir pela metade à produção numa promoção da `develop` para a `main`.
 *
 * O Financeiro não tem mais portão (PLU-365, decisão D1 do André em 29/11/2026):
 * está sempre ligado, nos dois lados; o acesso vem das telas e permissões dele.
 *
 * O prefixo `NEXT_PUBLIC_` faz o Next embutir o valor no bundle: o menu, que roda
 * no navegador, e o servidor leem o mesmo valor, sem mexer no `next.config.ts`.
 * Por isso o valor fica congelado no build: ligar em produção pela variável exige
 * um build novo, e pôr a variável só no `.env` do servidor não liga nada.
 */
export type AmbienteDosRecursos = { NODE_ENV?: string; NEXT_PUBLIC_ENGENHARIA_HABILITADO?: string };

/**
 * Engenharia e Obras (PLU-345 a PLU-350): o portão por `NODE_ENV` e pela
 * variável `NEXT_PUBLIC_ENGENHARIA_HABILITADO` (e `ENGENHARIA_HABILITADO` na API).
 * Desligado, o menu fica em breve e nenhuma página `/engenharia/*` abre: o
 * middleware leva à página inicial (e o `exigirPagina`, ao 404). As rotas da
 * API respondem 404 com `ENGENHARIA_HABILITADO` desligado.
 */
export function engenhariaHabilitado(
  ambiente: AmbienteDosRecursos = {
    NODE_ENV: process.env.NODE_ENV,
    // Lido por extenso: o Next só embute `process.env.NEXT_PUBLIC_*` escrito assim.
    NEXT_PUBLIC_ENGENHARIA_HABILITADO: process.env.NEXT_PUBLIC_ENGENHARIA_HABILITADO,
  },
): boolean {
  return ambiente.NODE_ENV === "development" || ambiente.NODE_ENV === "test" || ambiente.NEXT_PUBLIC_ENGENHARIA_HABILITADO === "true";
}
