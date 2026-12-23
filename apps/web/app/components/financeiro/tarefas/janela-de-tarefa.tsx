"use client";

import { X, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";

import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FecharModal, Modal } from "../../modal";
import estilos from "./janela-de-tarefa.module.css";

/** `andamento` (já enviada, aguardando) e `cancelada` são dos Lançamentos; as Tarefas usam os três primeiros. */
export type SeloDaJanela = { rotulo: string; tom: "pendente" | "atrasada" | "concluida" | "andamento" | "cancelada" | "aprovar" };

const CLASSE_DO_SELO = { pendente: estilos.seloPendente, atrasada: estilos.seloAtrasada, concluida: estilos.seloConcluida, andamento: estilos.seloAndamento, cancelada: estilos.seloCancelada, aprovar: estilos.seloAprovar } as const;

function Selo({ selo, lugar }: { selo: SeloDaJanela; lugar: "cabecalho" | "corpo" }) {
  return <span className={`${estilos.selo} ${CLASSE_DO_SELO[selo.tom]} ${lugar === "cabecalho" ? estilos.seloNoCabecalho : estilos.seloNoCorpo}`}><i aria-hidden="true" />{selo.rotulo}</span>;
}

/**
 * Casca das janelas de Tarefas do Financeiro que o `ModalPadrao` não cobre (Figma 01I e 01K): o mesmo cabeçalho e as mesmas
 * classes dele, mais o selo da situação (no cabeçalho no desktop, no topo do corpo no celular), o título que quebra em duas linhas
 * no celular e os recuos de corpo e rodapé do desenho, que são menores que os do padrão.
 * `variante="formulario"` é o recuo da janela com campos (Figma 01J).
 */
export function JanelaDeTarefa({ titulo, subtitulo, subtituloNoCelular, icone: Icone, iconeEmPerigo = false, largura, selo, variante = "leitura", saidaAnimada = true, aoFechar, onSubmit, corpo, rodape }: {
  titulo: string;
  subtitulo: string;
  /** Quando o celular mostra outro subtítulo (mais curto) que o desktop (Figma 02I). */
  subtituloNoCelular?: string;
  icone: LucideIcon;
  /** Ícone vermelho (a despesa, saída de dinheiro: Figma 02D); por padrão, verde. */
  iconeEmPerigo?: boolean;
  largura: number;
  selo?: SeloDaJanela;
  /** `detalhes` é a janela de detalhes dos Lançamentos (Figma 02D e 02I): corpo a 14 px e rodapé de 16 px de recuo. */
  variante?: "leitura" | "formulario" | "detalhes";
  saidaAnimada?: boolean;
  aoFechar: () => void;
  /** Com `onSubmit`, corpo e rodapé ficam dentro de um `<form>`. */
  onSubmit?: ComponentProps<"form">["onSubmit"];
  corpo: ReactNode;
  rodape: ReactNode;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  // A largura vive no <dialog>, que o Modal cria: a variável vai direto nele (como no ModalPadrao).
  useLayoutEffect(() => {
    const dialogo = raiz.current?.closest("dialog");
    dialogo?.style.setProperty("--largura-modal", `${largura}px`);
    dialogo?.style.setProperty("--largura-modal-mobile", "358px");
  }, [largura]);
  const formulario = variante === "formulario";
  const detalhes = variante === "detalhes";
  const conteudo = (
    <>
      <div className={m.alca} aria-hidden="true" />
      <div className={m.cabecalho}>
        <span className={`${m.icone} ${iconeEmPerigo ? estilos.iconePerigo : ""}`} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={m.titulos}>
          <h2 className={`${m.titulo} ${estilos.titulo}`}>{titulo}</h2>
          <p className={`${m.subtitulo} ${subtituloNoCelular ? estilos.subtituloDoDesktop : ""}`}>{subtitulo}</p>
          {subtituloNoCelular ? <p className={`${m.subtitulo} ${estilos.subtituloDoCelular}`}>{subtituloNoCelular}</p> : null}
        </div>
        {selo ? <Selo selo={selo} lugar="cabecalho" /> : null}
        <FecharModal>{(fechar) => <button type="button" className={m.fechar} aria-label="Fechar" onClick={fechar}>
          <X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>}</FecharModal>
      </div>
      <div className={`${estilos.corpo} ${formulario ? estilos.corpoFormulario : ""} ${detalhes ? estilos.corpoDetalhes : ""}`}>
        {selo ? <Selo selo={selo} lugar="corpo" /> : null}
        {corpo}
      </div>
      <div className={`${estilos.rodape} ${formulario ? estilos.rodapeFormulario : ""} ${detalhes ? estilos.rodapeDetalhes : ""}`}>{rodape}</div>
    </>
  );
  return (
    <Modal rotulo={titulo} largura="media" className={`${m.dialogo} ${estilos.janela}`} saidaAnimada={saidaAnimada} aoFechar={aoFechar}>
      <div ref={raiz} style={{ display: "contents" }}>
        {onSubmit ? <form noValidate onSubmit={onSubmit} style={{ display: "contents" }}>{conteudo}</form> : conteudo}
      </div>
    </Modal>
  );
}

/** A faixa clara do topo (Figma "Prazo"): rótulo pequeno, o valor grande em Zalando e, ao lado, duas linhas de apoio. */
export function FaixaDaJanela({ rotulo, destaque, lado }: { rotulo: string; destaque: ReactNode; lado?: ReactNode }) {
  return (
    <div className={estilos.faixa}>
      <div className={estilos.faixaTexto}>
        <span className={estilos.faixaRotulo}>{rotulo}</span>
        <p className={estilos.faixaDestaque}>{destaque}</p>
      </div>
      {lado ? <div className={estilos.faixaLado}>{lado}</div> : null}
    </div>
  );
}

/** A lista de dados (Figma "Dados"): ícone e rótulo à esquerda, valor à direita, uma linha fina entre as linhas. */
export function ListaDeDados({ children }: { children: ReactNode }) {
  return <dl className={estilos.dados}>{children}</dl>;
}

export function LinhaDeDados({ icone: Icone, rotulo, normal = false, children }: { icone: LucideIcon; rotulo: string; /** Valor em peso 400 (texto livre); por padrão 600. */ normal?: boolean; children: ReactNode }) {
  return (
    <div className={estilos.linha}>
      <dt className={estilos.linhaRotulo}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}</dt>
      <dd className={`${estilos.linhaValor} ${normal ? estilos.linhaValorNormal : ""}`}>{children}</dd>
    </div>
  );
}

export const estilosDaJanela = estilos;
