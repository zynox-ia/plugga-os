"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Archive, ArrowRight, Calendar, CircleCheck, CircleX, Clock, Copy, Ellipsis, Eye, MessageSquarePlus, Pencil, RotateCcw, User, UserCheck } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { diasNaEtapa, estaParado, negocioConvertido, valorCurto } from "../../lib/negocios";
import { TONS_DE_ETIQUETA, tomDaEtiqueta } from "../../lib/pipelines";
import { formatarCampoDoPipeline } from "../../lib/campos-do-pipeline";
import { formatarDataHora, FUSO_HORARIO } from "../../lib/format";
import { proximoItemDoMenu } from "../../lib/navegacao-de-menu";

import type { AcoesDoNegocio } from "./quadro-do-pipeline";
import { SeletorBadgePrioridade } from "./seletor-badge-prioridade";
import styles from "./cartao-de-negocio.module.css";
import menuEstilos from "./menu-de-acoes.module.css";

/** Todos os ícones do menu: 18 px, traço 1.3 (Plugga/Menu de ações). */
const ICONE = { size: 18, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const formatoChegada = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: FUSO_HORARIO });
const STATUS_DO_LEAD = { open: "Em aberto", won: "Contrato assinado", lost: "Perdido" } as const;

export function MenuDoNegocio({
  negocio,
  acoes,
  aoVerLead,
  menuClassName = "",
  gatilhoClassName = "",
}: {
  negocio: Deal;
  pipeline: Pipeline;
  acoes: AcoesDoNegocio;
  aoVerLead?: () => void;
  /** Classe extra do menu aberto (a aparência do menu vem do módulo menu-de-acoes). */
  menuClassName?: string;
  /** Classe extra do botão ⋯ (cada tela dimensiona o gatilho). */
  gatilhoClassName?: string;
  /** Sem uso: a prioridade não está no menu do Figma. Mantida só até a lista parar de passá-la. */
  mostrarPrioridade?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<{ top: number; left: number; origem: string } | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      const alvo = evento.target as Node;
      if (!raiz.current?.contains(alvo) && !menu.current?.contains(alvo)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => {
      document.removeEventListener("mousedown", fora);
    };
  }, [aberto]);

  useLayoutEffect(() => {
    if (!aberto || !botao.current) return;
    const visibilidade = new IntersectionObserver(([entrada]) => {
      if (entrada && !entrada.isIntersecting) setAberto(false);
    });
    visibilidade.observe(botao.current);
    const posicionar = () => {
      if (!botao.current || !menu.current) return;
      const alvo = botao.current.getBoundingClientRect();
      if (alvo.bottom <= 0 || alvo.top >= window.innerHeight || alvo.right <= 0 || alvo.left >= window.innerWidth) {
        setAberto(false);
        return;
      }
      const { width, height } = menu.current.getBoundingClientRect();
      const abaixo = alvo.bottom + 4;
      const top = abaixo + height > window.innerHeight - 8 ? Math.max(8, alvo.top - 4 - height) : abaixo;
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, alvo.right - width));
      // O menu cresce a partir do botão: de cima quando abre abaixo, de baixo quando vira para cima.
      setPosicao({ top, left, origem: top === abaixo ? "top right" : "bottom right" });
    };
    posicionar();
    window.addEventListener("scroll", posicionar, true);
    window.addEventListener("resize", posicionar);
    return () => {
      visibilidade.disconnect();
      window.removeEventListener("scroll", posicionar, true);
      window.removeEventListener("resize", posicionar);
    };
  }, [aberto]);

  // O foco só entra depois de o menu ganhar posição: escondido ele não é focável.
  const posicionado = posicao !== null;
  useEffect(() => {
    if (aberto && posicionado) menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [aberto, posicionado]);

  const escolher = (acao: () => void) => () => {
    setAberto(false);
    // O pop-up que abre em seguida devolve o foco a quem o tinha: o botão, e não um item que some.
    botao.current?.focus({ preventScroll: true });
    acao();
  };

  // Quem só lê não tem o que escolher aqui: o cartão e o olho da lista já abrem a ficha.
  if (!acoes.pode.criar && !acoes.pode.editar && !acoes.pode.excluir) return null;

  return (
    <div
      className="menu-negocio"
      ref={raiz}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(evento) => {
        if (!aberto) return;
        if (evento.key === "Escape") {
          evento.preventDefault();
          evento.stopPropagation();
          setAberto(false);
          botao.current?.focus({ preventScroll: true });
          return;
        }
        // O menu vive no fim do body: o Tab volta ao botão e segue dali.
        if (evento.key === "Tab") {
          botao.current?.focus({ preventScroll: true });
          setAberto(false);
          return;
        }
        const opcoes = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
        const proximo = proximoItemDoMenu(evento.key, opcoes.indexOf(document.activeElement as HTMLButtonElement), opcoes.length);
        if (proximo >= 0) {
          evento.preventDefault();
          opcoes[proximo]?.focus({ preventScroll: true });
        }
      }}
    >
      <button
        ref={botao}
        type="button"
        className={`botao-icone cartao-negocio-menu-btn ${gatilhoClassName}`}
        aria-label={`Ações de ${negocio.lead.name}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={(e) => {
          e.stopPropagation();
          setPosicao(null);
          setAberto((a) => !a);
        }}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {aberto
        ? createPortal(
            <div
              ref={menu}
              className={`menu-negocio-lista ${menuEstilos.lista} ${menuClassName}`}
              role="menu"
              aria-label={`Ações de ${negocio.lead.name}`}
              style={posicao ? { top: posicao.top, left: posicao.left, "--plg-origem": posicao.origem } as CSSProperties : { visibility: "hidden" }}
            >
              {aoVerLead ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(aoVerLead)}>
                  <Eye {...ICONE} /> Ver detalhes
                </button>
              ) : null}
              {acoes.editarLead ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.editarLead?.(negocio))}>
                  <Pencil {...ICONE} /> Editar
                </button>
              ) : null}
              {acoes.registrarContato && negocio.status === "open" ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.registrarContato?.(negocio))}>
                  <MessageSquarePlus {...ICONE} /> Registrar contato
                </button>
              ) : null}
              {negocio.status === "open" && acoes.escolherEtapa ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.escolherEtapa?.(negocio))}>
                  <ArrowRight {...ICONE} /> Mover negócio
                </button>
              ) : null}
              {negocio.status === "open" && acoes.pode.editar ? (
                <button type="button" role="menuitem" className={`${menuEstilos.item} ${menuEstilos.itemSucesso}`} onClick={escolher(() => acoes.ganhar(negocio))}>
                  <CircleCheck {...ICONE} /> Marcar como ganho
                </button>
              ) : null}
              {negocio.status === "open" && !negocioConvertido(negocio) && acoes.converter ? (
                <button type="button" role="menuitem" className={menuEstilos.item} disabled={Boolean(acoes.convertendoId)} onClick={escolher(() => acoes.converter?.(negocio))}>
                  <UserCheck {...ICONE} /> {acoes.convertendoId === negocio.id ? "Convertendo…" : "Converter em cliente"}
                </button>
              ) : null}
              {negocio.status === "lost" && acoes.reabrir ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.reabrir?.(negocio))}>
                  <RotateCcw {...ICONE} /> Reabrir negócio
                </button>
              ) : null}
              {acoes.alterarResponsavel ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.alterarResponsavel?.(negocio))}>
                  <User {...ICONE} /> Alterar responsável
                </button>
              ) : null}
              {acoes.duplicar ? (
                <button type="button" role="menuitem" className={menuEstilos.item} onClick={escolher(() => acoes.duplicar?.(negocio))}>
                  <Copy {...ICONE} /> Duplicar negócio
                </button>
              ) : null}
              {/* Ações destrutivas: separadas e em vermelho, como o "Excluir" do Plugga/Menu de ações. */}
              {(negocio.status === "open" && acoes.pode.editar) || acoes.arquivar ? <span className={menuEstilos.divisor} role="separator" /> : null}
              {negocio.status === "open" && acoes.pode.editar ? (
                <button type="button" role="menuitem" className={`${menuEstilos.item} ${menuEstilos.itemPerigo}`} onClick={escolher(() => acoes.perder(negocio))}>
                  <CircleX {...ICONE} /> Marcar como perdido
                </button>
              ) : null}
              {acoes.arquivar ? (
                <button type="button" role="menuitem" className={`${menuEstilos.item} ${menuEstilos.itemPerigo}`} onClick={escolher(() => acoes.arquivar?.(negocio))}>
                  <Archive {...ICONE} /> Arquivar negócio
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** Cartão compacto: identificação, etiquetas e acompanhamento do atendimento. */
export function CartaoDeNegocio({
  negocio,
  pipeline,
  pessoas,
  acoes,
  arrastando,
  aoComecarArrasto,
  aoTerminarArrasto,
}: {
  negocio: Deal;
  pipeline: Pipeline;
  pessoas?: { id: string; name: string }[];
  acoes: AcoesDoNegocio;
  arrastando: boolean;
  aoComecarArrasto: (elemento: HTMLElement) => void;
  aoTerminarArrasto: () => void;
}) {

  const arrastou = useRef(false);
  const dias = diasNaEtapa(negocio);
  const parado = estaParado(negocio, pipeline);
  const camposDoCartao = (pipeline.fields ?? []).filter((campo) => {
    const valor = negocio.customFields?.[campo.id];
    return campo.showOnCard && valor !== null && valor !== undefined && valor !== "";
  });

  return (
    <>
      <article
        className={styles.cartao}
        data-arrastando={arrastando ? "true" : undefined}
        data-parado={parado ? "true" : undefined}
        aria-label={`Lead ${negocio.lead.name}`}
        draggable={acoes.pode.editar}
        onDragStart={(evento) => {
          arrastou.current = true;
          evento.dataTransfer.effectAllowed = "move";
          evento.dataTransfer.setData("text/plain", negocio.id);
          aoComecarArrasto(evento.currentTarget);
        }}
        onDragEnd={() => {
          setTimeout(() => { arrastou.current = false; }, 100);
          aoTerminarArrasto();
        }}
        onClick={(e) => {
          if (arrastou.current || (e.target as HTMLElement).closest("button")) return;
          acoes.abrirDetalhes(negocio);
        }}
      >
        <header className={styles.cabecalho}>
          <span className={styles.codigo} title={`Identificador abreviado. ID completo: ${negocio.id}`}>
            PLU-{String(negocio.number).padStart(4, "0")}
          </span>
          <div className={styles.acoesCabecalho}>
            <SeletorBadgePrioridade nome={negocio.lead.name} value={negocio.priority ?? ""} somenteLeitura={!acoes.pode.editar} onChange={(prioridade) => void acoes.definirPrioridade(negocio, prioridade || null)} />
            <MenuDoNegocio negocio={negocio} pipeline={pipeline} acoes={acoes} aoVerLead={() => acoes.abrirDetalhes(negocio)} gatilhoClassName={styles.menuBtn} />
          </div>
        </header>

        <div className={styles.identidade}>
          <h4 className={styles.nome}>
            <button type="button" aria-label={`Ver lead ${negocio.lead.name}`} onClick={() => acoes.abrirDetalhes(negocio)}>
              {negocio.lead.name}
            </button>
          </h4>
          <p className={styles.negocio} title={negocio.title}>
            <User size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" />
            <span>{negocio.title}</span>
          </p>
        </div>

        <div className={styles.metadados}>
          <span className={styles.chegada} title={`Chegada em ${formatarDataHora(negocio.createdAt)}`}>
            <Calendar size={13} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <time dateTime={negocio.createdAt}>{formatoChegada.format(new Date(negocio.createdAt))}</time>
          </span>
          {negocio.status === "open" && negocio.value !== null && Number(negocio.value) > 0 ? (
            <span className={styles.valor}>{valorCurto(Number(negocio.value))}</span>
          ) : (
            <span className={`${styles.selo} ${styles.seloStatus}`} data-status={negocio.status}>{STATUS_DO_LEAD[negocio.status]}</span>
          )}
        </div>

        {negocio.tags.length > 0 ? (
          <div className={styles.etiquetas}>
            {negocio.tags.map((tag) => {
              const tom = TONS_DE_ETIQUETA[tomDaEtiqueta(tag.color)];
              return (
                <span key={tag.id} className={styles.etiqueta} style={{ background: tom.fundo, color: tom.texto }}>
                  {tag.name}
                </span>
              );
            })}
          </div>
        ) : null}

        {camposDoCartao.length > 0 ? (
          <dl className={styles.campos} aria-label="Campos do pipeline">
            {camposDoCartao.map((campo) => (
              <div key={campo.id} className={styles.campo}>
                <dt>{campo.name}</dt>
                <dd>{formatarCampoDoPipeline(campo, negocio.customFields?.[campo.id], pessoas ?? [negocio.owner])}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <footer className={styles.rodape}>
          <div className={styles.responsavel} title={`Responsável: ${negocio.owner.name}`}>
            <span className={styles.avatar} aria-hidden="true">
              <User size={12} strokeWidth={1.2} absoluteStrokeWidth />
            </span>
            <span>{negocio.owner.name}</span>
          </div>
          <span className={`${styles.dias}${parado ? ` ${styles.parado}` : ""}`} title={parado ? "Parado além do prazo configurado nesta etapa" : "Tempo nesta etapa"}>
            <Clock size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" />
            {parado ? `Parado há ${dias}d` : `${dias}d na etapa`}
          </span>
        </footer>
      </article>
    </>
  );
}
