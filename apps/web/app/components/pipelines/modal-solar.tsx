"use client";

import { Upload, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { Modal } from "../modal";
import estilos from "./modal-solar.module.css";

type Tom = "padrao" | "aviso";

/**
 * Casco dos pop-ups do processo Solar (Figma 245:116635 e irmãos): ícone de 60 px
 * metade para fora, título 20/24, descrição 14/19,6, "×" no canto, corpo e duas
 * ações — "Cancelar" rosado e a principal em degradê. No mobile a principal vai
 * em cima. Construído do zero sobre `Modal`; não depende do CSS global do Dialog.
 */
export function ModalSolar({
  titulo, descricao, icone: Icone, tom = "padrao", aoFechar, children,
  rotuloDaAcao, iconeDaAcao: IconeDaAcao, aoConfirmar, formulario, acaoDesabilitada = false, ocupado = false,
  rotuloSecundario = "Cancelar", aoSecundario, secundario = "rosa", semAcaoPrincipal = false, linkDaAcao, className, acessibilidade, mensagemFolgada = false,
}: {
  /** 12 px (e não 8) entre o título e a descrição, como no Possível duplicidade (Figma 318:259904). */
  mensagemFolgada?: boolean;
  titulo: string;
  descricao?: ReactNode;
  icone: LucideIcon;
  tom?: Tom;
  aoFechar: () => void;
  children?: ReactNode;
  rotuloDaAcao?: string;
  iconeDaAcao?: LucideIcon;
  /** Sem `formulario`, o botão principal chama isto. */
  aoConfirmar?: () => void;
  /** `id` do <form> dentro do corpo: o botão principal vira o envio dele. */
  formulario?: string;
  acaoDesabilitada?: boolean;
  ocupado?: boolean;
  rotuloSecundario?: string;
  /** Padrão: fecha. */
  aoSecundario?: () => void;
  secundario?: "rosa" | "branco";
  semAcaoPrincipal?: boolean;
  /** A ação principal vira um link (navega e chama `aoConfirmar`). */
  linkDaAcao?: string;
  className?: string;
  acessibilidade?: string;
}) {
  const idDaDescricao = useId();
  const miolo = useRef<HTMLDivElement>(null);
  const [maisAbaixo, setMaisAbaixo] = useState(false);
  const medir = useCallback(() => {
    const no = miolo.current;
    if (no) setMaisAbaixo(no.scrollTop + no.clientHeight < no.scrollHeight - 2);
  }, []);
  useEffect(() => {
    const no = miolo.current;
    if (!no) return;
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(no);
    for (const filho of Array.from(no.children)) observador.observe(filho);
    return () => observador.disconnect();
  }, [medir, children]);
  return (
    <Modal rotulo={acessibilidade ?? titulo} largura="estreita" className={`${estilos.modal}${className ? ` ${className}` : ""}`} saidaAnimada={false} aoFechar={aoFechar}>
      <div className={estilos.corpo} data-tom={tom} aria-describedby={descricao ? idDaDescricao : undefined}>
        <span className={estilos.icone} aria-hidden="true"><Icone size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={aoFechar}>
          <X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <div className={estilos.mensagem} data-folgada={mensagemFolgada || undefined}>
          <h2>{titulo}</h2>
          {descricao ? <p id={idDaDescricao}>{descricao}</p> : null}
        </div>
        {children ? <div ref={miolo} className={estilos.miolo} data-mais={maisAbaixo || undefined} onScroll={medir}>{children}</div> : null}
        <div className={estilos.acoes}>
          <button type="button" className={estilos.secundario} data-variacao={secundario} disabled={ocupado} onClick={aoSecundario ?? aoFechar}>{rotuloSecundario}</button>
          {semAcaoPrincipal ? null : linkDaAcao ? <Link href={linkDaAcao} className={estilos.principal} onClick={aoConfirmar}>
            {IconeDaAcao ? <IconeDaAcao size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
            {rotuloDaAcao}
          </Link> : <button type={formulario ? "submit" : "button"} form={formulario} className={estilos.principal} disabled={acaoDesabilitada || ocupado} onClick={formulario ? undefined : aoConfirmar}>
            {IconeDaAcao ? <IconeDaAcao size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
            {rotuloDaAcao}
          </button>}
        </div>
      </div>
    </Modal>
  );
}

type TomDoSelo = "verde" | "ambar" | "vermelho" | "neutro";

/** Plugga/Selo (191:25458): 10/16, raio 6, padding 1 6. */
export function SeloSolar({ tom = "verde", children }: { tom?: TomDoSelo; children: ReactNode }) {
  return <span className={estilos.selo} data-tom={tom}>{children}</span>;
}

/** Cartão de linhas do pop-up: fundo #F7FBFB, borda #CADCDB, raio 16, divisores entre linhas. */
export function ListaSolar({ children, rotulo, escolha = false }: { children: ReactNode; rotulo?: string; escolha?: boolean }) {
  return <div className={estilos.lista} role={escolha ? "radiogroup" : rotulo ? "group" : undefined} aria-label={rotulo}>{children}</div>;
}

export function LinhaSolar({ titulo, detalhe, selo, aoRemover, rotuloDoRemover, aoEscolher, marcada }: {
  titulo: string; detalhe?: string; selo?: { texto: string; tom?: TomDoSelo };
  aoRemover?: () => void; rotuloDoRemover?: string;
  /** Linha que é uma opção do grupo (radio): clicar escolhe. */
  aoEscolher?: () => void; marcada?: boolean;
}) {
  const conteudo = <>
    <div className={estilos.textoDaLinha}>
      <strong title={titulo}>{titulo}</strong>
      {detalhe ? <span title={detalhe}>{detalhe}</span> : null}
    </div>
    {selo ? <SeloSolar tom={selo.tom}>{selo.texto}</SeloSolar> : null}
  </>;
  if (aoEscolher) return <button type="button" role="radio" aria-checked={!!marcada} className={`${estilos.linha} ${estilos.linhaEscolha}`} onClick={aoEscolher}>{conteudo}</button>;
  return (
    <div className={estilos.linha} data-removivel={aoRemover ? "true" : undefined}>
      {conteudo}
      {aoRemover ? <button type="button" className={estilos.remover} aria-label={rotuloDoRemover ?? "Remover"} onClick={aoRemover}>
        <X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      </button> : null}
    </div>
  );
}

/** Zona de anexo tracejada (Figma "Anexar …"): ação 13/15,6 600 #007C5F e dica 12/14,4. */
export function AnexoSolar({ titulo, detalhe, icone: Icone, aceita, multiplo = false, desabilitado = false, aoEscolher }: {
  titulo: string; detalhe: string; icone: LucideIcon; aceita: string; multiplo?: boolean; desabilitado?: boolean;
  aoEscolher: (arquivos: File[]) => void;
}) {
  return (
    <label className={estilos.anexo} data-desabilitado={desabilitado || undefined}>
      <span className={estilos.anexoAcao}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{titulo}</span>
      <span className={estilos.anexoDetalhe}>{detalhe}</span>
      <input type="file" accept={aceita} multiple={multiplo} disabled={desabilitado} onChange={(evento) => {
        const arquivos = Array.from(evento.target.files ?? []);
        evento.target.value = "";
        if (arquivos.length) aoEscolher(arquivos);
      }} />
    </label>
  );
}

/** Zona de anexo grande (Figma 319:284457): círculo #007C5F de 44 px, título 15/18 600, detalhe e selo "Obrigatório". */
export function AnexoGrandeSolar({ titulo, detalhe, aceita, obrigatorio = false, arquivo, desabilitado = false, aoEscolher }: {
  titulo: string; detalhe: string; aceita: string; obrigatorio?: boolean; arquivo?: string | null; desabilitado?: boolean; aoEscolher: (arquivos: File[]) => void;
}) {
  return (
    <label className={estilos.anexoGrande} data-desabilitado={desabilitado || undefined}>
      <span className={estilos.anexoGrandeIcone} aria-hidden="true"><Upload size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <span className={estilos.anexoGrandeTitulo}>{titulo}</span>
      <span className={estilos.anexoDetalhe}>{arquivo ?? detalhe}</span>
      {obrigatorio && !arquivo ? <SeloSolar tom="vermelho">Obrigatório</SeloSolar> : null}
      <input type="file" accept={aceita} disabled={desabilitado} onChange={(evento) => {
        const arquivos = Array.from(evento.target.files ?? []);
        evento.target.value = "";
        if (arquivos.length) aoEscolher(arquivos);
      }} />
    </label>
  );
}

/** Zona tracejada que é um botão (ex.: "Assinatura de …"): mesma aparência do anexo. */
export function AcaoTracejadaSolar({ titulo, detalhe, icone: Icone, desabilitado = false, aoClicar }: {
  titulo: string; detalhe: string; icone: LucideIcon; desabilitado?: boolean; aoClicar: () => void;
}) {
  return (
    <button type="button" className={estilos.anexo} data-desabilitado={desabilitado || undefined} disabled={desabilitado} onClick={aoClicar}>
      <span className={estilos.anexoAcao}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.anexoTitulo}>{titulo}</span></span>
      <span className={estilos.anexoDetalhe}>{detalhe}</span>
    </button>
  );
}

/** Linha da lista cujo detalhe é um campo de texto (checklist da visita): o rótulo acessível é o título. */
export function LinhaEditavelSolar({ titulo, valor, aoAlterar, placeholder, selo, desabilitado = false, maxLength }: {
  titulo: string; valor: string; aoAlterar: (valor: string) => void; placeholder?: string;
  selo: { texto: string; tom?: TomDoSelo }; desabilitado?: boolean; maxLength?: number;
}) {
  return (
    <div className={estilos.linha}>
      <div className={estilos.textoDaLinha}>
        <strong>{titulo}</strong>
        <input className={estilos.detalheEditavel} aria-label={titulo} value={valor} placeholder={placeholder} maxLength={maxLength} disabled={desabilitado} autoComplete="off" onChange={(evento) => aoAlterar(evento.target.value)} />
      </div>
      <SeloSolar tom={selo.tom}>{selo.texto}</SeloSolar>
    </div>
  );
}

/** Aviso condicional de erro dentro do pop-up (vermelho só para erro). */
export function ErroSolar({ children }: { children: ReactNode }) {
  return <p className={estilos.erro} role="alert">{children}</p>;
}

/** Cartão de destaque em degradê (Figma 319:284092): rótulo 12, valor 32/38,4 600, divisor e detalhes com ícone 13/15,6. */
export function CartaoDeValorSolar({ rotulo, valor, detalhes }: { rotulo: string; valor: string; detalhes: { icone: LucideIcon; texto: string }[] }) {
  return (
    <div className={estilos.cartaoDeValor}>
      <span className={estilos.cartaoRotulo}>{rotulo}</span>
      <strong className={estilos.cartaoValor}>{valor}</strong>
      {detalhes.length ? <>
        <span className={estilos.cartaoDivisor} aria-hidden="true" />
        <ul className={estilos.cartaoDetalhes}>
          {detalhes.map(({ icone: Icone, texto }) => <li key={texto}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{texto}</li>)}
        </ul>
      </> : null}
    </div>
  );
}

/** Confete decorativo do "Negócio ganho": cai uma vez, ao redor do pop-up, sem capturar cliques. */
export function ConfeteSolar() {
  const pecas = Array.from({ length: 36 }, (_, i) => {
    const r = (n: number) => { const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
    return { x: Math.round((r(1) - 0.5) * 1300), atraso: Math.round(r(2) * 500), duracao: 1800 + Math.round(r(3) * 1400), giro: Math.round((r(4) - 0.5) * 720), cor: i % 6, formato: i % 3 };
  });
  return (
    <div className={estilos.confete} aria-hidden="true">
      {pecas.map((p, i) => <span key={i} data-cor={p.cor} data-formato={p.formato} style={{ "--x": `${p.x}px`, "--giro": `${p.giro}deg`, animationDelay: `${p.atraso}ms`, animationDuration: `${p.duracao}ms` } as CSSProperties} />)}
    </div>
  );
}

/** Aviso informativo condicional (não é erro): texto 13/18 em #596E6E. */
export function AvisoSolar({ children }: { children: ReactNode }) {
  return <p className={estilos.aviso} role="status">{children}</p>;
}

/** <form> que não cria caixa própria: os campos seguem no ritmo (gap 20) do corpo do pop-up. */
export function FormularioSolar({ id, aoEnviar, children }: { id: string; aoEnviar: () => void; children: ReactNode }) {
  return <form id={id} className={estilos.formulario} noValidate onSubmit={(evento) => { evento.preventDefault(); aoEnviar(); }}>{children}</form>;
}

/** Grade de dois campos lado a lado (gap 12). No mobile empilha; "par-final" mantém lado a lado do 3º campo em diante (Data|Horário). */
export function GradeSolar({ children, mobile = "empilhado" }: { children: ReactNode; mobile?: "empilhado" | "par-final" | "par" }) {
  return <div className={estilos.grade} data-mobile={mobile}>{children}</div>;
}
