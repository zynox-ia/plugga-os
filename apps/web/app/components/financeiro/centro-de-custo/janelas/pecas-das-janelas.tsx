"use client";

import { Banknote, type LucideIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { numeroEmDigitacao } from "../../../../lib/centro-de-custo-janelas";
import { estilosDoModal as m } from "../../../clientes/base/modal-padrao";
import { maskCurrencyTyping } from "../../../ui/currency-value";
import estilos from "./janelas.module.css";

/**
 * O resumo claro do topo das janelas de formulário (Figma "Resumo" 560×69): duas linhas de texto à esquerda ("4ª parcela do contrato" e
 * "Vence em 30/12/2026") e o número em destaque à direita, em Zalando. No celular o número vai para baixo do texto.
 */
export function ResumoDaJanela({ titulo, apoio, valor, rotuloDoValor }: { titulo: string; apoio: string; valor: string; rotuloDoValor: string }) {
  return <div className={estilos.resumo}>
    <div className={estilos.resumoTexto}><strong>{titulo}</strong><span>{apoio}</span></div>
    <p className={estilos.resumoValor}><span className="sr-only">{rotuloDoValor}: </span>{valor}</p>
  </div>;
}

/** O campo de valor em reais com o ícone que o Figma desenha em cada caso (cédula no valor, caixa no frete): "R$ 2.180,00" e a máscara de app de banco. */
export function CampoDeDinheiro({ id, rotulo, icone: Icone = Banknote, valor, aoMudar, erro, desabilitado = false }: {
  id: string;
  rotulo: string;
  icone?: LucideIcon;
  /** Como a pessoa vê, sem o "R$": "2.180,00". */
  valor: string;
  aoMudar: (valor: string) => void;
  erro?: string | null | undefined;
  desabilitado?: boolean;
}) {
  return <div className={m.campo}>
    <label htmlFor={id}>{rotulo}</label>
    <div className={m.caixa} data-erro={erro ? "true" : undefined}>
      <span className={m.caixaIcone} aria-hidden="true"><Icone size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <input id={id} className={m.entrada} type="text" inputMode="numeric" autoComplete="off" placeholder="R$ 0,00" disabled={desabilitado}
        value={valor ? `R$ ${valor}` : ""} aria-invalid={erro ? true : undefined}
        onChange={(e) => aoMudar(maskCurrencyTyping(e.target.value, valor, false, 14).text)} />
    </div>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/**
 * Um número com a unidade ao lado, como o Figma mostra ("50 m", "30 un", "5 dias úteis"): a pessoa digita só o número e a unidade aparece em seguida,
 * dentro da mesma caixa. Vazio, mostra o texto de ajuda. `decimal` aceita vírgula (quantidades); sem ele, só algarismos (dias).
 */
export function CampoComUnidade({ id, rotulo, icone: Icone, valor, aoMudar, unidade, placeholder, decimal = false, erro, desabilitado = false }: {
  id: string;
  rotulo: string;
  icone: LucideIcon;
  valor: string;
  aoMudar: (valor: string) => void;
  /** O que vem depois do número ("m", "un", "dias úteis"). */
  unidade: ReactNode;
  placeholder: string;
  decimal?: boolean;
  erro?: string | null | undefined;
  desabilitado?: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const preenchido = valor !== "";
  return <div className={m.campo}>
    <label htmlFor={id}>{rotulo}</label>
    {/* Clicar em qualquer ponto da caixa (inclusive na unidade) leva o cursor ao número. */}
    <div className={m.caixa} data-erro={erro ? "true" : undefined} onMouseDown={(e) => { if (e.target !== entrada.current && !desabilitado) { e.preventDefault(); entrada.current?.focus(); } }}>
      <span className={m.caixaIcone} aria-hidden="true"><Icone size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <input ref={entrada} id={id} className={`${m.entrada} ${preenchido ? estilos.numero : estilos.numeroVazio}`} style={preenchido ? { width: `${valor.length + 0.2}ch` } : undefined}
        type="text" inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" placeholder={placeholder} disabled={desabilitado} value={valor} aria-invalid={erro ? true : undefined}
        onChange={(e) => aoMudar(numeroEmDigitacao(e.target.value, decimal))} />
      {preenchido ? <span className={estilos.unidade} aria-hidden="true">{unidade}</span> : null}
    </div>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
