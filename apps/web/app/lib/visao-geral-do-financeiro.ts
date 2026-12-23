import type { CaixaDiaADia, LancamentoResumo } from "@plugga/shared";

/**
 * Regras de apresentação da Visão geral do Financeiro (Figma 01A): valores curtos do gráfico, rótulos de prazo, geometria
 * do "Caixa dia a dia" e a proporção das contas. Funções puras, sem relógio implícito: o dia de hoje entra como parâmetro.
 */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

const partes = (dia: string) => dia.split("-").map(Number) as [number, number, number];

/** "2026-12-28" → "28 de dezembro". */
export function diaPorExtenso(dia: string): string {
  const [, mes, d] = partes(dia);
  return `${d} de ${MESES[mes - 1]}`;
}

/** "2026-11-30" → "30 nov". */
export function diaCurto(dia: string): string {
  const [, mes, d] = partes(dia);
  return `${d} ${MESES_CURTOS[mes - 1]}`;
}

/** Dias de `de` até `ate` (positivo quando `ate` é depois). */
export function diasEntreDatas(de: string, ate: string): number {
  const [a1, m1, d1] = partes(de);
  const [a2, m2, d2] = partes(ate);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

const dias = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

/** "há 21 dias", "hoje", "amanhã", "em 3 dias". */
export function prazoPorExtenso(vencimento: string, hoje: string): string {
  const n = diasEntreDatas(hoje, vencimento);
  if (n < 0) return `há ${dias(-n)}`;
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  return `em ${dias(n)}`;
}

/** "R$ 687,3 mil", "R$ 1,24 mi", "R$ 812"; só o número com `semMoeda` ("96,5 mil"). */
export function valorCompacto(valor: string | number, semMoeda = false): string {
  const n = Math.abs(typeof valor === "number" ? valor : Number(valor));
  const prefixo = semMoeda ? "" : "R$ ";
  const f = (x: number, casas: number) => x.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });
  if (!Number.isFinite(n)) return `${prefixo}0`;
  if (n >= 1e6) return `${prefixo}${f(n / 1e6, 2)} mi`;
  if (n >= 1e3) return `${prefixo}${f(n / 1e3, 1)} mil`;
  return `${prefixo}${f(n, 0)}`;
}

// ---------------------------------------------------------------- Caixa dia a dia

export type PontoDoGrafico = {
  dia: string | null;
  /** O que vai no eixo: "Vencidos", "Hoje" ou o número do dia. */
  rotulo: string;
  /** O título do detalhe: "Vencidos", "Hoje, 21 de dezembro" ou "28 de dezembro". */
  titulo: string;
  centro: number;
  entradas: number;
  saidas: number;
  /** Altura das barras, em px (0 quando não há valor). */
  alturaDeEntradas: number;
  alturaDeSaidas: number;
  saldo: number | null;
  /** O y do ponto da linha de saldo, ou nulo sem saldo. */
  yDoSaldo: number | null;
};

export type MedidasDoGrafico = {
  largura: number;
  /** Do topo do gráfico até a linha do zero. */
  yDoZero: number;
  /** Espaço para as barras de entrada e de saída, em px. */
  alturaDeCima: number;
  alturaDeBaixo: number;
  /** Faixa vertical da linha de saldo: o maior saldo em `yMin`, o menor em `yMax`. */
  yMin: number;
  yMax: number;
  alturaMinima: number;
};

export const MEDIDAS_DESKTOP = { yDoZero: 204, alturaDeCima: 170, alturaDeBaixo: 52, yMin: 54, yMax: 112, alturaMinima: 4 } as const;
export const MEDIDAS_MOBILE = { yDoZero: 184, alturaDeCima: 150, alturaDeBaixo: 46, yMin: 54, yMax: 104, alturaMinima: 3 } as const;

/**
 * Os pontos do gráfico: uma coluna por ponto, de largura igual. A escala é a mesma para entradas e saídas (cabe a maior
 * coluna nos dois espaços) e vem dos dias de hoje em diante: o balde dos vencidos costuma ser muito maior e, se mandasse
 * na escala, achataria todos os dias; ele é desenhado com a altura limitada ao espaço (o valor exato está no detalhe).
 * O valor que existe nunca some: ganha ao menos `alturaMinima`.
 */
