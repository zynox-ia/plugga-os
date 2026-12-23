/** A ordem importa: o Edge e o Opera também se dizem Chrome, e o Chrome também se diz Safari. */
const NAVEGADORES: [RegExp, string][] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bChrome\/|\bCriOS\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];
const SISTEMAS: [RegExp, string][] = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** "Chrome · Windows" a partir do user-agent; nulo quando não dá para dizer. */
export function descreverNavegador(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  const achar = (lista: [RegExp, string][]) => lista.find(([padrao]) => padrao.test(userAgent))?.[1];
  return [achar(NAVEGADORES), achar(SISTEMAS)].filter(Boolean).join(" · ") || null;
}
