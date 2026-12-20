"use client";

import type { PipelinePerson } from "@plugga/shared";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, User, type LucideIcon } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { DayPicker } from "react-day-picker";
import { ptBR } from "react-day-picker/locale";
import { horarioDeManaus } from "../../lib/agendamento-atividade";
import { dateInputError, dateValue, displayDate, maskDateInput, parseDate, parseDateInput } from "../ui/date-value";
import { IconeDoCampo } from "./campos-da-ficha";
import { atalhosDoPrazo, horarioValido, mascaraDoHorario } from "./tarefas-formato";
import estilos from "./atividades-do-negocio.module.css";

/** `desabilitada`: aparece como no Figma, mas não pode ser escolhida (sem suporte na API). */
export type OpcaoDaTarefa = { valor: string; rotulo: string; icone: LucideIcon; desabilitada?: boolean };

/** Lista que abre sob o campo (Figma 321:297746): ícone, nome e marca na opção escolhida. Dentro do `<dialog>`. */
export function SeletorDaTarefa({ id, valor, aoMudar, icone, opcoes, desabilitado, invalido }: {
  id: string; valor: string; aoMudar: (valor: string) => void; icone: LucideIcon; opcoes: OpcaoDaTarefa[]; desabilitado?: boolean; invalido?: boolean;
}) {
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const atual = opcoes.find((opcao) => opcao.valor === valor);
  return <SelectPrimitive.Root value={valor} onValueChange={aoMudar} disabled={desabilitado}
    onOpenChange={(aberto) => { if (aberto) setRecipiente(document.getElementById(id)?.closest("dialog") ?? null); }}>
    <SelectPrimitive.Trigger id={id} aria-labelledby={`${id}-rotulo`} aria-invalid={invalido ? true : undefined} className={estilos.gatilho}>
      <span className={estilos.iconeDoCampo}><IconeDoCampo icone={atual?.icone ?? icone} /></span>
      <span className={estilos.valor}>{atual?.rotulo ?? ""}</span>
      <span className={estilos.seta}><IconeDoCampo icone={ChevronDown} /></span>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal container={recipiente}>
      <SelectPrimitive.Content className={estilos.lista} position="popper" align="start" sideOffset={8} collisionPadding={12}>
        <SelectPrimitive.Viewport className={estilos.listaItens}>
          {opcoes.map((opcao) => <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} textValue={opcao.rotulo} disabled={opcao.desabilitada} className={estilos.opcao}>
            <span className={estilos.opcaoIcone}><IconeDoCampo icone={opcao.icone} tamanho={16} /></span>
            <SelectPrimitive.ItemText>{opcao.rotulo}</SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator className={estilos.opcaoMarca}><IconeDoCampo icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
          </SelectPrimitive.Item>)}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>;
}

function PessoaDoSeletor({ pessoa }: { pessoa: PipelinePerson }) {
  return <span className={estilos.pessoa}>
    <span className={estilos.avatarDaCaixa}><IconeDoCampo icone={User} tamanho={18} /></span>
    <span className={estilos.pessoaTexto}>
      <span className={estilos.pessoaNome}>{pessoa.name}</span>
      {pessoa.email ? <span className={estilos.pessoaEmail}>{pessoa.email}</span> : null}
    </span>
  </span>;
}

/** Responsável da equipe (Figma 209:55165): avatar, nome e e-mail. */
export function SeletorDePessoa({ id, valor, aoMudar, pessoas, desabilitado, invalido }: {
  id: string; valor: string; aoMudar: (valor: string) => void; pessoas: PipelinePerson[]; desabilitado?: boolean; invalido?: boolean;
}) {
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const atual = pessoas.find((pessoa) => pessoa.id === valor);
  return <SelectPrimitive.Root value={valor || undefined} onValueChange={aoMudar} disabled={desabilitado}
    onOpenChange={(aberto) => { if (aberto) setRecipiente(document.getElementById(id)?.closest("dialog") ?? null); }}>
    <SelectPrimitive.Trigger id={id} aria-labelledby={`${id}-rotulo`} aria-invalid={invalido ? true : undefined} className={`${estilos.gatilho} ${estilos.gatilhoPessoa}`}>
      {atual ? <PessoaDoSeletor pessoa={atual} /> : <span className={estilos.vazio}>Selecione um responsável</span>}
      <span className={estilos.seta}><IconeDoCampo icone={ChevronDown} /></span>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal container={recipiente}>
      <SelectPrimitive.Content className={`${estilos.lista} ${estilos.listaPessoas}`} position="popper" align="start" sideOffset={8} collisionPadding={12}>
        <SelectPrimitive.Viewport className={estilos.listaItens}>
          {pessoas.length === 0 ? <p className={estilos.listaVazia}>Nenhuma pessoa ativa com acesso ao CRM</p> : pessoas.map((pessoa) => <SelectPrimitive.Item
            key={pessoa.id} value={pessoa.id} textValue={pessoa.name} className={`${estilos.opcao} ${estilos.opcaoPessoa}`}>
            <SelectPrimitive.ItemText><PessoaDoSeletor pessoa={pessoa} /></SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator className={estilos.opcaoMarca}><IconeDoCampo icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
          </SelectPrimitive.Item>)}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>;
}

