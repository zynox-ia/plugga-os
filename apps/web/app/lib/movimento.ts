"use client";

import { gsap } from "gsap";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { navGroupsForAccess } from "./navigation.ts";

/**
 * Movimento de entrada (PLU-325), na linha do Penvo (Zynox-Portfolio): cartões
 * sobem com leve escala, indicadores "saltam", listas descem em cascata,
 * títulos sobem de dentro de uma máscara e barras crescem da esquerda.
 * Todos os números do movimento JS moram aqui; o CSS usa os tokens --motion-*.
 *
 * Regras que valem para todo uso:
 * - roda uma vez por montagem do bloco (efeito com dependências vazias); o que
 *   for inserido depois (filtro, arrasto, página nova) aparece direto;
 * - cada tween termina com clearProps, para não brigar com o transform do
 *   arrasto do kanban nem com o hover;
 * - com prefers-reduced-motion: reduce nada roda e o conteúdo fica no estado
 *   final;
 * - o HTML do servidor fica visível: só a raiz da página espera o JS, e o CSS
 *   a revela sozinho se o JS não vier (ver "data-plg-aguarda" no globals.css).
 */
export const MOVIMENTO = {
  /** Itens animados por grupo; do 14º em diante entram junto com ele. */
  teto: 14,
  /** Alvos animados por grupo; do 41º em diante aparecem direto, para tabela grande não pesar. */
  maximo: 40,
  titulo: { yPercent: 110, duracao: 0.85, curva: "power4.out", passo: 0.08 },
  cartao: { y: 26, escala: 0.985, duracao: 0.8, curva: "expo.out", passo: 0.06 },
  kpi: { y: 40, escala: 0.95, giro: 2, duracao: 0.85, curva: "back.out(1.4)", passo: 0.07 },
  item: { y: 12, duracao: 0.55, curva: "power3.out", passo: 0.03 },
  /** Linha de formulário (rótulo e campo): sobe curto, mais espaçada que a linha de lista. */
  campo: { y: 10, duracao: 0.5, curva: "power3.out", passo: 0.04 },
  barra: { duracao: 0.9, curva: "expo.out", passo: 0.03 },
  pilula: { escala: 0.6, duracao: 0.6, curva: "back.out(3)", passo: 0.05 },
  rota: { x: 26, duracao: 0.7, curva: "expo.out" },
  modal: {
    escala: 0.9,
    duracao: 0.5,
    curva: "back.out(1.5)",
    parte: { y: 14, atraso: 0.12, passo: 0.04, duracao: 0.5, curva: "power3.out" },
    saida: { escala: 0.94, duracao: 0.2, curva: "power2.in" },
    /** Quanto esperar o pai desmontar depois da saída antes de devolver o modal. */
    esperaDoPai: 0.5,
  },
} as const;

/**
 * Momentos (s) da coreografia de cada tela. Ordem do Home do Penvo, com os
 * KPIs antes dos cartões porque no Dashboard eles ficam acima: cabeçalho →
 * KPIs → cartões → listas → barras → pílulas.
 */
export const COREOGRAFIA = {
  dashboard: { titulo: 0, acoes: 0.1, kpis: 0.15, cartoes: 0.28, itens: 0.45, barras: 0.55, pilulas: 0.8 },
  pipelines: { titulo: 0, acoes: 0.12, vazio: 0.2 },
  kanban: { colunas: 0.18, cartoes: 0.26, pilulas: 0.75 },
  lista: { cabecalho: 0.18, linhas: 0.26, pilulas: 0.6 },
  /** Tela com o cabeçalho fora dos cartões (Clientes, Configurações). Mesma ordem do Dashboard. */
  tela: { titulo: 0, acoes: 0.1, kpis: 0.12, cartoes: 0.2, campos: 0.3, itens: 0.36, barras: 0.5, pilulas: 0.6 },
  /**
   * Tela feita de cartões com o título dentro (Contratos, Jobs, Estrutura,
   * estados de erro e "em construção"): o cartão abre e o título sobe nele.
   */
  blocos: { cartoes: 0, titulo: 0.06, acoes: 0.14, campos: 0.2, itens: 0.24, barras: 0.4, pilulas: 0.45 },
  /**
   * Conteúdo de aba (Configurações, Clientes, Previsão). Na troca de aba entra
   * sozinho, a partir de 0, sem mexer no cabeçalho; montado junto com a tela,
   * começa em `naTela`, depois do cabeçalho dela.
   */
  painel: { naTela: 0.12, kpis: 0, cartoes: 0.04, campos: 0.12, itens: 0.16, barras: 0.26, pilulas: 0.36 },
  /** Login, MFA e senha: marca → título → campos → botões → rodapé; a vitrine da direita salta junto. */
  acesso: { marca: 0, titulo: 0.06, campos: 0.2, acoes: 0.32, rodape: 0.42, vitrineTitulo: 0.1, vitrine: 0.3, vitrineRodape: 0.6 },
} as const;

