import type { MotivoDeForaDoLote } from "@plugga/shared";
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

/** O lançamento menos o extrato, com sinal, como a API manda em `valorDiferente`. */
export const diferencaDoPar = (valorDaLinha: string, valorDoLancamento: string): string =>
  ((Math.round(Number(valorDoLancamento) * 100) - Math.round(Math.abs(Number(valorDaLinha)) * 100)) / 100).toFixed(2);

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
/** `null`: sem par na tela (a busca não achou nada) não há lote a oferecer. */
export const rotuloDoLote = (n: number): string | null => (n === 0 ? null : n === 1 ? "Conciliar o sugerido" : `Conciliar os ${n}`);

/** O texto do pop-up de sucesso: "Clínica Vida Plena bateu com o extrato do Itaú PJ." */
export const textoDoSucesso = (favorecido: string, conta: string | null): string => `${favorecido} bateu com o extrato${conta ? ` do ${conta}` : ""}.`;

/** "19 de 30 conciliados" no pop-up de sucesso. */
export const progressoDoSucesso = (conciliados: number, total: number): string => `${conciliados} de ${total} conciliados`;

// ---------------------------------------------------------------- o lado do Plugga OS

/** A chave do lado do Plugga OS, a mesma que a API usa nos candidatos: na entrada, o recebimento; na saída, o lançamento. */
export const chaveDoLado = (l: Pick<LancamentoNaConciliacao, "id" | "baixaId">): string => l.baixaId ?? l.id;

/**
 * As linhas do "Criar as N tarifas": as que ainda oferecem "Criar tarifa". A ligada à mão a um lançamento e a que tem um
 * lançamento possível ficam de fora, senão a tarifa viraria uma segunda despesa.
 */
export function tarifasDoLote<M extends Pick<MovimentoDoExtrato, "id" | "pareceTarifa"> & { candidatos?: readonly string[] | undefined }>(linhas: readonly M[], ligadas: ReadonlySet<string>): M[] {
  return linhas.filter((m) => m.pareceTarifa && !m.candidatos?.length && !ligadas.has(m.id));
}

// ---------------------------------------------------------------- linha com mais de um lançamento possível

export type LinhaComCandidatos = { id: string; candidatos: readonly string[] };
export type EscolhaDaLinha = {
  /** A pessoa precisa escolher: há mais de um candidato, ou o candidato também serve a outra linha. */
  precisaEscolher: boolean;
  /** O lançamento da linha: o único, ou o que a pessoa escolheu; nulo enquanto não escolhe. */
  escolhido: string | null;
  /** Os candidatos que outra linha já escolheu (aparecem desligados no menu). */
  emOutraLinha: ReadonlySet<string>;
};

/** A escolha "Nenhum destes" do menu: a linha fica sem lançamento possível. */
export const NENHUM_DESTES = "";

/** As linhas como a tela as trata: sem os candidatos onde a pessoa disse "Nenhum destes". */
export function semOsDispensados<L extends { id: string; candidatos?: readonly string[] | undefined }>(linhas: readonly L[], escolhidos: Readonly<Record<string, string>>): (L & { candidatos: string[] })[] {
  return linhas.map((l) => ({ ...l, candidatos: escolhidos[l.id] === NENHUM_DESTES ? [] : [...(l.candidatos ?? [])] }));
}

/**
 * Qual lançamento cada linha sem par mostra. Com um candidato só, e só dela, ele aparece direto. Ambígua, a linha não mostra nenhum
 * até a pessoa escolher; um lançamento escolhido numa linha não pode ser escolhido em outra.
 */
export function escolhasDasLinhas(linhas: readonly LinhaComCandidatos[], escolhidos: Readonly<Record<string, string>>): Map<string, EscolhaDaLinha> {
  const usos = new Map<string, number>();
  for (const l of linhas) for (const c of l.candidatos) usos.set(c, (usos.get(c) ?? 0) + 1);
  const ambigua = (l: LinhaComCandidatos) => l.candidatos.length > 1 || l.candidatos.some((c) => (usos.get(c) ?? 0) > 1);
  const daLinha = new Map<string, string>();
  const tomados = new Set<string>();
  for (const l of linhas) {
    const e = escolhidos[l.id];
    if (ambigua(l) && e !== undefined && l.candidatos.includes(e) && !tomados.has(e)) { daLinha.set(l.id, e); tomados.add(e); }
  }
  return new Map(linhas.map((l) => {
    const precisaEscolher = ambigua(l);
    const escolhido = precisaEscolher ? daLinha.get(l.id) ?? null : l.candidatos[0] ?? null;
    const emOutraLinha = new Set(l.candidatos.filter((c) => tomados.has(c) && daLinha.get(l.id) !== c));
    return [l.id, { precisaEscolher, escolhido, emOutraLinha }];
  }));
}

/** "2 lançamentos possíveis". */
export const rotuloDosPossiveis = (n: number): string => (n === 1 ? "1 lançamento possível" : `${n} lançamentos possíveis`);

const PORQUE_FICOU_DE_FORA: Record<MotivoDeForaDoLote, [string, string]> = {
  lancamento_mudou: ["o lançamento mudou", "os lançamentos mudaram"],
  ja_conciliado: ["já tinha sido conciliado", "já tinham sido conciliados"],
  deixou_de_ser_sugerido: ["deixou de ser uma sugestão", "deixaram de ser sugestões"],
};

/** O aviso depois do "Conciliar os N": quantos foram e, se algum par da tela ficou de fora, quantos e por quê. */
export function avisoDoLote(conciliados: number, deFora: readonly { motivo: MotivoDeForaDoLote; tipo: "entrada" | "saida" }[]): string {
  const feitos = conciliados === 0 ? "Nenhum par conciliado." : `${conciliados} ${conciliados === 1 ? "par conciliado" : "pares conciliados"}.`;
  const n = deFora.length;
  if (n === 0) return feitos;
  const um = n === 1 ? 0 : 1;
  const [primeiro] = deFora;
  let porque = "mudaram enquanto a tela estava aberta";
  if (deFora.every((f) => f.motivo === primeiro!.motivo)) {
    porque = PORQUE_FICOU_DE_FORA[primeiro!.motivo][um];
    // Do mesmo lado, o aviso nomeia o que mudou: o recebimento ou o pagamento.
    if (primeiro!.motivo === "lancamento_mudou" && deFora.every((f) => f.tipo === primeiro!.tipo)) {
      porque = (primeiro!.tipo === "entrada" ? ["o recebimento mudou", "os recebimentos mudaram"] : ["o pagamento mudou", "os pagamentos mudaram"])[um]!;
    }
  }
  return `${feitos} ${n} ${n === 1 ? "ficou" : "ficaram"} de fora porque ${porque}.`;
}
