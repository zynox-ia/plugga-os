/**
 * Fuso horário de quem está usando o sistema.
 *
 * Duas coisas diferentes, que não se misturam:
 * - `FUSO_DA_OPERACAO` (Manaus): o dia da empresa. Vencimento, contrato, lançamento e tudo o que
 *   é só DATA continuam nele, senão a mesma conta venceria em dias diferentes para cada pessoa.
 * - `fusoAtual()`: o relógio da pessoa. Vale para o que tem HORA (agenda, prazo com horário,
 *   histórico), tanto ao mostrar quanto ao digitar.
 *
 * O fuso anda num cookie porque a mesma tela é desenhada duas vezes, no servidor e no navegador, e
 * as duas precisam concordar. O middleware grava nele a escolha do perfil; sem escolha, vale o fuso
 * detectado pelo navegador (`use-session-user.tsx`).
 */

export const FUSO_DA_OPERACAO = "America/Manaus";
export const COOKIE_DO_FUSO = "plugga_fuso";
/** Um ano: é só preferência de exibição. */
export const VALIDADE_DO_COOKIE_DO_FUSO = 31_536_000;

export function fusoValido(fuso: string | null | undefined): fuso is string {
  if (!fuso || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(fuso)) return false;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
}

function doCookie(cookies: string): string | null {
  const bruto = new RegExp(`(?:^|;\\s*)${COOKIE_DO_FUSO}=([^;]*)`).exec(cookies)?.[1];
  if (!bruto) return null;
  try {
    const fuso = decodeURIComponent(bruto);
    return fusoValido(fuso) ? fuso : null;
  } catch {
    return null;
  }
}

type LojaDaRequisicao = { getStore: () => { cookies?: { get?: (nome: string) => { value: string } | undefined } } | undefined };

/**
 * No servidor o fuso sai da requisição que está sendo desenhada. Uma variável do módulo não serve:
 * o processo atende várias pessoas ao mesmo tempo. O Next só entrega cookies de forma síncrona por
 * este armazenamento (o mesmo que `useSearchParams` usa por dentro); se ele mudar numa atualização,
 * a leitura cai no fuso da operação e `test/fuso.test.ts` acusa.
 */
function daRequisicao(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external") as { workUnitAsyncStorage: LojaDaRequisicao };
    const fuso = workUnitAsyncStorage.getStore()?.cookies?.get?.(COOKIE_DO_FUSO)?.value;
    return fusoValido(fuso) ? fuso : null;
  } catch {
    return null;
  }
}

let doNavegador: string | null = null;

/** O fuso em que a pessoa lê e digita horários. */
export function fusoAtual(): string {
  if (typeof window === "undefined") return daRequisicao() ?? FUSO_DA_OPERACAO;
  doNavegador ??= doCookie(document.cookie) ?? FUSO_DA_OPERACAO;
  return doNavegador;
}

