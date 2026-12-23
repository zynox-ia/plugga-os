"use client";

import { Check } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import styles from "./menu-suspenso.module.css";

export type OpcaoDoMenu = { value: string; label: string; icone?: ReactNode; contagem?: number };

type PropsDoGatilho = {
  ref: RefObject<HTMLButtonElement | null>;
  type: "button";
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
  onClick: () => void;
  onKeyDown: (evento: KeyboardEvent<HTMLButtonElement>) => void;
};

/**
 * Menu suspenso das Propostas (Figma "Menu · Estado", 337:359930): painel branco de borda #CADCDB e raio 14 com opções
 * de uma escolha só. O gatilho é desenhado por quem usa (`gatilho`); o menu cuida do foco, do Esc, das setas e do clique fora.
 * Renderiza dentro do próprio contêiner, então funciona também dentro de um `<dialog>`.
 */
export function MenuSuspenso({ rotulo, opcoes, valor, aoEscolher, gatilho, className = "", classeDoPainel = "", noDialogo = false }: {
  rotulo: string;
  opcoes: readonly OpcaoDoMenu[];
  valor: string | null;
  aoEscolher: (valor: string) => void;
  gatilho: (props: PropsDoGatilho, aberto: boolean) => ReactNode;
  className?: string;
  classeDoPainel?: string;
  /** O painel sai do contêiner que rola e vai para dentro do `<dialog>`, para não ser cortado nem criar rolagem (campos do assistente). */
  noDialogo?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const idDoPainel = useId();
  const [dialogo, setDialogo] = useState<HTMLDialogElement | null>(null);
  const [posicao, setPosicao] = useState<CSSProperties | null>(null);

  // No modo "noDialogo", o painel mede o gatilho contra o <dialog> (o contêiner de posicionamento) ao abrir.
  useLayoutEffect(() => {
    if (!aberto || !noDialogo) { setPosicao(null); return; }
    const alvo = raiz.current?.closest("dialog") ?? null;
    const gat = botao.current;
    if (!alvo || !gat) return;
    const a = alvo.getBoundingClientRect(), g = gat.getBoundingClientRect();
    setDialogo(alvo);
    setPosicao({ position: "absolute", top: g.bottom - a.top + 6, left: g.left - a.left, width: g.width, minWidth: 0 });
  }, [aberto, noDialogo]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { const alvo = e.target as Node; if (!raiz.current?.contains(alvo) && !painel.current?.contains(alvo)) setAberto(false); };
    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, [aberto]);
  // Ao abrir, o foco vai para a opção marcada (ou a primeira), para o teclado seguir daí; no modo do diálogo, só depois de posicionado.
  useEffect(() => {
    if (!aberto || (noDialogo && !posicao)) return;
    const itens = painel.current?.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]");
    const marcada = [...(itens ?? [])].find((i) => i.getAttribute("aria-checked") === "true") ?? itens?.[0];
    if (document.activeElement === botao.current) marcada?.focus({ preventScroll: true });
  }, [aberto, noDialogo, posicao]);

  function fechar(devolverFoco = true) { setAberto(false); if (devolverFoco) botao.current?.focus(); }
  function teclasDoGatilho(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAberto(true); }
  }
  function teclasDoPainel(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); return; }
    if (e.key === "Tab") { setAberto(false); return; }
    const itens = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]")];
    const atual = itens.indexOf(document.activeElement as HTMLButtonElement);
    const vai = e.key === "ArrowDown" ? (atual + 1) % itens.length : e.key === "ArrowUp" ? (atual - 1 + itens.length) % itens.length : e.key === "Home" ? 0 : e.key === "End" ? itens.length - 1 : null;
    if (vai === null) return;
    e.preventDefault();
    itens[vai]?.focus();
  }

  const conteudo = aberto && (!noDialogo || posicao) ? <div ref={painel} id={idDoPainel} role="menu" aria-label={rotulo} className={`${styles.painel} ${classeDoPainel}`} style={posicao ?? undefined} onKeyDown={teclasDoPainel}>
      {opcoes.map((o) => {
        const marcada = o.value === valor;
        return <button key={o.value} type="button" role="menuitemradio" aria-checked={marcada} className={styles.opcao} data-marcada={marcada || undefined}
          onClick={() => { aoEscolher(o.value); fechar(); }}>
          {o.icone ? <span className={styles.icone} aria-hidden="true">{o.icone}</span> : null}
          <span className={styles.texto}>{o.label}</span>
          {o.contagem !== undefined ? <span className={styles.contagem}>{o.contagem}</span> : null}
          <span className={styles.marca} aria-hidden="true">{marcada ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth /> : null}</span>
        </button>;
      })}
    </div> : null;

  return <div ref={raiz} className={`${styles.raiz} ${className}`}>
    {gatilho({ ref: botao, type: "button", "aria-haspopup": "menu", "aria-expanded": aberto, "aria-controls": aberto ? idDoPainel : undefined, onClick: () => setAberto((a) => !a), onKeyDown: teclasDoGatilho }, aberto)}
    {noDialogo ? (dialogo && conteudo ? createPortal(conteudo, dialogo) : null) : conteudo}
  </div>;
}
