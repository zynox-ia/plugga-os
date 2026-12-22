"use client";

import { ArrowRight, Check, FileText } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import { progressoDoSucesso, textoDoSucesso, valorEmReaisDaConciliacao } from "../../../lib/conciliacao-tela";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import estilos from "./conciliacao-tela.module.css";

const CORES = ["#00af88", "#003333", "#7ee0c3", "#ffffff", "#00cc9c", "#b4e4d2"] as const;

/** Os confetes do sucesso: papéis e bolinhas que caem uma vez; com "reduzir movimento" não aparecem (a regra do CSS). */
function Confetes() {
  // Sorteados uma vez por abertura do pop-up (o componente monta só quando o sucesso aparece).
  const pecas = useMemo(() => Array.from({ length: 64 }, (_, i) => ({
    chave: i,
    esquerda: Math.round(Math.random() * 100),
    atraso: Math.round(Math.random() * 500) / 1000,
    deriva: Math.round((Math.random() - 0.5) * 240),
    giro: Math.round((Math.random() - 0.5) * 900),
    cor: CORES[i % CORES.length]!,
    bolinha: i % 5 === 0,
  })), []);
  const raiz = useRef<HTMLDivElement>(null);
  // O pop-up é um <dialog> modal (camada de cima do navegador); o confete entra na camada depois dele, para cair por cima.
  useEffect(() => {
    const quadro = requestAnimationFrame(() => { try { raiz.current?.showPopover(); } catch { /* sem a API, o confete só não aparece */ } });
    return () => cancelAnimationFrame(quadro);
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(<div ref={raiz} popover="manual" className={estilos.confetes} aria-hidden="true">
    {pecas.map((p) => <i key={p.chave} className={estilos.confete} data-forma={p.bolinha ? "bolinha" : undefined}
      style={{ left: `${p.esquerda}%`, background: p.cor, ["--atraso" as string]: `${p.atraso}s`, ["--deriva" as string]: `${p.deriva}px`, ["--giro" as string]: `${p.giro}deg`, boxShadow: p.cor === "#ffffff" ? "0 0 0 1px rgba(0, 51, 51, 0.12)" : undefined }} />)}
  </div>, document.body);
}

/**
 * O fim do Conciliar (Figma 04G5): o selo de check, "Conciliado!", quem bateu com o extrato de qual conta, o valor num cartão em degradê com o
 * progresso e dois botões: Fechar e Próximo par (que leva ao próximo sugerido; sem próximo, o botão some).
 */
export function ConciliadoPopup({ favorecido, conta, valor, conciliados, total, temProximo, aoFechar, aoProximo }: {
  favorecido: string;
  conta: string | null;
  valor: string;
  conciliados: number;
  total: number;
  temProximo: boolean;
  aoFechar: () => void;
  aoProximo: () => void;
}) {
  return <>
    <Confetes />
    <PopupPadrao titulo="Conciliado!" mensagem={textoDoSucesso(favorecido, conta)} tom="sucesso" icone={Check} rotuloDoVoltar="Fechar" aoVoltar={aoFechar}
      {...(temProximo ? { rotuloDaAcao: "Próximo par", iconeDaAcao: ArrowRight, aoConfirmar: aoProximo } : {})}>
      <div className={estilos.cartaoDoValor}>
        <small>Valor conciliado</small>
        <strong>{valorEmReaisDaConciliacao(valor)}</strong>
        <hr />
        <span><FileText size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{progressoDoSucesso(conciliados, total)}</span>
      </div>
    </PopupPadrao>
  </>;
}
