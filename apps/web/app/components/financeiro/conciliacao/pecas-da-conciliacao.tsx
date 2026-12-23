"use client";

import type { LancamentoNaConciliacao, MovimentoDoExtrato } from "@plugga/shared";
import { ArrowDown, ArrowUp, Check, Clock, FileText, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PARES_NO_CELULAR, PARES_NO_DESKTOP, valorDoExtrato, valorDoLancamentoNaConciliacao, diaDaConciliacao } from "../../../lib/conciliacao-tela";
import estilos from "./conciliacao-tela.module.css";

export type FaseDaAnimacao = "clique" | "aproxima" | "encaixa";
export type TomDoPar = "ok" | "erro";

function Icone({ credito, tamanho = 16 }: { credito: boolean; tamanho?: number }) {
  const Seta = credito ? ArrowDown : ArrowUp;
  return <span className={estilos.iconeDoCartao} data-credito={credito ? "true" : undefined}><Seta size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>;
}

/** O lado do banco: o que o extrato diz (descrição, dia) e o valor com sinal. */
export function CartaoDoExtrato({ movimento }: { movimento: Pick<MovimentoDoExtrato, "descricao" | "dia" | "valor"> }) {
  const v = valorDoExtrato(movimento.valor);
  return <div className={estilos.cartao} data-lado="extrato">
    <Icone credito={v.credito} />
    <span className={estilos.textoDoCartao}><strong title={movimento.descricao}>{movimento.descricao}</strong><small>{diaDaConciliacao(movimento.dia)}</small></span>
    <span className={estilos.valor} data-credito={v.credito ? "true" : undefined}>{v.texto}</span>
  </div>;
}

/** O lado do Plugga OS: o favorecido, o código e o dia, mais um complemento opcional (quem conciliou, a diferença). */
export function CartaoDoLancamento({ lancamento, complemento, tom = "ok", acao }: { lancamento: Pick<LancamentoNaConciliacao, "tipo" | "codigo" | "favorecido" | "valor" | "liquidadoEm">; complemento?: ReactNode; tom?: TomDoPar; acao?: ReactNode }) {
  const v = valorDoLancamentoNaConciliacao(lancamento);
  return <div className={estilos.cartao} data-lado="lancamento" data-cartao>
    <Icone credito={lancamento.tipo === "entrada"} />
    <span className={estilos.textoDoCartao}><strong title={lancamento.favorecido}>{lancamento.favorecido}</strong>
      <span className={estilos.apoioDoCartao}><small data-tom={tom === "erro" ? "erro" : undefined}>
        {/* No valor diferente sobra só a diferença no celular (senão ela é cortada); o dia também sai no computador (Figma 04A). */}
        <span className={tom === "erro" ? estilos.soNoDesktop : undefined}>{lancamento.codigo}{tom === "erro" ? "" : ` · ${diaDaConciliacao(lancamento.liquidadoEm)}`}{complemento ? " · " : ""}</span>{complemento}</small>{acao}</span></span>
    <span className={estilos.valor} data-credito={v.credito ? "true" : undefined}>{v.texto}</span>
  </div>;
}

/** O lado que falta (tracejado): "Parece tarifa bancária", "Nenhum lançamento com esse valor", "Ainda não apareceu no extrato". */
export function CartaoQueFalta({ texto, icone: Icone = FileText, acao }: { texto: string; icone?: LucideIcon; acao?: ReactNode }) {
  return <div className={estilos.cartao} data-vazio="true" data-cartao>
    <span className={estilos.iconeDoCartao}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
    <span className={estilos.textoSoUmaLinha}>{texto}</span>
    {acao}
  </div>;
}
export const CartaoDoRelogio = ({ texto }: { texto: string }) => <CartaoQueFalta texto={texto} icone={Clock} />;

/**
 * Um par da conciliação: o cartão do extrato, o centro (a linha com o botão da ação) e o cartão do Plugga OS, ligados pelas bolinhas.
 * A linha é cheia quando há par, tracejada do lado que falta e vermelha quando o valor é diferente. `fase` anima o "Conciliar"
 * (04G2 a 04G4): o botão escurece, os cartões se aproximam e se encaixam no check.
 */