/** Atraso do item na cascata, com teto: do 14º item em diante todos saem juntos. */
export function atrasoEscalonado(indice: number, passo: number): number {
  return Math.min(Math.max(indice, 0), MOVIMENTO.teto - 1) * passo;
}

/** Grupos da coreografia padrão, na ordem em que entram. */
export const GRUPOS = ["titulo", "acoes", "kpis", "cartoes", "campos", "itens", "barras", "pilulas"] as const;
export type Grupo = (typeof GRUPOS)[number];
export type Tempos = Partial<Record<Grupo, number>>;
export type Alvos = Partial<Record<Grupo, string>>;

/**
 * Alvos de cada grupo quando a tela não diz outros: as marcas plg-* e as peças
 * do design system (cartão, linha de tabela, campo, selo). Assim as telas antigas
 * entram sem trocar a marcação, e a mesma peça entra igual em toda tela.
 */
export const ALVOS_PADRAO: Record<Grupo, string> = {
  titulo: ".plg-titulo",
  acoes: ".plg-item-topo",
  kpis: ".plg-kpi",
  cartoes: ".plg-cartao, .shell-card",
  campos: ".plg-campo, .ui-field",
  itens: ".plg-item, tbody > tr",
  barras: ".plg-barra",
  pilulas: ".plg-pilula, .status-pill, .ui-badge",
};

/** O tween de cada grupo: o que dura e o passo da cascata. */
const TWEEN_DO_GRUPO = {
  titulo: MOVIMENTO.titulo,
  acoes: MOVIMENTO.item,
  kpis: MOVIMENTO.kpi,
  cartoes: MOVIMENTO.cartao,
  campos: MOVIMENTO.campo,
  itens: MOVIMENTO.item,
  barras: MOVIMENTO.barra,
  pilulas: MOVIMENTO.pilula,
} satisfies Record<Grupo, { duracao: number; passo: number }>;

/** Títulos de uma tela: cabeçalho, subtítulo e um por cartão. Os demais grupos contam cheios até o teto. */
const TITULOS_POR_TELA = 4;

/** Quando a coreografia termina no pior caso, com cada grupo cheio. */
export function terminoNoPiorCaso(tempos: Tempos, inicio = 0): number {
  return Math.max(0, ...GRUPOS.filter((grupo) => tempos[grupo] !== undefined).map((grupo) => {
    const ultimo = (grupo === "titulo" ? TITULOS_POR_TELA : MOVIMENTO.teto) - 1;
    return inicio + tempos[grupo]! + atrasoEscalonado(ultimo, TWEEN_DO_GRUPO[grupo].passo) + TWEEN_DO_GRUPO[grupo].duracao;
  }));
}

type ComMatchMedia = { matchMedia(consulta: string): { matches: boolean } };