export function pontosDoGrafico(caixa: Pick<CaixaDiaADia, "hoje" | "dias">, m: MedidasDoGrafico): PontoDoGrafico[] {
  const n = Number;
  const linhas = caixa.dias.map((d) => ({ d, entradas: d.entradas === null ? 0 : n(d.entradas), saidas: d.saidas === null ? 0 : n(d.saidas), saldo: d.saldo === null ? null : n(d.saldo) }));
  const dosDias = linhas.some((l) => l.d.dia !== null) ? linhas.filter((l) => l.d.dia !== null) : linhas;
  const maiorEntrada = Math.max(0, ...dosDias.map((l) => l.entradas));
  const maiorSaida = Math.max(0, ...dosDias.map((l) => l.saidas));
  const escalas = [maiorEntrada > 0 ? m.alturaDeCima / maiorEntrada : Infinity, maiorSaida > 0 ? m.alturaDeBaixo / maiorSaida : Infinity];
  const escala = Math.min(...escalas);
  const altura = (valor: number, limite: number) => (valor <= 0 || !Number.isFinite(escala) ? 0 : Math.min(limite, Math.max(m.alturaMinima, Math.round(valor * escala))));
  const saldos = linhas.map((l) => l.saldo).filter((s): s is number => s !== null);
  const menor = Math.min(...saldos);
  const maior = Math.max(...saldos);
  const yDoSaldo = (s: number | null) => (s === null ? null : maior === menor ? Math.round((m.yMin + m.yMax) / 2) : Math.round(m.yMax - ((s - menor) / (maior - menor)) * (m.yMax - m.yMin)));
  const coluna = m.largura / Math.max(1, linhas.length);
  return linhas.map((l, i) => {
    const dia = l.d.dia;
    const hoje = dia === caixa.hoje;
    return {
      dia,
      rotulo: dia === null ? "Vencidos" : hoje ? "Hoje" : String(partes(dia)[2]),
      titulo: dia === null ? "Vencidos" : hoje ? `Hoje, ${diaPorExtenso(dia)}` : diaPorExtenso(dia),
      centro: (i + 0.5) * coluna,
      entradas: l.entradas,
      saidas: l.saidas,
      alturaDeEntradas: altura(l.entradas, m.alturaDeCima),
      alturaDeSaidas: altura(l.saidas, m.alturaDeBaixo),
      saldo: l.saldo,
      yDoSaldo: yDoSaldo(l.saldo),
    };
  });
}

// ---------------------------------------------------------------- Saldo nas contas

/** As cores das fatias da barra de saldo nas contas, na ordem das contas (Figma 378:273468). */
export const CORES_DAS_CONTAS = ["#014F3C", "#00AF88", "#83D0B5", "#91CAC9"] as const;

/** A parte de cada conta no total, em % (só saldo positivo entra); as partes somam 100. */
export function partesDasContas(saldos: readonly number[]): number[] {
  const positivos = saldos.map((s) => (s > 0 ? s : 0));
  const total = positivos.reduce((a, b) => a + b, 0);
  return total === 0 ? positivos.map(() => 0) : positivos.map((s) => (s / total) * 100);
}

/** O nome da conta sem a empresa repetida no fim ("Itaú Plugga" → "Itaú"). */
export function nomeDaContaSemEmpresa(nome: string, empresaCurta: string): string {
  const limpo = nome.trim();
  const sufixo = new RegExp(`\\s*[·\\-–]?\\s*${empresaCurta}$`, "i");
  const resto = limpo.replace(sufixo, "").trim();
  return resto || limpo;
}

// ---------------------------------------------------------------- Vencimentos

export type AbaDeVencimento = "vencidos" | "hoje" | "7";

/** O título do item: a descrição (ou o favorecido) e, na cobrança, a competência. */
export function tituloDoVencimento(l: Pick<LancamentoResumo, "descricao" | "favorecido" | "tipo" | "competencia">, competenciaLegivel: (c: string) => string): string {
  const base = l.descricao.trim() || l.favorecido.nome;
  if (l.tipo !== "entrada" || !l.competencia) return base;
  const competencia = competenciaLegivel(l.competencia);
  return base.toLocaleLowerCase("pt-BR").includes(competencia) ? base : `${base} · ${competencia}`;
}

// ---------------------------------------------------------------- Tarefas de hoje

/** O maior prazo (o da última pendente), por instante e não pela ordem da lista; nulo sem pendência. */
export function prazoDaUltimaPendente(prazos: readonly string[]): string | null {
  let maior: string | null = null;
  for (const p of prazos) if (maior === null || Date.parse(p) > Date.parse(maior)) maior = p;
  return maior;
}

/** "9 até as 18:00": quantas faltam e o horário da última. Sem pendência, "Tudo concluído". */
export function textoDoRestanteDasTarefas(restantes: number, ultimoHorario: string | null): string {
  if (restantes === 0) return "Tudo concluído";
  return ultimoHorario ? `${restantes} até as ${ultimoHorario}` : `${restantes} a fazer`;
}

export const porcentagem = (feitas: number, total: number): number => (total === 0 ? 0 : Math.round((feitas / total) * 100));

/** "Saldo nas contas" (Figma 01A): os quatro maiores saldos no cartão; as outras ficam atrás de "Ver todas". */
export function contasDoCartao<T extends { saldo: string }>(contas: readonly T[]): { mostradas: T[]; restantes: T[] } {
  const ordenadas = [...contas].sort((a, b) => Number(b.saldo) - Number(a.saldo));
  return { mostradas: ordenadas.slice(0, 4), restantes: ordenadas.slice(4) };
}
