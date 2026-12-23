"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Briefcase, Check, ChevronDown, IdCard } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { CampoPadrao, estilosDoModal as m } from "../../clientes/base/modal-padrao";
import estilos from "./campo-de-contraparte.module.css";

export type OpcaoDeContraparte = { id: string; nome: string; detalhe?: string | undefined };

/**
 * O cliente (nota emitida) ou o fornecedor (nota recebida) da nota: um campo em que se digita. O cadastro de clientes é grande demais
 * para um menu inteiro, então a busca é no servidor (quem usa recebe o texto em `aoBuscar` e devolve `opcoes`); o escolhido fica com o
 * nome no campo e digitar de novo troca. Visual do Figma 05D: caixa com ícone, valor e seta, como os outros campos de escolha.
 */
export function CampoDeContraparte({ id, papel, valor, nomeDoValor, opcoes, buscando, minimoDaBusca, erro, desabilitado = false, aoBuscar, aoEscolher }: {
  id: string;
  papel: "cliente" | "fornecedor";
  /** O id escolhido ("" se nenhum) e o nome dele (já conhecido de uma busca anterior). */
  valor: string;
  nomeDoValor: string;
  opcoes: readonly OpcaoDeContraparte[];
  /** A busca no servidor ainda não respondeu: a lista não vale para escolher. */
  buscando: boolean;
  /** Quantas letras a busca pede antes de ir ao servidor (cliente: 2; fornecedor: a lista vem inteira). */
  minimoDaBusca: number;
  erro?: string | undefined;
  desabilitado?: boolean;
  aoBuscar: (texto: string) => void;
  aoEscolher: (id: string) => void;
}) {
  const listaId = useId();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [destaque, setDestaque] = useState(0);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const Icone = papel === "cliente" ? IdCard : Briefcase;
  const rotulo = papel === "cliente" ? "Cliente" : "Fornecedor";
  const curto = texto.trim().length < minimoDaBusca;
  const vazio = !buscando && opcoes.length === 0;

  const abrir = () => { setAberto(true); setTexto(""); setDestaque(0); aoBuscar(""); };
  const escolher = (opcao: OpcaoDeContraparte) => { aoEscolher(opcao.id); setAberto(false); setTexto(""); };

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setAberto(true);
      setDestaque((d) => (opcoes.length === 0 ? 0 : (d + (evento.key === "ArrowDown" ? 1 : opcoes.length - 1)) % opcoes.length));
    } else if (evento.key === "Enter") {
      evento.preventDefault();
      const opcao = opcoes[Math.min(destaque, opcoes.length - 1)];
      if (aberto && opcao && !buscando) escolher(opcao);
    } else if (evento.key === "Escape" && aberto) {
      evento.stopPropagation();
      setAberto(false);
      setTexto("");
    }
  }

  const aviso = buscando ? "Buscando…"
    : curto && minimoDaBusca > 0 ? `Digite ao menos ${minimoDaBusca} letras do nome ${papel === "cliente" ? "do cliente" : "do fornecedor"}.`
      : vazio ? `Nenhum ${papel} com esse nome.` : null;

  return <div ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)} className={estilos.campo}>
    <PopoverPrimitive.Root open={aberto && !desabilitado} onOpenChange={(o) => { setAberto(o); if (!o) setTexto(""); }}>
      <PopoverPrimitive.Anchor asChild>
        <div>
          <CampoPadrao id={id} rotulo={rotulo} icone={Icone} erro={erro}>
            <input id={id} className={m.entrada} role="combobox" aria-expanded={aberto} aria-controls={listaId} aria-autocomplete="list" autoComplete="off"
              aria-activedescendant={aberto && !buscando && opcoes.length ? `${listaId}-${Math.min(destaque, opcoes.length - 1)}` : undefined} maxLength={100}
              disabled={desabilitado} placeholder={papel === "cliente" ? "Buscar cliente" : "Buscar fornecedor"} value={aberto ? texto : nomeDoValor}
              onClick={() => { if (!aberto) abrir(); }}
              onChange={(e) => { setTexto(e.target.value); setAberto(true); setDestaque(0); aoBuscar(e.target.value); }}
              onKeyDown={teclado} />
            <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={estilos.seta} aria-hidden="true" />
          </CampoPadrao>
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={estilos.lista} align="start" sideOffset={6} collisionPadding={12} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.id === id) e.preventDefault(); }}>
          {aviso ? <p className={estilos.vazio} role="status">{aviso}</p> : null}
          <ul id={listaId} role="listbox" aria-label={`${rotulo}s`} hidden={buscando || opcoes.length === 0}>
            {opcoes.map((o, i) => <li key={o.id} id={`${listaId}-${i}`} role="option" aria-selected={o.id === valor} data-destaque={i === destaque ? "true" : undefined}
              onMouseEnter={() => setDestaque(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(o)}>
              <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span><strong>{o.nome}</strong>{o.detalhe ? <small>{o.detalhe}</small> : null}</span>
              {o.id === valor ? <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
            </li>)}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  </div>;
}
