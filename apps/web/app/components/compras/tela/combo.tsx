"use client";

import { type LucideIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { ICONE } from "./pecas";
import estilos from "./janelas.module.css";

export type OpcaoDoCombo = { valor: string; rotulo: string; detalhe?: ReactNode };

/**
 * Campo de texto com sugestões (projeto, cliente e item do estoque): digita-se para filtrar,
 * setas e Enter escolhem, Esc fecha só a lista (a janela fica).
 */
export function Combo({ id, rotulo, texto, aoDigitar, aoEscolher, opcoes, icone: Icone, placeholder, vazio, erro, desabilitado, semCaixa = false, classeDaEntrada, maximo = 300 }: {
  id?: string;
  /** Nome acessível quando quem usa não tem `<label>` para o campo. */
  rotulo: string;
  texto: string;
  aoDigitar: (texto: string) => void;
  aoEscolher: (opcao: OpcaoDoCombo) => void;
  opcoes: OpcaoDoCombo[];
  icone?: LucideIcon;
  placeholder?: string;
  /** Dito quando a busca não acha nada; sem ele, a lista some. */
  vazio?: string;
  erro?: boolean;
  desabilitado?: boolean;
  semCaixa?: boolean;
  classeDaEntrada?: string;
  maximo?: number;
}) {
  const lista = useId();
  const [aberta, setAberta] = useState(false);
  const [ativa, setAtiva] = useState(-1);
  const mostrar = aberta && !desabilitado && (opcoes.length > 0 || Boolean(vazio));
  const escolher = (o: OpcaoDoCombo) => { aoEscolher(o); setAberta(false); setAtiva(-1); };
  function teclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!aberta) { setAberta(true); return; }
      setAtiva((i) => (opcoes.length ? (i + (e.key === "ArrowDown" ? 1 : opcoes.length - 1) + opcoes.length) % opcoes.length : -1));
    } else if (e.key === "Enter" && mostrar && opcoes[ativa]) {
      e.preventDefault(); escolher(opcoes[ativa]!);
    } else if (e.key === "Escape" && mostrar) {
      // O Esc fecha a lista; só o seguinte chega à janela.
      e.preventDefault(); e.stopPropagation(); setAberta(false);
    }
  }
  const entrada = <input id={id} className={classeDaEntrada ?? m.entrada} role="combobox" aria-label={id ? undefined : rotulo} aria-expanded={mostrar} aria-controls={lista}
    aria-autocomplete="list" aria-activedescendant={mostrar && ativa >= 0 ? `${lista}-${ativa}` : undefined} aria-invalid={erro ? true : undefined}
    autoComplete="off" maxLength={maximo} placeholder={placeholder} value={texto} disabled={desabilitado}
    onChange={(e) => { aoDigitar(e.target.value); setAberta(true); setAtiva(-1); }} onFocus={() => setAberta(true)} onClick={() => setAberta(true)}
    onBlur={() => setAberta(false)} onKeyDown={teclar} />;
  return <div className={estilos.combo}>
    {semCaixa ? entrada : <div className={m.caixa} data-erro={erro ? "true" : undefined}>
      {Icone ? <span className={m.caixaIcone} aria-hidden="true"><Icone size={20} {...ICONE} /></span> : null}
      {entrada}
    </div>}
    <ul id={lista} role="listbox" aria-label={`Sugestões para ${rotulo}`} className={estilos.sugestoes} hidden={!mostrar}>
      {opcoes.map((o, i) => <li key={o.valor} id={`${lista}-${i}`} role="option" aria-selected={i === ativa}
        onMouseDown={(e) => { e.preventDefault(); escolher(o); }} onMouseEnter={() => setAtiva(i)}>
        <span>{o.rotulo}</span>{o.detalhe ? <small>{o.detalhe}</small> : null}
      </li>)}
      {opcoes.length === 0 && vazio ? <li role="presentation" className={estilos.semSugestoes}>{vazio}</li> : null}
    </ul>
  </div>;
}