/** Preferência de movimento reduzido. Fora do navegador conta como reduzido: nada anima no servidor. */
export function movimentoReduzido(janela: ComMatchMedia | undefined = typeof window === "undefined" ? undefined : window): boolean {
  return !janela || janela.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const useLayoutIsomorfico = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Elementos do bloco: só os que pertencem a esta raiz. Blocos aninhados têm a
 * própria, e o que está dentro de um modal aberto entra pelo modal.
 */
function alvosDe(raiz: HTMLElement, seletor: string): HTMLElement[] {
  return [...raiz.querySelectorAll<HTMLElement>(seletor)].filter((el) => el.closest("[data-plg-raiz], dialog") === raiz);
}

// `transition` volta junto: durante a entrada a transição de CSS do alvo fica
// desligada, senão ela persegue cada quadro do tween e a peça chega atrasada.
const FIM = { clearProps: "transform,opacity,transition" } as const;
const SEM_TRANSICAO = { transition: "none" } as const;
const escalonar = (passo: number) => (indice: number) => atrasoEscalonado(indice, passo);

export type Coreografia = {
  titulos(seletor: string, em: number): void;
  cartoes(seletor: string, em: number): void;
  kpis(seletor: string, em: number): void;
  itens(seletor: string, em: number): void;
  campos(seletor: string, em: number): void;
  barras(seletor: string, em: number): void;
  pilulas(seletor: string, em: number): void;
  /** Cartões com atraso próprio (o kanban desce em diagonal: coluna + posição). */
  cartoesEmOnda(alvos: { el: HTMLElement; onda: number }[], em: number): void;
  alvos(seletor: string): HTMLElement[];
  /** O bloco montou junto com a tela em volta (entra depois do cabeçalho dela), não numa troca de aba. */
  comATela: boolean;
};

function coreografia(linha: gsap.core.Timeline, raiz: HTMLElement, comATela: boolean): Coreografia {
  const { titulo, cartao, kpi, item, campo, barra, pilula } = MOVIMENTO;
  const com = (seletor: string, montar: (alvos: HTMLElement[]) => void) => {
    const alvos = alvosDe(raiz, seletor).slice(0, MOVIMENTO.maximo);
    if (!alvos.length) return;
    gsap.set(alvos, SEM_TRANSICAO);
    montar(alvos);
  };
  return {
    comATela,
    alvos: (seletor) => alvosDe(raiz, seletor),
    titulos: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { yPercent: titulo.yPercent }, { yPercent: 0, duration: titulo.duracao, ease: titulo.curva, stagger: escalonar(titulo.passo), clearProps: "transform,transition" }, em)),
    cartoes: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { opacity: 0, y: cartao.y, scale: cartao.escala }, { opacity: 1, y: 0, scale: 1, duration: cartao.duracao, ease: cartao.curva, stagger: escalonar(cartao.passo), ...FIM }, em)),
    kpis: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { opacity: 0, y: kpi.y, scale: kpi.escala, rotation: (i: number) => (i % 2 ? kpi.giro : -kpi.giro) }, { opacity: 1, y: 0, scale: 1, rotation: 0, duration: kpi.duracao, ease: kpi.curva, stagger: escalonar(kpi.passo), ...FIM }, em)),
    itens: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { opacity: 0, y: item.y }, { opacity: 1, y: 0, duration: item.duracao, ease: item.curva, stagger: escalonar(item.passo), ...FIM }, em)),
    campos: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { opacity: 0, y: campo.y }, { opacity: 1, y: 0, duration: campo.duracao, ease: campo.curva, stagger: escalonar(campo.passo), ...FIM }, em)),
    barras: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { scaleX: 0, transformOrigin: "left center" }, { scaleX: 1, duration: barra.duracao, ease: barra.curva, stagger: escalonar(barra.passo), clearProps: "transform,transformOrigin,transition" }, em)),
    pilulas: (seletor, em) => com(seletor, (alvos) => linha.fromTo(alvos, { opacity: 0, scale: pilula.escala }, { opacity: 1, scale: 1, duration: pilula.duracao, ease: pilula.curva, stagger: escalonar(pilula.passo), ...FIM }, em)),
    cartoesEmOnda: (alvos, em) => {
      gsap.set(alvos.map(({ el }) => el), SEM_TRANSICAO);
      for (const { el, onda } of alvos) {
        linha.fromTo(el, { opacity: 0, y: cartao.y, scale: cartao.escala }, { opacity: 1, y: 0, scale: 1, duration: cartao.duracao, ease: cartao.curva, ...FIM }, em + atrasoEscalonado(onda, cartao.passo));
      }
    },
  };
}

