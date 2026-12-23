"use client";

import type { BulkDealsAction, Deal, DealPriority, DealTransitionOrigin, Pipeline, PipelinePerson } from "@plugga/shared";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type RefObject } from "react";

import { aplicarFiltrosDoFunil, FILTROS_DO_FUNIL_INICIAIS, type FiltrosDoFunil } from "../../lib/filtros-do-funil";
import { aplicarFiltros, FILTROS_INICIAIS, hojeNoFuso, type PermissoesNoCrm, type Visao } from "../../lib/negocios";
import { KanbanDoPipeline } from "./kanban-do-pipeline";
import { ListaDeNegocios } from "./lista-de-negocios";
import { campoCorrespondeAoFiltro } from "../../lib/campos-do-pipeline";
import { TextField } from "../ui/fields";
import campoStyles from "./campos-do-pipeline.module.css";
import estilos from "./quadro-kanban.module.css";

export type AcoesDoNegocio = {
  /** O nível da pessoa em Pipelines: as telas escondem o que a API recusaria. */
  pode: PermissoesNoCrm;
  definirPrioridade: (negocio: Deal, prioridade: DealPriority | null) => Promise<Deal | null>;
  /** `aoRecusar` recebe o motivo da recusa do servidor (ex.: pendências do processo Solar) quando o aviso do quadro não está visível. */
  moverEtapa: (negocio: Deal, etapaId: string, antesDeId?: string | null, origem?: DealTransitionOrigin, aoRecusar?: (mensagem: string) => void) => Promise<Deal | null>;
  abrirDetalhes: (negocio: Deal) => void;
  /** `sobreFicha`: abre o modal por cima da ficha do lead (que continua aberta e recarrega ao salvar). */
  editarLead?: (negocio: Deal, opcoes?: { sobreFicha?: boolean }) => void;
  atualizar: (negocio: Deal) => void;
  ganhar: (negocio: Deal, origem?: DealTransitionOrigin) => void;
  perder: (negocio: Deal, origem?: DealTransitionOrigin) => void;
  transferir: (negocio: Deal) => void;
  novoNaEtapa: (etapaId: string) => void;
  emLote: (ids: string[], acao: BulkDealsAction) => Promise<boolean>;
  converter?: (negocio: Deal, origem?: DealTransitionOrigin) => void;
  convertendoId?: string | null;
  /** Itens do menu ⋯ que só aparecem quando a tela liga o modal correspondente. */
  /** Abre o pop-up "Mover negócio" (escolha da etapa); sem ele o menu lista as etapas. */
  escolherEtapa?: (negocio: Deal) => void;
  registrarContato?: (negocio: Deal) => void;
  reabrir?: (negocio: Deal) => void;
  duplicar?: (negocio: Deal) => void;
  arquivar?: (negocio: Deal) => void;
  alterarResponsavel?: (negocio: Deal) => void;
};

