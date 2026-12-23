"use client";

import { Trigger } from "@radix-ui/react-select";
import { ChevronDown, User, X, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { FecharModal, Modal } from "../../modal";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./modal-padrao.module.css";

/** Classes do modal padrão para quem monta o próprio corpo (`import { estilosDoModal }`). */
export const estilosDoModal = estilos;

/**
 * Modal padrão do cliente (Figma "Modal · Novo cliente" 328:315506): cabeçalho com
 * ícone de 44 px, título, subtítulo e fechar; corpo rolável; rodapé de ações.
 * `cabecalho="grande"` é a variante dos filtros (título 24/29, fechar de 40 px).
 */
export function ModalPadrao({
  rotulo,
  titulo,
  subtitulo,
  noMobile,
  icone: Icone,
  larguraDoModal = 608,
  larguraNoMobile = 358,
  cabecalho = "normal",
  aoFechar,
  saidaAnimada = true,
  className = "",
  rodape,
  rodapeEntre = false,
  rodapeCheioNoMobile = false,
  rotuloDoFechar = "Fechar",
  onSubmit,
  children,
}: {
  /** Nome acessível do diálogo; por padrão, o título. */
  rotulo?: string;
  titulo: string;
  subtitulo?: string;
  /** Cabeçalho próprio do celular, quando o Figma o encurta; o nome acessível segue o do desktop. */
  noMobile?: { titulo: string; subtitulo: string };
  icone: LucideIcon;
  larguraDoModal?: number;
  larguraNoMobile?: number;
  cabecalho?: "normal" | "grande";
  aoFechar: () => void;
  saidaAnimada?: boolean;
  className?: string;
  rodape?: ReactNode;
  rodapeEntre?: boolean;
  /** No mobile o botão principal do rodapé ocupa a largura toda. */
  rodapeCheioNoMobile?: boolean;
  rotuloDoFechar?: string;
  /** Com `onSubmit`, corpo e rodapé ficam dentro de um `<form>`. */
  onSubmit?: ComponentProps<"form">["onSubmit"];
  children: ReactNode;
}) {
  const grande = cabecalho === "grande";
  const raiz = useRef<HTMLDivElement>(null);
  // A largura vive no <dialog>, que o Modal cria: a variável vai direto nele.
  useLayoutEffect(() => {
    const dialogo = raiz.current?.closest("dialog");
    dialogo?.style.setProperty("--largura-modal", `${larguraDoModal}px`);
    dialogo?.style.setProperty("--largura-modal-mobile", `${larguraNoMobile}px`);
  }, [larguraDoModal, larguraNoMobile]);
  const conteudo = (
    <>
      <div className={estilos.alca} aria-hidden="true" />
      <div className={`${estilos.cabecalho} ${grande ? estilos.cabecalhoGrande : ""}`}>
        <span className={estilos.icone} aria-hidden="true"><Icone size={grande ? 22 : 18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.titulos}>
          <h2 className={estilos.titulo}>{noMobile ? <><span className={estilos.soDesktop}>{titulo}</span><span className={estilos.soMobile}>{noMobile.titulo}</span></> : titulo}</h2>
          {noMobile ? <><p className={`${estilos.subtitulo} ${estilos.soDesktop}`}>{subtitulo}</p><p className={`${estilos.subtitulo} ${estilos.soMobile}`}>{noMobile.subtitulo}</p></> : subtitulo ? <p className={estilos.subtitulo}>{subtitulo}</p> : null}
        </div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label={rotuloDoFechar} onClick={fechar}>
          <X size={grande ? 18 : 16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>}</FecharModal>
      </div>
      <div className={estilos.corpo}>{children}</div>
      {rodape ? <div className={`${estilos.rodape} ${rodapeEntre ? estilos.rodapeEntre : ""} ${rodapeCheioNoMobile ? estilos.rodapeCheio : ""}`}>{rodape}</div> : null}
    </>
  );

  return (
    <Modal rotulo={rotulo ?? titulo} largura="media" className={`${estilos.dialogo} ${className}`} saidaAnimada={saidaAnimada} aoFechar={aoFechar}>
      <div ref={raiz} style={{ display: "contents" }}>
        {onSubmit ? <form noValidate onSubmit={onSubmit} style={{ display: "contents" }}>{conteudo}</form> : conteudo}
      </div>
    </Modal>
  );
}

/** Rótulo + caixa com ícone à esquerda; o filho é o `<input>` (use `estilosDoModal.entrada`). */
export function CampoPadrao({
  id,
  rotulo,
  icone: Icone,
  erro,
  children,
  className = "",
}: {
  id: string;
  rotulo: string;
  icone?: LucideIcon;
  erro?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`${estilos.campo} ${className}`}>
      <label htmlFor={id}>{rotulo}</label>
      <div className={estilos.caixa} data-erro={erro ? "true" : undefined}>
        {Icone ? <span className={estilos.caixaIcone} aria-hidden="true"><Icone size={20} strokeWidth={1.3} absoluteStrokeWidth /></span> : null}
        {children}
      </div>
      {erro ? <span className={estilos.erro} role="alert">{erro}</span> : null}
    </div>
  );
}

