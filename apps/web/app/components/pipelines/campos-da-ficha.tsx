"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import estilos from "./campos-da-ficha.module.css";

/** Ícone do Figma: traço 1.3 de largura fixa. */
export function IconeDoCampo({ icone: Glifo, tamanho = 20 }: { icone: LucideIcon; tamanho?: number }) {
  return <Glifo size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;
}

/** Rótulo + caixa + erro (Plugga/Campo). `id` liga o rótulo ao controle. */
export function CampoDaFicha({ id, rotulo, obrigatorio = false, erro, children, className = "" }: {
  id: string; rotulo: string; obrigatorio?: boolean; erro?: string; children: ReactNode; className?: string;
}) {
  return <div className={`${estilos.campo} ${className}`}>
    <label id={`${id}-rotulo`} htmlFor={id} className={estilos.rotulo}>{rotulo}{obrigatorio ? <> <span aria-hidden="true">*</span><span className={estilos.somenteLeitor}> (obrigatório)</span></> : null}</label>
    {children}
    {erro ? <p className={estilos.erro}>{erro}</p> : null}
  </div>;
}

export function CaixaDeTexto({ id, icone, invalido, ...entrada }: { id: string; icone: LucideIcon; invalido?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return <div className={estilos.caixa} data-invalido={invalido ? "true" : undefined}>
    <span className={estilos.icone}><IconeDoCampo icone={icone} /></span>
    <input id={id} className={estilos.entrada} aria-invalid={invalido ? true : undefined} {...entrada} />
  </div>;
}

export function AreaDeTexto({ id, invalido, ...entrada }: { id: string; invalido?: boolean } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <div className={`${estilos.caixa} ${estilos.caixaAlta}`} data-invalido={invalido ? "true" : undefined}>
    <textarea id={id} className={estilos.entrada} aria-invalid={invalido ? true : undefined} {...entrada} />
  </div>;
}

export type OpcaoDoSeletor = { valor: string; rotulo: string; icone: LucideIcon };

/** Seletor de uma opção só (Radix Select): gatilho no padrão do campo e lista dentro do `<dialog>`. */
export function SeletorDaFicha({ id, valor, aoMudar, icone, opcoes, invalido, desabilitado, rotuloAcessivel, compacto, iconeFixo }: {
  id: string; valor: string; aoMudar: (valor: string) => void; icone: LucideIcon; opcoes: OpcaoDoSeletor[]; invalido?: boolean; desabilitado?: boolean;
  /** Nome acessível quando não há rótulo visível ligado ao campo. */
  rotuloAcessivel?: string;
  /** Gatilho de 37 px dos filtros (Figma "Filtro de categoria"). */
  compacto?: boolean;
  /** Mantém o ícone do campo em vez de trocar pelo da opção escolhida. */
  iconeFixo?: boolean;
}) {
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const atual = opcoes.find((opcao) => opcao.valor === valor);
  return <SelectPrimitive.Root value={valor} onValueChange={aoMudar} disabled={desabilitado}
    onOpenChange={(aberto) => { if (aberto) setRecipiente(document.getElementById(id)?.closest("dialog") ?? null); }}>
    <SelectPrimitive.Trigger id={id} aria-label={rotuloAcessivel} aria-labelledby={rotuloAcessivel ? undefined : `${id}-rotulo`} aria-invalid={invalido ? true : undefined} className={`${estilos.gatilho}${compacto ? ` ${estilos.gatilhoCompacto}` : ""}`}>
      <span className={estilos.icone}><IconeDoCampo icone={iconeFixo ? icone : atual?.icone ?? icone} tamanho={compacto ? 16 : 20} /></span>
      <span className={estilos.valor}>{atual?.rotulo ?? ""}</span>
      <span className={estilos.seta}><IconeDoCampo icone={ChevronDown} tamanho={compacto ? 16 : 20} /></span>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal container={recipiente}>
      <SelectPrimitive.Content className={estilos.menu} position="popper" align="start" sideOffset={6} collisionPadding={12}>
        <SelectPrimitive.Viewport className={estilos.menuLista}>
          {opcoes.map((opcao) => <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} textValue={opcao.rotulo} className={estilos.opcao}>
            <span className={estilos.opcaoIcone}><IconeDoCampo icone={opcao.icone} tamanho={18} /></span>
            <SelectPrimitive.ItemText className={estilos.opcaoTexto}>{opcao.rotulo}</SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator className={estilos.opcaoMarca}><IconeDoCampo icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
          </SelectPrimitive.Item>)}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>;
}

/** Gera ids estáveis para os campos de um formulário. */
export function useIdsDosCampos() {
  const base = useId();
  return (nome: string) => `${base}-${nome}`;
}
