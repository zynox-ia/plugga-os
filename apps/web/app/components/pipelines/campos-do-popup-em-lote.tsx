"use client";

import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import estilos from "./acoes-em-lote.module.css";

/** Plugga/Campo (46:309) com ícone à esquerda e lista suspensa dentro do <dialog> do pop-up. */
export function CampoSeletorDoPopup({
  rotulo,
  icone: Icone,
  valor,
  aoMudar,
  opcoes,
  placeholder,
  desabilitado = false,
}: {
  rotulo: string;
  icone: LucideIcon;
  valor: string;
  aoMudar: (valor: string) => void;
  opcoes: { id: string; nome: string }[];
  placeholder?: string;
  desabilitado?: boolean;
}) {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const id = useId();
  const escolhida = opcoes.find((opcao) => opcao.id === valor);
  return (
    <div className={estilos.campo} ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)}>
      <span className={estilos.rotulo} id={`${id}-rotulo`}>{rotulo}</span>
      <Select.Root value={valor} onValueChange={aoMudar} disabled={desabilitado}>
        <Select.Trigger className={estilos.caixa} aria-labelledby={`${id}-rotulo`}>
          <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <span><Select.Value placeholder={placeholder}>{escolhida?.nome}</Select.Value></span>
          <Select.Icon asChild><ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.Icon>
        </Select.Trigger>
        <Select.Portal container={dialogo ?? undefined}>
          <Select.Content className={estilos.popover} position="popper" align="start" sideOffset={6} collisionPadding={8}>
            <Select.Viewport className={estilos.opcoes}>
              {opcoes.map((opcao) => (
                <Select.Item key={opcao.id} value={opcao.id} className={estilos.opcao}>
                  <Select.ItemText>{opcao.nome}</Select.ItemText>
                  <Select.ItemIndicator className={estilos.marca}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

/** Plugga/Campo de texto com ícone à esquerda. */
export function CampoTextoDoPopup({ rotulo, icone: Icone, valor, aoMudar, limite, desabilitado = false }: {
  rotulo: string;
  icone: LucideIcon;
  valor: string;
  aoMudar: (valor: string) => void;
  limite?: number;
  desabilitado?: boolean;
}) {
  const id = useId();
  return (
    <div className={estilos.campo}>
      <label className={estilos.rotulo} htmlFor={id}>{rotulo}</label>
      <div className={`${estilos.caixa} ${estilos.caixaDeTexto}`}>
        <Icone size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <input id={id} className={estilos.entrada} value={valor} maxLength={limite} disabled={desabilitado} onChange={(evento) => aoMudar(evento.target.value)} />
      </div>
    </div>
  );
}

/** Lista cinza do pop-up (`Lista` do Figma): cada filha é uma `LinhaDoPopup`. */
export function ListaDoPopup({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return <div className={estilos.lista} role="list" aria-label={rotulo}>{children}</div>;
}

/** Linha da lista: título 14/600, apoio 12/400 e, opcionalmente, um selo fixo à direita. */
export function LinhaDoPopup({ titulo, apoio, selo }: { titulo: string; apoio: string; selo?: { rotulo: string; tom: "verde" | "neutro" } }) {
  return (
    <div className={estilos.linhaEtiqueta} role="listitem">
      <div className={estilos.textos}>
        <strong title={titulo}>{titulo}</strong>
        <span>{apoio}</span>
      </div>
      {selo ? <span className={estilos.seloFixo} data-tom={selo.tom}>{selo.rotulo}</span> : null}
    </div>
  );
}

/** Erro condicional do pop-up: só existe depois de uma tentativa recusada. */
export function ErroDoPopup({ mensagem }: { mensagem: string | null }) {
  return mensagem ? <p className={estilos.erro} role="alert">{mensagem}</p> : null;
}
