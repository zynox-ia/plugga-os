"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Building2, ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { detalheDaConta } from "../../../lib/configuracoes-do-financeiro";
import { cartoesDeBanco, type ContaDoCartao } from "../../../lib/lancamentos-receita";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { LogoDaConta } from "./logo-do-banco";
import estilos from "./cartoes-de-banco.module.css";

/**
 * "Banco" como cartões (Figma 02N, e 02G na despesa): cada conta corrente da empresa com o logotipo, o nome e a empresa. Até três contas
 * viram cartões e as demais ficam atrás de "Outro · ver contas" (com quatro contas ou menos, todas são cartões). Escolher é obrigatório:
 * sem `selecionada`, nenhum cartão aparece marcado.
 *
 * `variante="grade"` é a escolha da conta do extrato (Figma 04B): duas colunas, todas as contas como cartões (sem "Outro"), o rádio à direita
 * e o detalhe de cada conta ("Plugga · lido hoje") vindo de `detalhes`; no celular, `detalhesNoCelular` (só a empresa).
 */
export function CartoesDeBanco({ contas, empresa = "", selecionada, aoEscolher, rotulo = "Banco", erro, desabilitado = false, variante = "linha", detalhes, detalhesNoCelular }: {
  contas: readonly ContaDoCartao[];
  /** O que vai sob o nome da conta: "Plugga" ou "Waze". */
  empresa?: string;
  selecionada: string;
  aoEscolher: (id: string) => void;
  rotulo?: string;
  erro?: string | undefined;
  desabilitado?: boolean;
  variante?: "linha" | "grade";
  /** Só na grade: o texto sob o nome de cada conta (id da conta → texto); sem ele, a `empresa`. */
  detalhes?: Readonly<Record<string, string>>;
  /** Só na grade: o mesmo no celular, quando é mais curto. */
  detalhesNoCelular?: Readonly<Record<string, string>>;
}) {
  const grade = variante === "grade";
  const { cartoes, outras } = grade ? { cartoes: [...contas], outras: [] } : cartoesDeBanco(contas, selecionada || null);
  const outraEscolhida = outras.find((c) => c.id === selecionada) ?? null;
  // O menu do "Outro" abre dentro do <dialog>: o elemento só existe depois da montagem.
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const id = useId();
  return <div ref={(el) => setDialogo(el?.closest("dialog") ?? null)} className={estilos.campo}>
    <span className={grade ? estilos.rotuloDaGrade : m.rotulo} id={`${id}-rotulo`}>{rotulo}</span>
    {contas.length === 0
      ? <p className={estilos.vazio}>Nenhuma conta corrente ativa nesta empresa. Cadastre uma em Configurações do Financeiro.</p>
      : <div className={`${estilos.contas} ${grade ? estilos.contasGrade : ""}`} role="radiogroup" aria-labelledby={`${id}-rotulo`} data-erro={erro ? "true" : undefined}>
        {grade ? cartoes.map((c) => {
          const detalhe = detalhes?.[c.id] ?? empresa;
          const detalheNoCelular = detalhesNoCelular?.[c.id] ?? detalhe;
          return <button key={c.id} type="button" role="radio" aria-checked={selecionada === c.id} className={`${estilos.cartao} ${estilos.cartaoDaGrade}`} disabled={desabilitado} onClick={() => aoEscolher(c.id)}>
            <LogoDaConta conta={c} tamanho={34} className={estilos.logoNoDesktop} />
            <LogoDaConta conta={c} tamanho={28} className={estilos.logoNoCelular} />
            <span className={estilos.texto}>
              <strong>{c.nome}</strong>
              <small>{detalheNoCelular === detalhe ? detalhe : <><span className={estilos.soDesktop}>{detalhe}</span><span className={estilos.soCelular}>{detalheNoCelular}</span></>}</small>
            </span>
            <span className={estilos.radio} aria-hidden="true" />
          </button>;
        }) : cartoes.map((c) => <button key={c.id} type="button" role="radio" aria-checked={selecionada === c.id} className={estilos.cartao} disabled={desabilitado} onClick={() => aoEscolher(c.id)}>
          <LogoDaConta conta={c} tamanho={28} />
          <span className={estilos.texto}><strong>{c.nome}</strong><small>{empresa}</small></span>
        </button>)}
        {outras.length ? <Select value={outraEscolhida?.id ?? ""} onValueChange={aoEscolher} disabled={desabilitado}>
          <SelectPrimitive.Trigger className={`${estilos.cartao} ${estilos.outro}`} data-marcado={outraEscolhida ? "true" : undefined} aria-label="Outras contas">
            {outraEscolhida ? <LogoDaConta conta={outraEscolhida} tamanho={28} /> : <span className={estilos.neutro} aria-hidden="true"><Building2 size={15} strokeWidth={1.3} absoluteStrokeWidth /></span>}
            <span className={estilos.texto}><strong>{outraEscolhida ? outraEscolhida.nome : "Outro"}</strong><small>{outraEscolhida ? empresa : "ver contas"}</small></span>
            <ChevronDown size={14} strokeWidth={1.3} absoluteStrokeWidth className={estilos.seta} aria-hidden="true" />
          </SelectPrimitive.Trigger>
          <SelectContent className={m.menu} container={dialogo} align="end" aria-label="Outras contas">
            {outras.map((c) => <SelectItem key={c.id} value={c.id} textValue={c.nome} className={m.opcao} icone={<LogoDaConta conta={c} tamanho={22} />}>
              <span className={m.opcaoPessoa}><strong>{c.nome}</strong>{detalheDaConta(c) ? <small>{detalheDaConta(c)}</small> : null}</span>
            </SelectItem>)}
          </SelectContent>
        </Select> : null}
      </div>}
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
