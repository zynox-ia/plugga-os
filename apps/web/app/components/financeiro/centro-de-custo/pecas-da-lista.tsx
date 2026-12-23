"use client";

import { Check, Ellipsis, Eye, Minus, SquareCheckBig, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { MenuDeAcoes, type ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./pecas-da-lista.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

export type TomDoSelo = "pendente" | "atrasada" | "concluida" | "normal" | "alerta" | "perigo";

/** O selo de estado do desenho (Plugga/Selo de estado): canto 8, ponto colorido e o rótulo. */
export function Selo({ tom, rotulo }: { tom: TomDoSelo; rotulo: string }) {
  return <span className={estilos.selo} data-tom={tom}><i aria-hidden="true" />{rotulo}</span>;
}

/** O quadrado de 34 px à esquerda da linha: verde para o que entra, vermelho suave para o que sai. */
export function IconeDaLinha({ icone: Icone, tom }: { icone: LucideIcon; tom: "entrada" | "saida" }) {
  return <span className={estilos.icone} data-tom={tom} aria-hidden="true"><Icone size={16} {...ICONE} /></span>;
}

/** Nome da linha e o que vai sob ele; no celular, o apoio ganha a parte extra (a data). */
export function TextoDaLinha({ titulo, apoio, apoioNoCelular }: { titulo: string; apoio: string; apoioNoCelular?: string }) {
  return <span className={estilos.texto}>
    <strong title={titulo}>{titulo}</strong>
    <small><span className={apoioNoCelular ? estilos.soDesktop : undefined}>{apoio}</span>{apoioNoCelular ? <span className={estilos.soCelular}>{apoioNoCelular}</span> : null}</small>
  </span>;
}

/** A caixa de marcar das linhas e do "marcar todas" (traço no meio quando só parte está marcada). */
export function CaixaDeMarcar({ marcado, parcial = false, rotulo, aoMudar }: { marcado: boolean; parcial?: boolean; rotulo: string; aoMudar: () => void }) {
  return <label className={estilos.caixa}>
    <input type="checkbox" checked={marcado} aria-label={rotulo} ref={(el) => { if (el) el.indeterminate = parcial && !marcado; }} onChange={aoMudar} />
    <span className={estilos.caixaDesenho} data-marcada={marcado || parcial ? "true" : undefined} aria-hidden="true">
      {marcado ? <Check size={12} strokeWidth={2.2} /> : parcial ? <Minus size={12} strokeWidth={2.2} /> : null}
    </span>
  </label>;
}

/** O botão quadrado de vidro que liga a seleção (Plugga/Botão de ícone · Selecionar vários). */
export function BotaoDeSelecionar({ ativo, aoAlternar }: { ativo: boolean; aoAlternar: () => void }) {
  return <button type="button" className={estilos.selecionar} aria-pressed={ativo} aria-label={ativo ? "Sair da seleção" : "Selecionar vários"} title="Selecionar vários" onClick={aoAlternar}>
    <SquareCheckBig size={18} {...ICONE} />
  </button>;
}

/** Os dois ícones da coluna Ações: o olho (primeira ação do menu) e as reticências com o menu "…". No celular só o menu. */
export function AcoesDaLinha({ nome, rotuloDoVer, aoVer, itens, container }: { nome: string; rotuloDoVer: string; aoVer?: (() => void) | undefined; itens: ItemDoMenu[]; container: HTMLElement | null }) {
  return <span className={estilos.acoes}>
    {aoVer ? <button type="button" className={`${estilos.iconeDeAcao} ${estilos.soDesktop}`} aria-label={`${rotuloDoVer}: ${nome}`} title={rotuloDoVer} onClick={aoVer}><Eye size={16} {...ICONE} /></button> : null}
    {itens.length ? <MenuDeAcoes rotulo={`Ações de ${nome}`} itens={itens} container={container}
      gatilho={<button type="button" className={estilos.iconeDeAcao} aria-label={`Mais ações: ${nome}`} aria-haspopup="menu"><Ellipsis size={16} {...ICONE} /></button>} /> : null}
  </span>;
}

/** O cartão de uma lista: título (com a ação à direita), o cabeçalho da tabela e as linhas. */
export function CartaoDaLista({ titulo, acao, rotulo, children }: { titulo: string; acao?: ReactNode; rotulo: string; children: ReactNode }) {
  return <section className={estilos.cartao} aria-label={rotulo}>
    <div className={estilos.titulo}><h3>{titulo}</h3>{acao}</div>
    {children}
  </section>;
}

/** Aviso de lista vazia dentro do cartão. */
export function ListaVazia({ titulo, texto }: { titulo: string; texto: string }) {
  return <div className={estilos.vazio} role="status"><strong>{titulo}</strong><p>{texto}</p></div>;
}
