"use client";

import { usePathname } from "next/navigation";
import { useRef, type ReactNode } from "react";

import { navIdForPathname } from "../lib/navigation";
import { COREOGRAFIA, entradaDePainel, entradaPadrao, useEntrada, type Alvos } from "../lib/movimento";

/**
 * Peças de movimento (PLU-325) para telas que não chamam `useEntrada` direto:
 * as telas do servidor (Jobs, Estrutura, "em construção", estados de erro) e o
 * conteúdo das abas. Os números e os alvos padrão moram em lib/movimento.ts.
 */

/** Título que sobe de dentro de uma máscara. Vai dentro do h1/h2, em volta do texto. */
export function Mascara({ children }: { children: ReactNode }) {
  return <span className="plg-mascara"><span className="plg-titulo">{children}</span></span>;
}

/**
 * Raiz de uma tela: espera o JS (com o fallback do CSS), entra do lado certo
 * do menu e roda a coreografia padrão uma vez, na montagem. `blocos` é a tela
 * feita de cartões com o título dentro; `tela`, a de cabeçalho fora deles.
 */
export function EntradaDeTela({
  children,
  className,
  coreografia = "blocos",
  alvos,
}: {
  children: ReactNode;
  className?: string;
  coreografia?: "tela" | "blocos";
  alvos?: Alvos;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const rota = navIdForPathname(usePathname());
  useEntrada(raiz, (passos) => entradaPadrao(passos, COREOGRAFIA[coreografia], alvos), { rota });
  return <div ref={raiz} className={className} data-plg-raiz="" data-plg-aguarda="">{children}</div>;
}

/**
 * Conteúdo de uma aba. Dê a ele a `key` da aba: trocar de aba monta um painel
 * novo, que entra com a coreografia curta; o cabeçalho da tela fica parado.
 * Não gera caixa (display: contents), então não muda o layout de quem o envolve.
 */
export function PainelDeEntrada({ children, alvos }: { children: ReactNode; alvos?: Alvos }) {
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, (passos) => entradaDePainel(passos, alvos));
  return <div ref={raiz} className="plg-painel" data-plg-raiz="">{children}</div>;
}
