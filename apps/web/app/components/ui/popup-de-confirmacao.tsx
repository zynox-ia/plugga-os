"use client";

import { CircleAlert, CircleCheck, Trash2, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Modal } from "../modal";
import estilos from "./popup-de-confirmacao.module.css";

type Tom = "perigo" | "sucesso" | "aviso";

const ICONE_DO_TOM: Record<Tom, LucideIcon> = { perigo: Trash2, sucesso: CircleCheck, aviso: CircleAlert };

/**
 * Plugga DS · CRM/Pop-up de confirmação (Figma 343:270594).
 * Perigo para excluir/cancelar, Sucesso para concluir, Aviso para decisões
 * reversíveis. Ícone de 60 px metade para fora; "Voltar" rosado ao lado da ação
 * no desktop e embaixo dela no mobile. Até dois botões e duas linhas de mensagem.
 */
export function PopupDeConfirmacao({
  titulo,
  mensagem,
  item,
  detalheDoItem,
  tom = "perigo",
  icone,
  rotuloDaAcao,
  rotuloDoVoltar = "Voltar",
  iconeDaAcao,
  aoConfirmar,
  aoVoltar,
  acaoDesabilitada = false,
  sobreFicha = false,
  children,
}: {
  titulo: string;
  mensagem: ReactNode;
  item?: string;
  detalheDoItem?: string;
  tom?: Tom;
  /** Troca o ícone padrão do tom (lixeira, check ou alerta). */
  icone?: LucideIcon;
  rotuloDaAcao: string;
  /** O texto do botão que só fecha o pop-up ("Voltar" por padrão; o Figma das Propostas usa "Cancelar"). */
  rotuloDoVoltar?: string;
  iconeDaAcao?: LucideIcon;
  aoConfirmar: () => void;
  aoVoltar: () => void;
  acaoDesabilitada?: boolean;
  /** Aberto por cima de outro modal (a ficha do lead): fundo mais escuro, como no Figma 03A. */
  sobreFicha?: boolean;
  /** Campo extra entre o item e as ações (ex.: o destino dos negócios ao excluir uma etapa). */
  children?: ReactNode;
}) {
  const Icone = icone ?? ICONE_DO_TOM[tom];
  const IconeDaAcao = iconeDaAcao ?? Icone;
  return (
    <Modal rotulo={titulo} largura="estreita" className={`${estilos.popup}${sobreFicha ? ` ${estilos.sobreFicha}` : ""}`} saidaAnimada={false} aoFechar={aoVoltar}>
      <div className={estilos.corpo} data-tom={tom}>
        <span className={estilos.icone} aria-hidden="true"><Icone size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={aoVoltar}>
          <X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
        <div className={estilos.mensagem}>
          <h2>{titulo}</h2>
          <p>{mensagem}</p>
        </div>
        {item ? (
          <div className={estilos.item}>
            <strong>{item}</strong>
            {detalheDoItem ? <span>{detalheDoItem}</span> : null}
          </div>
        ) : null}
        {children}
        <div className={estilos.acoes}>
          <button type="button" className={estilos.voltar} autoFocus onClick={aoVoltar}>{rotuloDoVoltar}</button>
          <button type="button" className={estilos.acao} disabled={acaoDesabilitada} onClick={aoConfirmar}>
            <IconeDaAcao size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            {rotuloDaAcao}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Campo no padrão do pop-up (rótulo + caixa), para o conteúdo extra de `PopupDeConfirmacao`. */
export function CampoDoPopup({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }) {
  return (
    <div className={estilos.campo}>
      <label htmlFor={id}>{rotulo}</label>
      {children}
    </div>
  );
}