const LETRAS_DA_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const maiuscula = (texto: string) => texto.charAt(0).toLocaleUpperCase("pt-BR") + texto.slice(1);

/**
 * Prazo (Figma 213:62911 e painel 275:399854): data com calendário e, discreto na mesma caixa,
 * o horário. O valor é `aaaa-mm-ddThh:mm` (hora de Manaus) ou "" enquanto data ou horário não valem.
 */
export function PrazoDaTarefa({ id, valor, aoMudar, desabilitado, invalido }: {
  id: string; valor: string; aoMudar: (valor: string) => void; desabilitado?: boolean; invalido?: boolean;
}) {
  const [dia, setDia] = useState(() => displayDate(valor.slice(0, 10)));
  const [hora, setHora] = useState(() => valor.slice(11, 16));
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState<Date>();
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const entradaDia = useRef<HTMLInputElement>(null);
  const focarCalendario = useRef(false);
  const hoje = horarioDeManaus(new Date().toISOString()).slice(0, 10);
  const escolhida = parseDateInput(dia);
  const diaValido = !!escolhida && !dateInputError(dia, {});

  function emitir(novoDia: string, novaHora: string) {
    const data = parseDateInput(novoDia);
    aoMudar(data && !dateInputError(novoDia, {}) && horarioValido(novaHora) ? `${dateValue(data)}T${novaHora}` : "");
  }
  function mudarDia(texto: string) { setDia(texto); emitir(texto, hora); }
  function mudarHora(texto: string) { setHora(texto); emitir(dia, texto); }
  function escolher(iso: string) {
    const texto = displayDate(iso);
    setDia(texto); emitir(texto, hora); setAberto(false);
    entradaDia.current?.focus();
  }
  function abrir(comFoco: boolean) {
    if (desabilitado) return;
    if (!aberto) {
      setMes(escolhida ?? parseDate(hoje));
      setRecipiente(caixa.current?.closest("dialog") ?? null);
      focarCalendario.current = comFoco;
    }
    setAberto(true);
  }
  function aoTeclarNoDia(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "ArrowDown") { evento.preventDefault(); abrir(true); }
  }

  return <PopoverPrimitive.Root open={aberto && !desabilitado} onOpenChange={setAberto}>
    <PopoverPrimitive.Anchor asChild>
      <div ref={caixa} className={estilos.caixaPrazo} data-invalido={invalido ? "true" : undefined} data-desabilitado={desabilitado ? "true" : undefined}>
        <button type="button" className={estilos.iconeDoPrazo} disabled={desabilitado} aria-label="Abrir calendário do prazo" aria-expanded={aberto}
          onClick={() => (aberto ? setAberto(false) : abrir(true))}><IconeDoCampo icone={Calendar} /></button>
        <input ref={entradaDia} id={id} className={estilos.entradaDoDia} type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" maxLength={10}
          value={dia} disabled={desabilitado} aria-invalid={invalido ? true : undefined} onChange={(evento) => mudarDia(maskDateInput(evento.target.value))}
          onClick={() => abrir(false)} onKeyDown={aoTeclarNoDia} />
        <span className={estilos.divisorDoPrazo} aria-hidden="true" />
        <input className={estilos.entradaDaHora} type="text" inputMode="numeric" autoComplete="off" placeholder="hh:mm" maxLength={5} aria-label="Horário do prazo"
          value={hora} disabled={desabilitado} aria-invalid={invalido ? true : undefined} onChange={(evento) => mudarHora(mascaraDoHorario(evento.target.value))} />
      </div>
    </PopoverPrimitive.Anchor>
    <PopoverPrimitive.Portal container={recipiente}>
    <PopoverPrimitive.Content align="end" sideOffset={8} collisionPadding={8} aria-label="Calendário do prazo" className={estilos.painelDoPrazo}
      onOpenAutoFocus={(evento) => { if (!focarCalendario.current) evento.preventDefault(); }}
      onInteractOutside={(evento) => { if (caixa.current?.contains(evento.target as Node)) evento.preventDefault(); }}>
      <DayPicker mode="single" required selected={diaValido ? escolhida : undefined} onSelect={(data) => { if (data) escolher(dateValue(data)); }}
        month={mes} onMonthChange={setMes} today={parseDate(hoje)} locale={ptBR} showOutsideDays={false} autoFocus
        className={estilos.calendario}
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
      <div className={estilos.atalhosDoPrazo}>
        {atalhosDoPrazo(hoje).map((atalho) => <button key={atalho.rotulo} type="button" className={estilos.atalho} onClick={() => escolher(atalho.valor)}>{atalho.rotulo}</button>)}
      </div>
    </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  </PopoverPrimitive.Root>;
}
