/** O relógio do Financeiro, injetável (os testes o fixam). Mora à parte para o serviço de lançamentos e o das notas fiscais não se importarem em ciclo. */
export const RELOGIO_DO_FINANCEIRO = Symbol("RELOGIO_DO_FINANCEIRO");
export type Relogio = () => Date;