/** Passa a usar outro fuso neste navegador. Devolve se mudou. */
export function definirFuso(fuso: string): boolean {
  const mudou = fusoAtual() !== fuso;
  doNavegador = fuso;
  const seguro = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_DO_FUSO}=${encodeURIComponent(fuso)}; Path=/; Max-Age=${VALIDADE_DO_COOKIE_DO_FUSO}; SameSite=Lax${seguro}`;
  return mudou;
}

/** O fuso que o computador ou celular da pessoa informa. */
export function fusoDetectado(): string {
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return fusoValido(fuso) ? fuso : FUSO_DA_OPERACAO;
}

const formatadores = new Map<string, Intl.DateTimeFormat>();

/** `Intl.DateTimeFormat` no fuso da pessoa, para guardar em constante de módulo: o fuso é lido a cada uso. */
export function formatadorNoFuso(locale: string, opcoes: Omit<Intl.DateTimeFormatOptions, "timeZone">): Pick<Intl.DateTimeFormat, "format" | "formatToParts"> {
  const base = `${locale}|${JSON.stringify(opcoes)}`;
  const atual = () => {
    const timeZone = fusoAtual();
    const chave = `${timeZone}|${base}`;
    let formatador = formatadores.get(chave);
    if (!formatador) formatadores.set(chave, (formatador = new Intl.DateTimeFormat(locale, { ...opcoes, timeZone })));
    return formatador;
  };
  return { format: (data) => atual().format(data), formatToParts: (data) => atual().formatToParts(data) };
}

function partes(data: Date, timeZone: string): Record<string, string> {
  const formatador = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  return Object.fromEntries(formatador.formatToParts(data).map((parte) => [parte.type, parte.value]));
}

/** Minutos que o fuso está adiante de UTC naquele instante (Manaus: -240). */
export function deslocamentoEmMinutos(fuso: string, data: Date = new Date()): number {
  const p = partes(data, fuso);
  const comoUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return Math.round((comoUtc - Math.floor(data.getTime() / 1000) * 1000) / 60_000);
}

/** O instante de um horário de relógio (`AAAA-MM-DDTHH:mm`) no fuso. Recalcula uma vez por causa da virada do horário de verão. */
export function instanteNoFuso(relogio: string, fuso: string = fusoAtual()): Date {
  const comoUtc = Date.parse(`${relogio}:00Z`);
  const primeiro = comoUtc - deslocamentoEmMinutos(fuso, new Date(comoUtc)) * 60_000;
  return new Date(comoUtc - deslocamentoEmMinutos(fuso, new Date(primeiro)) * 60_000);
}

/** O horário de relógio (`AAAA-MM-DDTHH:mm`) de um instante no fuso. */
export function relogioNoFuso(data: Date, fuso: string = fusoAtual()): string {
  const p = partes(data, fuso);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** `14:05`, no relógio da pessoa. */
export const horaDaPessoa = (iso: string): string => relogioNoFuso(new Date(iso)).slice(11);

/** O dia (`AAAA-MM-DD`) de um instante no relógio da pessoa: use junto de `horaDaPessoa`, para dia e hora serem do mesmo fuso. */
export const diaDaPessoa = (iso: string): string => relogioNoFuso(new Date(iso)).slice(0, 10);

type DiaEHorario = { data: string; horario: string };
const trocarDeFuso = <T extends DiaEHorario>(a: T, de: string, para: string): T => {
  if (!a.data || !a.horario) return a;
  const [data, horario] = relogioNoFuso(instanteNoFuso(`${a.data}T${a.horario}`, de), para).split("T") as [string, string];
  return { ...a, data, horario };
};
/** Dia e horário digitados no relógio da pessoa, no fuso que a API espera (Manaus, onde o campo trabalha). */
export const paraOFusoDaOperacao = <T extends DiaEHorario>(a: T): T => trocarDeFuso(a, fusoAtual(), FUSO_DA_OPERACAO);
/** O caminho de volta: dia e horário da operação no relógio da pessoa. */
export const paraOFusoDaPessoa = <T extends DiaEHorario>(a: T): T => trocarDeFuso(a, FUSO_DA_OPERACAO, fusoAtual());

const NOMES: Record<string, string> = {
  "America/Noronha": "Fernando de Noronha",
  "America/Sao_Paulo": "Brasília",
  "America/Manaus": "Manaus",
  "America/Rio_Branco": "Acre",
  // O navegador informa a cidade mais próxima: as que seguem o horário de Brasília aparecem como Brasília.
  "America/Araguaina": "Brasília",
  "America/Bahia": "Brasília",
  "America/Belem": "Brasília",
  "America/Fortaleza": "Brasília",
  "America/Maceio": "Brasília",
  "America/Recife": "Brasília",
  "America/Santarem": "Brasília",
  "America/Boa_Vista": "Boa Vista",
  "America/Campo_Grande": "Campo Grande",
  "America/Cuiaba": "Cuiabá",
  "America/Porto_Velho": "Porto Velho",
  "America/Eirunepe": "Acre",
};

/** `(GMT-03:00) Brasília` */
export function rotuloDoFuso(fuso: string, data: Date = new Date()): string {
  const minutos = deslocamentoEmMinutos(fuso, data);
  const absoluto = Math.abs(minutos);
  const hora = `${String(Math.floor(absoluto / 60)).padStart(2, "0")}:${String(absoluto % 60).padStart(2, "0")}`;
  return `(GMT${minutos < 0 ? "-" : "+"}${hora}) ${NOMES[fuso] ?? fuso.split("/").pop()!.replace(/_/g, " ")}`;
}