/** O passo de cada grupo da coreografia padrão. */
const PASSO_DO_GRUPO: Record<Grupo, (passos: Coreografia) => (seletor: string, em: number) => void> = {
  titulo: (p) => p.titulos,
  acoes: (p) => p.itens,
  kpis: (p) => p.kpis,
  cartoes: (p) => p.cartoes,
  campos: (p) => p.campos,
  itens: (p) => p.itens,
  barras: (p) => p.barras,
  pilulas: (p) => p.pilulas,
};

/**
 * A coreografia padrão: cada grupo com tempo entra no seu momento, com os
 * alvos da tela ou os padrões (`ALVOS_PADRAO`). Alvo vazio desliga o grupo.
 */
export function entradaPadrao(passos: Coreografia, tempos: Tempos, alvos: Alvos = {}, inicio = 0) {
  for (const grupo of GRUPOS) {
    const em = tempos[grupo];
    const seletor = alvos[grupo] ?? ALVOS_PADRAO[grupo];
    if (em === undefined || !seletor) continue;
    PASSO_DO_GRUPO[grupo](passos)(seletor, inicio + em);
  }
}

/** Conteúdo de aba: começa depois do cabeçalho se montou com a tela; na troca de aba, na hora. */
export function entradaDePainel(passos: Coreografia, alvos: Alvos = {}) {
  const { naTela, ...tempos } = COREOGRAFIA.painel;
  entradaPadrao(passos, tempos, alvos, passos.comATela ? naTela : 0);
}

/** A tela ainda está escondida pelo CSS à espera do JS (o fallback ainda não a revelou). */
function aindaAguarda(tela: HTMLElement): boolean {
  return tela.getAnimations().some((a) => (a as Partial<CSSAnimation>).animationName === "plg-aguarda" && a.playState !== "finished");
}

/**
 * Ordem das telas no menu (a mesma da barra lateral), para a entrada vir do
 * lado certo. Telas fora do menu e detalhes de uma listagem não deslizam.
 */
const ORDEM_DAS_TELAS = navGroupsForAccess().flatMap((grupo) => grupo.items)
  .filter((item) => !item.disabled && item.id.startsWith("/"))
  .map((item) => item.id);
let telaAnterior: string | null = null;

/** Lado de onde a tela entra: +1 (da direita) indo para baixo no menu, -1 voltando, 0 sem referência. */
export function ladoDaEntrada(de: string | null, para: string): -1 | 0 | 1 {
  const origem = de === null ? -1 : ORDEM_DAS_TELAS.indexOf(de);
  const destino = ORDEM_DAS_TELAS.indexOf(para);
  if (origem < 0 || destino < 0 || origem === destino) return 0;
  return destino > origem ? 1 : -1;
}

/**
 * Entrada de um bloco: roda `montar` uma vez, na montagem, antes do primeiro
 * paint. A raiz precisa de `data-plg-raiz`; se for a raiz da tela, passe a
 * rota para a entrada direcional e marque-a com `data-plg-aguarda` no JSX.
 * Ao terminar, a raiz ganha `data-plg-pronto` (liga o hover dos cartões).
 */
export function useEntrada(ref: RefObject<HTMLElement | null>, montar: (passos: Coreografia) => void, opcoes: { rota?: string } = {}) {
  const { rota } = opcoes;
  // Lado e contexto são decididos uma vez por montagem: no modo estrito o
  // efeito roda duas vezes, e na segunda a tela já não espera o JS.
  const decisao = useRef<{ lado: number; comATela: boolean; pular: boolean } | null>(null);
  // A coreografia é lida só na montagem, de propósito: re-render não re-anima.
  useLayoutIsomorfico(() => {
    const raiz = ref.current;
    if (!raiz) return;
    // A tela que espera o JS: a própria raiz ou a raiz da página em volta deste bloco.
    const tela = raiz.closest<HTMLElement>("[data-plg-aguarda]");
    if (decisao.current === null) {
      decisao.current = {
        lado: rota ? ladoDaEntrada(telaAnterior, rota) : 0,
        comATela: !!tela && tela !== raiz,
        // Movimento reduzido, ou o fallback do CSS já mostrou a tela (JS chegou
        // tarde): esconder agora para animar seria piscar. Fica como está. Vale
        // também para a 2ª passada do modo estrito, quando a marca já saiu.
        pular: movimentoReduzido() || (!!tela && !aindaAguarda(tela)),
      };
      if (rota) telaAnterior = rota;
    }
    const { lado, comATela, pular } = decisao.current;
    const deslocamento = lado * MOVIMENTO.rota.x;
    const revelar = () => { if (tela === raiz) raiz.removeAttribute("data-plg-aguarda"); };
    const liberar = () => raiz.setAttribute("data-plg-pronto", "");
    if (pular) {
      revelar();
      liberar();
      return;
    }
    raiz.removeAttribute("data-plg-pronto");
    const contexto = gsap.context(() => {
      const linha = gsap.timeline({ onComplete: liberar });
      if (deslocamento) linha.fromTo(raiz, { x: deslocamento }, { x: 0, duration: MOVIMENTO.rota.duracao, ease: MOVIMENTO.rota.curva, clearProps: "transform" }, 0);
      montar(coreografia(linha, raiz, comATela));
    }, raiz);
    revelar();
    return () => contexto.revert();
  }, []);
}