export function ParDaConciliacao({ extrato, lancamento, centro, tom = "ok", faltaDoLado, fase, sugerido = false }: {
  extrato: ReactNode;
  lancamento: ReactNode;
  centro: ReactNode;
  tom?: TomDoPar;
  faltaDoLado?: "extrato" | "lancamento";
  fase?: FaseDaAnimacao | null;
  /** Um par sugerido: o "Próximo par" do pop-up de sucesso rola até o primeiro. */
  sugerido?: boolean;
}) {
  return <li className={estilos.par} data-tom={tom} data-falta={faltaDoLado} data-fase={fase ?? undefined} data-par-sugerido={sugerido ? "true" : undefined}>
    {extrato}
    <div className={estilos.centro}>{centro}</div>
    {lancamento}
    <span className={estilos.encaixe} aria-hidden="true"><Check size={14} strokeWidth={2} absoluteStrokeWidth /></span>
  </li>;
}

/** O botão do centro do par. */
export function BotaoDoPar({ rotulo, icone: Icone, aoClicar, desabilitado, variante = "padrao", ativo = false }: {
  rotulo: string;
  icone?: LucideIcon;
  aoClicar: () => void;
  desabilitado?: boolean;
  variante?: "padrao" | "erro" | "texto";
  ativo?: boolean;
}) {
  return <button type="button" className={estilos.botaoDoPar} data-variante={variante} data-ativo={ativo ? "true" : undefined} disabled={desabilitado} onClick={aoClicar}>
    {Icone ? <Icone size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}{rotulo}
  </button>;
}

/** Texto no lugar do botão, quando a pessoa não pode agir (e o porquê). */
export const TextoDoCentro = ({ children }: { children: ReactNode }) => <span className={estilos.textoDoCentro}>{children}</span>;

/** Uma seção da tela: ícone, nome, contagem, o que significa, uma ação à direita e os pares. Mostra os 5 primeiros (2 no celular) e "Ver mais N" para o resto. */
export function SecaoDaConciliacao({ icone: Icone, tom = "ok", nome, total, sub, acao, children, pares, amostra = false }: {
  icone: LucideIcon;
  tom?: "ok" | "erro";
  nome: string;
  total: number;
  sub: string;
  acao?: ReactNode;
  children: ReactNode;
  /** Quantos pares a seção tem (o que passa de 5, ou de 2 no celular, fica atrás do "Ver mais N"). */
  pares: number;
  /** Seção recolhida que mostra uma amostra (2 pares; 1 no celular). */
  amostra?: boolean;
}) {
  const [aberta, setAberta] = useState(false);
  const escondidosNoDesktop = Math.max(0, pares - PARES_NO_DESKTOP);
  const escondidosNoCelular = Math.max(0, pares - PARES_NO_CELULAR);
  return <section className={estilos.secao} aria-label={nome}>
    <header className={estilos.cabecalhoDaSecao}>
      <div className={estilos.tituloDaSecao}>
        <span className={estilos.iconeDaSecao} data-tom={tom}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>
        <div><h2>{nome}<b>{total}</b></h2><p>{sub}</p></div>
      </div>
      {acao}
    </header>
    <ul className={estilos.pares} data-aberta={aberta ? "true" : undefined} data-amostra={amostra ? "true" : undefined}>{children}</ul>
    {!aberta && escondidosNoDesktop > 0 ? <button type="button" className={`${estilos.verMais} ${estilos.verMaisNoDesktop}`} onClick={() => setAberta(true)}>Ver mais {escondidosNoDesktop}</button> : null}
    {!aberta && escondidosNoCelular > 0 ? <button type="button" className={`${estilos.verMais} ${estilos.verMaisNoCelular}`} onClick={() => setAberta(true)}>Ver mais {escondidosNoCelular}</button> : null}
  </section>;
}
