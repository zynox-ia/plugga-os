/**
 * O ambiente que as regras de acesso às páginas leem (`NODE_ENV`). Nenhum módulo
 * tem mais portão por variável: o Financeiro (PLU-365, decisão D1) e a Engenharia
 * (PLU-365, decisão D2) estão sempre ligados, e o acesso vem das telas e permissões.
 * Só o protótipo das Propostas segue fechado fora do desenvolvimento
 * (lib/prototipo-das-propostas.ts).
 */
export type AmbienteDosRecursos = { NODE_ENV?: string };