/** Origem da escala do modal: o centro do elemento que o abriu, relativo à caixa do modal. */
function origemNoGatilho(dialogo: HTMLElement, gatilho: Element | null): string {
  if (!(gatilho instanceof HTMLElement) || !gatilho.isConnected || gatilho === document.body) return "50% 50%";
  const caixa = dialogo.getBoundingClientRect();
  const alvo = gatilho.getBoundingClientRect();
  if (!alvo.width && !alvo.height) return "50% 50%";
  return `${alvo.left + alvo.width / 2 - caixa.left}px ${alvo.top + alvo.height / 2 - caixa.top}px`;
}

/** Partes do modal que entram em sequência: as marcadas com .plg-parte ou, sem marca, os filhos do conteúdo. */
function partesDoModal(dialogo: HTMLElement): HTMLElement[] {
  const marcadas = [...dialogo.querySelectorAll<HTMLElement>(".plg-parte")];
  if (marcadas.length) return marcadas;
  let bloco = dialogo.querySelector<HTMLElement>(".modal-conteudo");
  while (bloco && bloco.children.length === 1) bloco = bloco.children[0] as HTMLElement;
  return bloco ? [...bloco.children].filter((el): el is HTMLElement => el instanceof HTMLElement) : [];
}

/** Entrada do modal: escala a partir do gatilho e partes internas em cascata. Devolve o desfazer. */
export function entrarModal(dialogo: HTMLDialogElement, gatilho: Element | null): (() => void) | null {
  if (movimentoReduzido()) return null;
  const { modal } = MOVIMENTO;
  const contexto = gsap.context(() => {
    gsap.fromTo(dialogo, { opacity: 0, scale: modal.escala, transformOrigin: origemNoGatilho(dialogo, gatilho) }, { opacity: 1, scale: 1, duration: modal.duracao, ease: modal.curva, clearProps: "transform,opacity,transformOrigin" });
    const partes = partesDoModal(dialogo);
    if (partes.length) gsap.fromTo(partes, { opacity: 0, y: modal.parte.y }, { opacity: 1, y: 0, duration: modal.parte.duracao, ease: modal.parte.curva, delay: modal.parte.atraso, stagger: escalonar(modal.parte.passo), ...FIM });
  }, dialogo);
  return () => contexto.revert();
}

/**
 * Saída curta do modal; ao terminar chama `fechar`. Se o pai não desmontar o
 * modal (estava salvando, pediu confirmação), ele volta ao estado normal.
 */
export function sairModal(dialogo: HTMLDialogElement, fechar: () => void, aoVoltar: () => void) {
  const { saida, esperaDoPai } = MOVIMENTO.modal;
  dialogo.classList.add("modal--saindo");
  gsap.to(dialogo, {
    opacity: 0,
    scale: saida.escala,
    duration: saida.duracao,
    ease: saida.curva,
    onComplete: () => {
      fechar();
      gsap.delayedCall(esperaDoPai, () => {
        if (!dialogo.isConnected) return;
        dialogo.classList.remove("modal--saindo");
        gsap.set(dialogo, { clearProps: "transform,opacity" });
        aoVoltar();
      });
    },
  });
}