/** Barra de rolagem minimalista (suave, quase invisível, sem setas e com largura compacta). */
export function BarraRolagemMinimalista({ containerRef, className = "" }: { containerRef: RefObject<HTMLDivElement | null>; className?: string }) {
  const trilhoRef = useRef<HTMLDivElement>(null);
  const [posicao, setPosicao] = useState({ thumbWidth: 48, thumbLeft: 0, visivel: true });
  const [emArrasto, setEmArrasto] = useState(false);

  // O trilho é remontado quando o quadro volta a precisar de rolagem.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const atualizar = () => {
      const { scrollLeft, scrollWidth, clientWidth } = el;
      const larguraTrilho = trilhoRef.current?.clientWidth ?? 180;
      // Sem transbordo não há o que rolar: a barra some (o trilho é remontado quando volta a transbordar).
      if (scrollWidth <= clientWidth + 2) {
        setPosicao((p) => (p.visivel ? { ...p, visivel: false } : p));
        return;
      }
      const proporcaoVisivel = Math.min(1, clientWidth / scrollWidth);
      const thumbWidth = Math.max(48, larguraTrilho * proporcaoVisivel);
      const maxScroll = scrollWidth - clientWidth;
      const maxThumbLeft = larguraTrilho - thumbWidth;
      const thumbLeft = maxScroll > 0 ? (scrollLeft / maxScroll) * maxThumbLeft : 0;
      setPosicao({ thumbWidth, thumbLeft, visivel: true });
    };

    atualizar();
    el.addEventListener("scroll", atualizar, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(atualizar);
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
      if (trilhoRef.current) ro.observe(trilhoRef.current);
    }
    window.addEventListener("resize", atualizar);

    return () => {
      el.removeEventListener("scroll", atualizar);
      window.removeEventListener("resize", atualizar);
      ro?.disconnect();
    };
  }, [containerRef, posicao.visivel]);

  const aoClicarTrilho = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.target !== trilhoRef.current) return;
    const el = containerRef.current;
    const trilho = trilhoRef.current;
    if (!el || !trilho) return;

    const rect = trilho.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const maxThumbLeft = rect.width - posicao.thumbWidth;
    const novoLeft = Math.max(0, Math.min(maxThumbLeft, clickX - posicao.thumbWidth / 2));
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxThumbLeft > 0) {
      el.scrollTo({ left: (novoLeft / maxThumbLeft) * maxScroll, behavior: "smooth" });
    }
  };

  const aoIniciarArrasto = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = containerRef.current;
    const trilho = trilhoRef.current;
    if (!el || !trilho) return;

    setEmArrasto(true);
    el.style.scrollBehavior = "auto";
    el.style.scrollSnapType = "none";

    const startX = e.clientX;
    const startScrollLeft = el.scrollLeft;
    const larguraTrilho = trilho.clientWidth;
    const maxThumbLeft = larguraTrilho - posicao.thumbWidth;
    const maxScroll = el.scrollWidth - el.clientWidth;

    let frameId: number | null = null;

    const aoMover = (ev: MouseEvent) => {
      if (maxThumbLeft <= 0) return;
      const deltaX = ev.clientX - startX;
      const scrollDelta = (deltaX / maxThumbLeft) * maxScroll;
      if (frameId) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        el.scrollLeft = startScrollLeft + scrollDelta;
      });
    };

    const aoSoltar = () => {
      if (frameId) cancelAnimationFrame(frameId);
      setEmArrasto(false);
      el.style.scrollBehavior = "smooth";
      el.style.scrollSnapType = "";
      window.removeEventListener("mousemove", aoMover);
      window.removeEventListener("mouseup", aoSoltar);
    };

    window.addEventListener("mousemove", aoMover);
    window.addEventListener("mouseup", aoSoltar);
  };

  if (!posicao.visivel) return null;

  return (
    <div className={`barra-rolagem-externa ${className}`} aria-hidden="true">
      <div
        className="barra-rolagem-trilho"
        ref={trilhoRef}
        onClick={aoClicarTrilho}
      >
        <div
          className={`barra-rolagem-polegar${emArrasto ? " barra-rolagem-polegar--arrastando" : ""}`}
          style={{ width: posicao.thumbWidth, transform: `translateX(${posicao.thumbLeft}px)` }}
          onMouseDown={aoIniciarArrasto}
        />
      </div>
    </div>
  );
}

