/**
 * Formatador único de moeda, número e datas (US12, T129).
 *
 * Só data (`formatarData`, `formatarDiaMes`) sai no dia da operação, Manaus: vencimento e contrato têm
 * o mesmo dia para todo mundo. Data com hora sai no relógio de quem está usando (`fuso.ts`). Nos dois
 * casos o fuso é explícito, então servidor e navegador sempre concordam.
 */
import { formatadorNoFuso, FUSO_DA_OPERACAO } from "./fuso.ts";

export const FUSO_HORARIO = FUSO_DA_OPERACAO;
const LOCALE = "pt-BR";
const VAZIO = "—";

type Entrada = string | number | Date | null | undefined;

function paraData(valor: Entrada): Date | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const data = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

const formatoDiaMes = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", timeZone: FUSO_HORARIO });
const formatoData = new Intl.DateTimeFormat(LOCALE, {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: FUSO_HORARIO,
});
const formatoDataHora = formatadorNoFuso(LOCALE, {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const formatoDataHoraCurta = formatadorNoFuso(LOCALE, {
  dateStyle: "short",
  timeStyle: "short",
  hourCycle: "h23",
});
const formatoBRL = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "BRL" });
const formatoNumero = new Intl.NumberFormat(LOCALE);

/** `10/03` */
export function formatarDiaMes(valor: Entrada): string {
  const data = paraData(valor);
  return data ? formatoDiaMes.format(data) : VAZIO;
}

/** `10/03/2026` */
export function formatarData(valor: Entrada): string {
  const data = paraData(valor);
  return data ? formatoData.format(data) : VAZIO;
}

/** `10/03/2026, 22:30:00` */
export function formatarDataHora(valor: Entrada): string {
  const data = paraData(valor);
  return data ? formatoDataHora.format(data) : VAZIO;
}

/** `10/03/2026, 22:30` */
export function formatarDataHoraCurta(valor: Entrada): string {
  const data = paraData(valor);
  return data ? formatoDataHoraCurta.format(data) : VAZIO;
}

/** `R$ 1.234,56`. Aceita o decimal em texto que a API devolve. */
export function formatarBRL(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return VAZIO;
  const numero = Number(valor);
  return Number.isFinite(numero) ? formatoBRL.format(numero) : VAZIO;
}

/** `1.234,5` */
export function formatarNumero(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return VAZIO;
  const numero = Number(valor);
  return Number.isFinite(numero) ? formatoNumero.format(numero) : VAZIO;
}
