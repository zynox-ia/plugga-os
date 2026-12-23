"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { DayPicker } from "react-day-picker";
import { ptBR } from "react-day-picker/locale";

import { FUSO_DA_OPERACAO, relogioNoFuso } from "../../lib/fuso";
import { dateInputError, dateValue, displayDate, maskDateInput, parseDate, parseDateInput, valorDigitado } from "./date-value";
import estilos from "./campo-de-data.module.css";

const LETRAS_DA_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const maiuscula = (texto: string) => texto.charAt(0).toLocaleUpperCase("pt-BR") + texto.slice(1);

/** O dia de hoje em Manaus, em aaaa-mm-dd. */
export const hojeEmManaus = () => relogioNoFuso(new Date(), FUSO_DA_OPERACAO).slice(0, 10);

/** Calendário da Plugga (Figma 275:399854). Valor em aaaa-mm-dd; dias fora de `min`/`max` não abrem. */
export function CalendarioPlugga({ valor, aoEscolher, min, max, comFoco = true }: { valor?: string; aoEscolher: (valor: string) => void; min?: string; max?: string; comFoco?: boolean }) {
  const hoje = hojeEmManaus();
  const escolhida = parseDate(valor ?? "");
  const minimo = parseDate(min ?? "");
  const maximo = parseDate(max ?? "");
  const [mes, setMes] = useState(() => escolhida ?? (max && max < hoje ? maximo : min && min > hoje ? minimo : undefined) ?? parseDate(hoje));
  return (
    <DayPicker mode="single" required selected={escolhida} onSelect={(data) => { if (data) aoEscolher(dateValue(data)); }}
      month={mes} onMonthChange={setMes} startMonth={minimo} endMonth={maximo}
      disabled={[...(minimo ? [{ before: minimo }] : []), ...(maximo ? [{ after: maximo }] : [])]}
      today={parseDate(hoje)} locale={ptBR} showOutsideDays={false} autoFocus={comFoco}
      classNames={{
        root: estilos.calendarioRaiz, months: estilos.calendarioMeses, month: estilos.calendarioMes, month_caption: estilos.calendarioTopo,
        caption_label: estilos.calendarioRotulo, nav: estilos.calendarioNavegacao, button_previous: estilos.calendarioSeta, button_next: estilos.calendarioSeta,
        month_grid: estilos.calendarioGrade, weekdays: estilos.calendarioSemana, weekday: estilos.calendarioDiaDaSemana, weeks: estilos.calendarioSemanas,
        week: estilos.calendarioLinha, day: estilos.calendarioDia, day_button: estilos.calendarioBotao, selected: estilos.calendarioEscolhido,
        today: estilos.calendarioHoje, outside: estilos.calendarioFora, hidden: estilos.calendarioFora,
      }}
      formatters={{ formatCaption: (data) => maiuscula(data.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })), formatWeekdayName: (data) => LETRAS_DA_SEMANA[data.getDay()]! }}
      labels={{ labelPrevious: () => "Mês anterior", labelNext: () => "Próximo mês",
        labelDayButton: (data) => data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }) }}
      components={{ Chevron: ({ orientation }) => orientation === "left" ? <ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> }} />
  );
}