/** As duas visões compartilham os dados e ações do mesmo pipeline. */
export function QuadroDoPipeline({
  responsaveis,
  pipeline,
  negocios,
  busca,
  visao,
  acoes,
  colunasRef,
  filtrosDoFunil = FILTROS_DO_FUNIL_INICIAIS,
  pipelines,
}: {
  pipeline: Pipeline;
  responsaveis: PipelinePerson[];
  negocios: Deal[];
  busca: string;
  /** Pipelines ativos, para os pop-ups da lista que escolhem o destino. */
  pipelines?: Pipeline[];
  /** Filtros do modal "Filtros do funil", aplicados por cima da busca. */
  filtrosDoFunil?: FiltrosDoFunil;
  visao: Visao;
  usuarioId: string | null;
  acoes: AcoesDoNegocio;
  colunasRef: RefObject<HTMLDivElement | null>;
}) {
  const hoje = hojeNoFuso();
  const [filtroCampo, setFiltroCampo] = useState({ pipelineId: pipeline.id, campoId: "", valor: "" });
  const filtroAtual = filtroCampo.pipelineId === pipeline.id ? filtroCampo : { pipelineId: pipeline.id, campoId: "", valor: "" };
  const camposFiltraveis = pipeline.processProfile?.key === "solar_commercial" ? [] : (pipeline.fields ?? []);
  const campoFiltrado = camposFiltraveis.find((campo) => campo.id === filtroAtual.campoId);

  // No Kanban entram os abertos filtrados pela busca; na Lista entram todos filtrados pela busca.
  // A mesma busca e os mesmos filtros valem para os arquivados, que a Lista busca à parte.
  const filtrar = useCallback(
    (lista: readonly Deal[]) => aplicarFiltrosDoFunil(aplicarFiltros(lista, { ...FILTROS_INICIAIS, busca, status: visao === "kanban" ? "open" : "todos" }, hoje, pipeline, responsaveis), filtrosDoFunil)
      .filter((negocio) => !campoFiltrado || campoCorrespondeAoFiltro(campoFiltrado, negocio.customFields?.[campoFiltrado.id], filtroAtual.valor, responsaveis)),
    [busca, visao, hoje, pipeline, responsaveis, campoFiltrado, filtroAtual.valor, filtrosDoFunil],
  );
  const visiveis = useMemo(() => filtrar(negocios), [negocios, filtrar]);

  const filtroDeCampo = visao === "kanban" && camposFiltraveis.length ? (
    <details className={campoStyles.filtros}><summary>Filtrar por dados de {pipeline.name}</summary><div className={campoStyles.grade}>
      <div className="ui-field"><label htmlFor="filtro-campo-pipeline">Campo</label><select id="filtro-campo-pipeline" className="ui-input" value={filtroAtual.campoId} onChange={(e) => setFiltroCampo({ pipelineId: pipeline.id, campoId: e.target.value, valor: "" })}><option value="">Todos os campos</option>{camposFiltraveis.map((campo) => <option key={campo.id} value={campo.id}>{campo.name}</option>)}</select></div>
      <TextField label="Valor do filtro" value={filtroAtual.valor} disabled={!campoFiltrado} placeholder={campoFiltrado?.type === "boolean" ? "Sim ou Não" : "Digite o valor exibido"} onChange={(e) => setFiltroCampo({ ...filtroAtual, valor: e.target.value })} />
    </div></details>
  ) : null;

  if (visao === "kanban") {
    return (
      <div className={estilos.quadro} style={{ "--cor": pipeline.color, gap: filtroDeCampo ? 16 : undefined } as CSSProperties}>
        {filtroDeCampo}
        <section className={estilos.area} data-painel-quadro="" aria-label={`Negócios do pipeline ${pipeline.name}`}>
          <KanbanDoPipeline
            responsaveis={responsaveis}
            pipeline={pipeline}
            negocios={visiveis}
            acoes={acoes}
            colunasRef={colunasRef}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="quadro-pipeline" style={{ "--cor": pipeline.color } as CSSProperties}>
      <section className="painel-quadro" aria-label={`Negócios do pipeline ${pipeline.name}`}>
        {visao === "lista" ? <ListaDeNegocios responsaveis={responsaveis} pipeline={pipeline} pipelines={pipelines} negocios={visiveis} todosOsNegocios={negocios} filtrar={filtrar} acoes={acoes} /> : null}
      </section>
    </div>
  );
}