/** Campo de texto completo: `<CampoDeTexto id rotulo icone value onChange … />`. */
export function CampoDeTexto({
  id,
  rotulo,
  icone,
  erro,
  className,
  ...entrada
}: { id: string; rotulo: string; icone?: LucideIcon; erro?: string | null; className?: string } & Omit<ComponentProps<"input">, "id" | "className">) {
  return (
    <CampoPadrao id={id} rotulo={rotulo} icone={icone} erro={erro} className={className}>
      <input id={id} className={estilos.entrada} aria-invalid={erro ? true : undefined} {...entrada} />
    </CampoPadrao>
  );
}

export type OpcaoPadrao = { value: string; label: string; detalhe?: string; icone?: LucideIcon };

/**
 * Menu suspenso no padrão do modal (Radix Select). O menu abre dentro do `<dialog>`,
 * senão ficaria atrás dele. `pessoa` troca a caixa de 46 px pela de 52 px com avatar,
 * nome e e-mail (Responsável da equipe).
 */
export function CampoDeSelecao({
  id,
  rotulo,
  icone: Icone,
  opcoes,
  valor,
  aoMudar,
  placeholder = "Selecionar",
  pessoa = false,
  erro,
  desabilitado,
  className = "",
}: {
  id: string;
  rotulo: string;
  icone?: LucideIcon;
  opcoes: readonly OpcaoPadrao[];
  valor: string;
  aoMudar: (valor: string) => void;
  placeholder?: string;
  pessoa?: boolean;
  erro?: string | null;
  desabilitado?: boolean;
  className?: string;
}) {
  // O menu abre dentro do <dialog>: o elemento só existe depois da montagem.
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const selecionada = opcoes.find((opcao) => opcao.value === valor);
  const OpcaoIcone = selecionada?.icone ?? Icone;

  return (
    <div ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)} className={`${estilos.campo} ${className}`}>
      <label htmlFor={id}>{rotulo}</label>
      <Select value={valor} onValueChange={aoMudar} disabled={desabilitado}>
        <Trigger id={id} className={`${estilos.caixa} ${estilos.caixaSelecao} ${pessoa ? estilos.caixaPessoa : ""}`} data-erro={erro ? "true" : undefined} aria-invalid={erro ? true : undefined}>
          {pessoa ? <span className={estilos.avatarPessoa} aria-hidden="true"><User size={18} strokeWidth={1.3} absoluteStrokeWidth /></span> : null}
          {OpcaoIcone && !pessoa ? <span className={estilos.caixaIcone} aria-hidden="true"><OpcaoIcone size={20} strokeWidth={1.3} absoluteStrokeWidth /></span> : null}
          <span className={`${estilos.valor} ${selecionada ? "" : estilos.valorVazio}`}>
            {pessoa && selecionada ? <span className={estilos.opcaoPessoa}><strong>{selecionada.label}</strong>{selecionada.detalhe ? <small>{selecionada.detalhe}</small> : null}</span> : <SelectValue placeholder={placeholder} />}
          </span>
          <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={estilos.seta} aria-hidden="true" />
        </Trigger>
        <SelectContent className={estilos.menu} container={dialogo ?? undefined} align="start" aria-label={rotulo}
          onCloseAutoFocus={(evento) => {
            // Ao fechar, o foco volta ao campo — menos quando a pessoa já passou para outro: devolver ali tiraria o foco de quem está
            // digitando. Foco no que CONTÉM o campo (o corpo, o <dialog>, um bloco da janela: onde ele cai quando a opção some) é
            // foco perdido, e volta ao campo.
            const ativo = document.activeElement;
            const campo = document.getElementById(id);
            if (ativo && campo && !ativo.contains(campo) && !(evento.currentTarget as HTMLElement | null)?.contains(ativo)) evento.preventDefault();
          }}>
          {opcoes.map(({ icone: IconeDaOpcao = pessoa ? User : Icone, ...opcao }) => (
            <SelectItem key={opcao.value} value={opcao.value} textValue={opcao.label} className={estilos.opcao}
              icone={IconeDaOpcao ? <span className={estilos.opcaoIcone}><IconeDaOpcao size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span> : null}>
              {pessoa ? <span className={estilos.opcaoPessoa}><strong>{opcao.label}</strong>{opcao.detalhe ? <small>{opcao.detalhe}</small> : null}</span> : opcao.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {erro ? <span className={estilos.erro} role="alert">{erro}</span> : null}
    </div>
  );
}
