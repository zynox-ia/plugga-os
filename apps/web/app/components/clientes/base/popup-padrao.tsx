"use client";

import { CircleAlert, CircleCheck, Trash2, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Modal } from "../../modal";
import estilos from "./popup-padrao.module.css";

type Tom = "perigo" | "sucesso" | "aviso";
const ICONE_DO_TOM: Record<Tom, LucideIcon> = { perigo: Trash2, sucesso: CircleCheck, aviso: CircleAlert };

export type RegistroDoPopup = { titulo: string; detalhe?: string; selo?: { texto: string; tom?: "ativo" | "inativo" } };

/**
 * Pop-up de confirmação do cliente (Figma 343:270594). Igual ao de `ui/popup-de-confirmacao`, mais:
 * lista de registros com selo (Cadastro encontrado), Voltar neutro fora do tom perigo e ação opcional
 * (sem ação, só o Voltar). `children` entra entre os registros e as ações (campo, aviso).
 */
export function PopupPadrao({ titulo, mensagem, tom = "perigo", icone, registros, rotuloDoVoltar = "Voltar", rotuloDaAcao, iconeDaAcao, aoConfirmar, aoVoltar, acaoDesabilitada = false, voltarEmPerigo = false, mensagemCompacta = false, children }: {
  titulo: string;
  mensagem: ReactNode;
  tom?: Tom;
  icone?: LucideIcon;
  registros?: RegistroDoPopup[];
  rotuloDoVoltar?: string;
  rotuloDaAcao?: string;
  iconeDaAcao?: LucideIcon;
  /** Recebe o clique: quem confirma algo sem volta usa `soNoPrimeiroClique`. */
  aoConfirmar?: (evento: { detail: number }) => void;
  aoVoltar: () => void;
  acaoDesabilitada?: boolean;
  /** Voltar rosado (vermelho) mesmo fora do tom perigo, como em "Inativar cliente" (Figma 330:319156). */
  voltarEmPerigo?: boolean;
  /** Título e texto a 8 px um do outro, como no "Pop-up de confirmação" (Figma 343:270594, 04F); por padrão, 12, como em "Cadastro encontrado" (328:314585). */
  mensagemCompacta?: boolean;
  children?: ReactNode;
}) {
  const Icone = icone ?? ICONE_DO_TOM[tom];
  const IconeDaAcao = iconeDaAcao ?? Icone;
  return <Modal rotulo={titulo} largura="estreita" className={estilos.popup} saidaAnimada={false} aoFechar={aoVoltar}>
    <div className={estilos.corpo} data-tom={tom} data-voltar={voltarEmPerigo ? "perigo" : undefined} data-mensagem={mensagemCompacta ? "compacta" : undefined}>
      <span className={estilos.icone} aria-hidden="true"><Icone size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={aoVoltar}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
      <div className={estilos.mensagem}><h2>{titulo}</h2><p>{mensagem}</p></div>
      {registros?.length ? <div className={estilos.registros}>{registros.map((registro) => <div key={registro.titulo} className={estilos.registro}>
        <div className={estilos.registroTexto}><strong>{registro.titulo}</strong>{registro.detalhe ? <span>{registro.detalhe}</span> : null}</div>
        {registro.selo ? <span className={estilos.selo} data-tom={registro.selo.tom}>{registro.selo.texto}</span> : null}
      </div>)}</div> : null}
      {children}
      <div className={estilos.acoes}>
        <button type="button" className={estilos.voltar} autoFocus onClick={aoVoltar}>{rotuloDoVoltar}</button>
        {rotuloDaAcao && aoConfirmar ? <button type="button" className={estilos.acao} disabled={acaoDesabilitada} onClick={aoConfirmar}><IconeDaAcao size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{rotuloDaAcao}</button> : null}
      </div>
    </div>
  </Modal>;
}