/** Painel branco que abre sob o campo. Dentro de um modal, passe o `<dialog>` em `recipiente`. */
export function PainelDoCalendario({ rotulo, recipiente, children, ...props }: { rotulo: string; recipiente: HTMLElement | null; children: ReactNode } & Omit<PopoverPrimitive.PopoverContentProps, "className" | "children">) {
  return (
    <PopoverPrimitive.Portal container={recipiente}>
      <PopoverPrimitive.Content align="start" sideOffset={8} collisionPadding={8} aria-label={rotulo} {...props} className={estilos.painel}>{children}</PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

/** Atalhos no pé do calendário ("Hoje", "Amanhã"…). `valor` vazio limpa o campo. */
export function AtalhosDoCalendario({ atalhos, aoEscolher }: { atalhos: readonly { rotulo: string; valor: string }[]; aoEscolher: (valor: string) => void }) {
  return (
    <div className={estilos.atalhos}>
      {atalhos.map((atalho) => <button key={atalho.rotulo} type="button" className={estilos.atalho} onClick={() => aoEscolher(atalho.valor)}>{atalho.rotulo}</button>)}
    </div>
  );
}

/**
 * Campo de data da Plugga: digitada (dd/mm/aaaa) ou escolhida no calendário do Figma.
 * O valor é aaaa-mm-dd. Texto incompleto ou fora de `min`/`max` chega como "" e `valido` falso.
 * Não use `<input type="date">`: ele abre o calendário do navegador.
 */
export function CampoDeData({ id, rotulo, valor, aoMudar, min, max, desabilitado = false, invalido = false, mostrarErro = true, atalhos, alinhamento = "start", rotuloDoBotao, rotuloDoPainel, semCaixa = false, classeDaEntrada, entregaForaDoLimite = false }: {
  id?: string;
  /** Nome do campo, para o botão e o painel do calendário. O `<label>` é de quem usa, apontando para `id`. */
  rotulo: string;
  valor: string;
  aoMudar: (valor: string, valido: boolean) => void;
  min?: string;
  max?: string;
  desabilitado?: boolean;
  invalido?: boolean;
  /** Falso quando quem usa mostra o próprio erro. */
  mostrarErro?: boolean;
  atalhos?: readonly { rotulo: string; valor: string }[];
  alinhamento?: "start" | "end";
  rotuloDoBotao?: string;
  rotuloDoPainel?: string;
  /** Só a entrada, para dentro de uma caixa que já existe. */
  semCaixa?: boolean;
  classeDaEntrada?: string;
  /** A data fora de `min`/`max` chega mesmo assim; só para quem confere o limite e diz o motivo. */
  entregaForaDoLimite?: boolean;
}) {
  const idProprio = useId();
  const idDoErro = `${idProprio}-erro`;
  const [texto, setTexto] = useState(() => displayDate(valor));
  const [recebido, setRecebido] = useState(valor);
  const [tocado, setTocado] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const ancora = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  /** Aberto pelo botão ou pela seta: o foco vai para o dia. Pelo clique na entrada, fica nela para digitar. */
  const [focarCalendario, setFocarCalendario] = useState(false);
  // Mudou por fora (limpar filtros, outro negócio): o texto acompanha.
  if (valor !== recebido) { setRecebido(valor); setTexto(displayDate(valor)); setTocado(false); }

  const problema = dateInputError(texto, { min, max });
  const mensagem = mostrarErro && tocado ? problema : undefined;
  const comErro = invalido || !!mensagem;

  function emitir(proximo: string) {
    const lido = valorDigitado(proximo, { min, max, entregaForaDoLimite });
    setTexto(proximo); setTocado(false); setRecebido(lido.valor);
    aoMudar(lido.valor, lido.valido);
  }
  function escolher(iso: string) { emitir(displayDate(iso)); setAberto(false); entrada.current?.focus(); }
  function abrir(comFoco: boolean) {
    if (desabilitado || aberto) return;
    setRecipiente(ancora.current?.closest("dialog") ?? null);
    setFocarCalendario(comFoco);
    setAberto(true);
  }

  const campo = (
    <input ref={entrada} id={id} className={classeDaEntrada ?? estilos.entrada} type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" maxLength={10}
      value={texto} disabled={desabilitado} aria-invalid={comErro ? true : undefined} aria-describedby={mensagem ? idDoErro : undefined}
      onChange={(evento) => emitir(maskDateInput(evento.target.value))} onBlur={() => setTocado(true)} onClick={() => abrir(false)}
      onKeyDown={(evento) => { if (evento.key === "ArrowDown") { evento.preventDefault(); abrir(true); } }} />
  );
  return (
    <PopoverPrimitive.Root open={aberto && !desabilitado} onOpenChange={setAberto}>
      <div className={semCaixa ? estilos.solto : estilos.envoltorio}>
        <PopoverPrimitive.Anchor asChild>
          {semCaixa ? <div ref={ancora}>{campo}</div> : (
            <div ref={ancora} className={estilos.caixa} data-invalido={comErro ? "true" : undefined} data-desabilitado={desabilitado ? "true" : undefined}>
              <button type="button" className={estilos.icone} disabled={desabilitado} aria-label={rotuloDoBotao ?? `Abrir calendário de ${rotulo}`} aria-expanded={aberto}
                onClick={() => (aberto ? setAberto(false) : abrir(true))}><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
              {campo}
            </div>
          )}
        </PopoverPrimitive.Anchor>
        {mensagem ? <p id={idDoErro} className={estilos.erro} role="alert">{mensagem}</p> : null}
      </div>
      <PainelDoCalendario rotulo={rotuloDoPainel ?? `Calendário de ${rotulo}`} recipiente={recipiente} align={alinhamento}
        onOpenAutoFocus={(evento) => { if (!focarCalendario) evento.preventDefault(); }}
        onInteractOutside={(evento) => { if (ancora.current?.contains(evento.target as Node)) evento.preventDefault(); }}>
        <CalendarioPlugga valor={problema ? undefined : dateValueDe(texto)} aoEscolher={escolher} min={min} max={max} comFoco={focarCalendario} />
        <AtalhosDoCalendario atalhos={atalhos ?? atalhosPadrao(min, max)} aoEscolher={escolher} />
      </PainelDoCalendario>
    </PopoverPrimitive.Root>
  );
}

function dateValueDe(texto: string): string | undefined {
  const data = parseDateInput(texto);
  return data ? dateValue(data) : undefined;
}

/** "Hoje" só quando cabe nos limites do campo; "Limpar" sempre. */
function atalhosPadrao(min?: string, max?: string) {
  const hoje = hojeEmManaus();
  const cabe = (!min || hoje >= min) && (!max || hoje <= max);
  return [...(cabe ? [{ rotulo: "Hoje", valor: hoje }] : []), { rotulo: "Limpar", valor: "" }];
}
