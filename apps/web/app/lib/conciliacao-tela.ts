import type { ExtratoImportado, LancamentoNaConciliacao, MovimentoDoExtrato } from "@plugga/shared";

import { diaCurto } from "./compras.ts";
import { diaDaPessoa, horaDaPessoa } from "./fuso.ts";

/**
 * A tela de Conciliação do Figma (04A a 04G5): os textos dos cartões, a busca e as leituras do extrato. A regra de negócio (o que concilia,
 * quem corrige, quem cria) continua em `lib/conciliacao.ts`.
 */

const MENOS = "−";
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");

/** O valor do extrato com sinal ("+ R$ 1.980,00", "− R$ 489,90"): crédito é positivo, débito negativo. */
export function valorDoExtrato(valor: string): { texto: string; credito: boolean } {
  const n = Number(valor);
  return { texto: `${n < 0 ? MENOS : "+"} ${reais(Math.abs(n))}`, credito: n >= 0 };
}

/** O valor do lançamento: a entrada soma, a saída tira. */
export function valorDoLancamentoNaConciliacao(l: Pick<LancamentoNaConciliacao, "tipo" | "valor">): { texto: string; credito: boolean } {
  const credito = l.tipo === "entrada";
  return { texto: `${credito ? "+" : MENOS} ${reais(Math.abs(Number(l.valor)))}`, credito };
}

/** "2026-12-18" → "18 dez". */
export const diaDaConciliacao = (dia: string): string => diaCurto(dia);

/** O texto de "Falta conciliar" etc. em reais. */
export const valorEmReaisDaConciliacao = (valor: string): string => reais(Math.abs(Number(valor)));

/** A porcentagem conciliada, inteira. */
export const porcentagemConciliada = (conciliados: number, total: number): number => (total > 0 ? Math.round((conciliados / total) * 100) : 0);

/** "R$ 30,00 a menos" / "a mais": a diferença do par com valor diferente (lançamento menos extrato). */
export function textoDaDiferenca(diferenca: string): string {
  const n = Number(diferenca);
  return `${reais(Math.abs(n))} ${n < 0 ? "a menos" : "a mais"}`;
}

/** "Extrato lido hoje, 08:12" / "Extrato lido em 18/12, 08:12" / "Nenhum extrato neste período". */
export function quandoFoiLido(extratos: readonly Pick<ExtratoImportado, "importadoEm">[], hoje: string): string {
  const recente = [...extratos].sort((a, b) => b.importadoEm.localeCompare(a.importadoEm))[0];
  if (!recente) return "Nenhum extrato neste período";
  const dia = diaDaPessoa(recente.importadoEm);
  const hora = horaDaPessoa(recente.importadoEm);
  return dia === hoje ? `Extrato lido hoje, ${hora}` : `Extrato lido em ${dia.slice(8, 10)}/${dia.slice(5, 7)}, ${hora}`;
}

/** A última leitura do extrato de cada conta, pelos arquivos que a tela conhece (as contas sem arquivo no período ficam de fora). */
export function leiturasPorConta(extratos: readonly Pick<ExtratoImportado, "contaCorrenteId" | "importadoEm">[]): Record<string, string> {
  const mapa: Record<string, string> = {};
  for (const e of extratos) if (!mapa[e.contaCorrenteId] || e.importadoEm > mapa[e.contaCorrenteId]!) mapa[e.contaCorrenteId] = e.importadoEm;
  return mapa;
}

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

/** A busca "no extrato": casa a descrição, o favorecido, o código e o valor (com ou sem pontuação). */
export function casaComABusca(busca: string, textos: readonly (string | null | undefined)[], valores: readonly string[] = []): boolean {
  const alvo = semAcento(busca.trim());
  if (!alvo) return true;
  if (textos.some((t) => t && semAcento(t).includes(alvo))) return true;
  const digitos = alvo.replace(/[^\d,.-]/g, "");
  if (!digitos) return false;
  const limpo = digitos.replace(/\./g, "").replace(",", ".");
  return valores.some((v) => { const n = Math.abs(Number(v)); return n.toFixed(2) === Number(limpo).toFixed(2) || n.toFixed(2).replace(".", ",").includes(digitos) || String(Math.abs(Number(v))).includes(limpo); });
}

/** Quantos pares o celular mostra antes do "Ver mais". */
export const PARES_NO_CELULAR = 2;

/** Quantos pares o desktop mostra por seção antes do "Ver mais" (a página não vira uma lista sem fim). */
export const PARES_NO_DESKTOP = 5;

/** Os textos de cada ação do centro. */
export function rotuloDaCriacao(movimento: Pick<MovimentoDoExtrato, "valor" | "pareceTarifa">): string {
  if (movimento.pareceTarifa) return "Criar tarifa";
  return Number(movimento.valor) >= 0 ? "Criar receita" : "Criar despesa";
}

/** O título do botão da seção "Sem lançamento": "Criar a tarifa" / "Criar as 2 tarifas". */
export const rotuloDasTarifas = (n: number): string => (n === 1 ? "Criar a tarifa" : `Criar as ${n} tarifas`);

/** O título do botão da seção "Sugeridos": "Conciliar o sugerido" / "Conciliar os 6". */
export const rotuloDoLote = (n: number): string => (n === 1 ? "Conciliar o sugerido" : `Conciliar os ${n}`);

/** O texto do pop-up de sucesso: "Clínica Vida Plena bateu com o extrato do Itaú PJ." */
export const textoDoSucesso = (favorecido: string, conta: string | null): string => `${favorecido} bateu com o extrato${conta ? ` do ${conta}` : ""}.`;

/** "19 de 30 conciliados" no pop-up de sucesso. */
export const progressoDoSucesso = (conciliados: number, total: number): string => `${conciliados} de ${total} conciliados`;
