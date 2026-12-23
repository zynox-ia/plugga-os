"use client";

import type { PipelinePerson } from "@plugga/shared";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, User, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { diaDaPessoa } from "../../lib/fuso";
import { CampoDeData } from "../ui/campo-de-data";
import { IconeDoCampo } from "./campos-da-ficha";
import { atalhosDoPrazo } from "./tarefas-formato";
import estilos from "./atividades-do-negocio.module.css";

export type OpcaoDaTarefa = { valor: string; rotulo: string; icone: LucideIcon };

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
          {opcoes.map((opcao) => <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} textValue={opcao.rotulo} className={estilos.opcao}>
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

/** Valor de `aoMudar` do prazo quando o texto digitado não é uma data. */
export const DIA_INVALIDO = "invalido";

/**
 * Prazo (Figma 213:62911 e painel 275:399854): só a data, com calendário e atalhos.
 * Valor `aaaa-mm-dd`, "" (sem prazo) ou `DIA_INVALIDO` enquanto o texto não vale.
 */
export function PrazoDaTarefa({ id, valor, aoMudar, desabilitado, invalido }: {
  id: string; valor: string; aoMudar: (valor: string) => void; desabilitado?: boolean; invalido?: boolean;
}) {
  const dia = valor === DIA_INVALIDO ? "" : valor.slice(0, 10);
  return <CampoDeData id={id} rotulo="Prazo" rotuloDoBotao="Abrir calendário do prazo" rotuloDoPainel="Calendário do prazo" valor={dia}
    aoMudar={(novo, valido) => aoMudar(valido ? novo : DIA_INVALIDO)} desabilitado={desabilitado} invalido={invalido} mostrarErro={false}
    atalhos={atalhosDoPrazo(diaDaPessoa(new Date().toISOString()))} alinhamento="end" />;
}
