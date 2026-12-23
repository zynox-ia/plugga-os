import { diaEmManaus } from "../compras/dias-uteis";

/**
 * Regras puras do Dashboard. Sem banco nem relógio: o dia de hoje entra como parâmetro.
 */

const emUtc = (dia: string) => Date.parse(`${dia}T00:00:00Z`);
const MS_POR_DIA = 86_400_000;
export const somarDias = (dia: string, dias: number): string => new Date(emUtc(dia) + dias * MS_POR_DIA).toISOString().slice(0, 10);

/** Os `quantos` meses ("aaaa-mm") que terminam no mês de `hoje`, o corrente por último. */
export function ultimosMeses(hoje: string, quantos = 6): string[] {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  return Array.from({ length: quantos }, (_, i) => new Date(Date.UTC(ano, mes - quantos + i, 1)).toISOString().slice(0, 7));
}

/** Segunda a sábado da semana de `hoje` (no domingo, a semana que acabou). */
export function semanaDeTrabalho(hoje: string): string[] {
  const diaDaSemana = new Date(emUtc(hoje)).getUTCDay();
  const segunda = somarDias(hoje, -((diaDaSemana + 6) % 7));
  return Array.from({ length: 6 }, (_, i) => somarDias(segunda, i));
}

/** Primeiro e último dia do trimestre de `hoje`. */
export function trimestreDe(hoje: string): { inicio: string; fim: string } {
  const ano = Number(hoje.slice(0, 4));
  const inicio = Math.floor((Number(hoje.slice(5, 7)) - 1) / 3) * 3;
  return {
    inicio: new Date(Date.UTC(ano, inicio, 1)).toISOString().slice(0, 10),
    fim: new Date(Date.UTC(ano, inicio + 3, 0)).toISOString().slice(0, 10),
  };
}

/** Percentual com uma casa; nulo quando não há sobre o que calcular. */
export const percentual = (parte: number, total: number): number | null => (total > 0 ? Math.round((parte / total) * 1000) / 10 : null);

export type ClasseDaDespesa = "operacional" | "imposto" | "juros" | "depreciacao";

/**
 * EBITDA e margem líquida do mês (regra aprovada pelo André, ainda sem a coluna na categoria):
 * EBITDA tira da receita só as despesas operacionais (impostos, juros e depreciação ficam de fora);
 * a margem líquida tira todas. Basta uma despesa sem classe para não haver número: nada se presume.
 */
export function resultadoDoMes(
  receita: number,
  despesas: readonly { valor: number; classe: ClasseDaDespesa | null }[],
): { ebitda: number | null; margemLiquida: number | null } {
  if (receita <= 0 || despesas.some((d) => d.classe === null)) return { ebitda: null, margemLiquida: null };
  const total = (filtro: (classe: ClasseDaDespesa | null) => boolean) => despesas.filter((d) => filtro(d.classe)).reduce((soma, d) => soma + d.valor, 0);
  return {
    ebitda: percentual(receita - total((c) => c === "operacional"), receita),
    margemLiquida: percentual(receita - total(() => true), receita),
  };
}

export type OrdemParaIndicadores = {
  abertaEm: Date;
  concluidaEm: Date;
  prazo: Date;
};

/** Entregue no prazo: concluída até o dia-limite (o mesmo recorte por dia das atrasadas). */
export const entregueNoPrazo = (o: Pick<OrdemParaIndicadores, "concluidaEm" | "prazo">): boolean => diaEmManaus(o.concluidaEm) <= diaEmManaus(o.prazo);

/** SLA: média, em dias de calendário de Manaus, entre abrir e concluir; uma casa. */
export function slaMedioEmDias(ordens: readonly Pick<OrdemParaIndicadores, "abertaEm" | "concluidaEm">[]): number | null {
  if (ordens.length === 0) return null;
  const soma = ordens.reduce((t, o) => t + (emUtc(diaEmManaus(o.concluidaEm)) - emUtc(diaEmManaus(o.abertaEm))) / MS_POR_DIA, 0);
  return Math.round((soma / ordens.length) * 10) / 10;
}
