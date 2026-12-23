"use client";

import { History, X, type LucideIcon, type LucideProps } from "lucide-react";
import { forwardRef } from "react";

import { linhasDoDesfazer } from "../../../lib/janelas-da-conciliacao";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import estilos from "./desfazer-popup.module.css";

/** O relógio com a seta para trás do 04F: o traço é #C24141 (o vermelho do ícone naquela tela), não o #B42318 do tom de perigo. */
const RelogioDoDesfazer: LucideIcon = forwardRef<SVGSVGElement, LucideProps>((props, ref) => <History ref={ref} {...props} color="#c24141" />);
RelogioDoDesfazer.displayName = "RelogioDoDesfazer";

/**
 * Desfazer conciliação (Figma 04F): o pop-up de confirmação no tom de perigo, sem campo de motivo ("Hotel Mar Verde, R$ 9.750,00. Os dois
 * lados voltam a ficar sem par."). `aoDesfazer` não leva argumento: quem desfaz, e diz `ocupado` e `erro`, é a tela.
 */
export function DesfazerConciliacaoPopup({ descricao, valor, valorCorrigido = false, ocupado, erro, aoVoltar, aoDesfazer }: {
  /** O que o lançamento ou a linha do extrato diz ("Hotel Mar Verde"). */
  descricao: string;
  /** O valor do par, como a API devolve ("9750.00"). */
  valor: string;
  /** O lançamento teve o valor corrigido: o aviso diz que ele fica. */
  valorCorrigido?: boolean | undefined;
  ocupado: boolean;
  erro?: string | null | undefined;
  aoVoltar: () => void;
  aoDesfazer: () => void;
}) {
  const { primeira, segunda } = linhasDoDesfazer(descricao, valor, valorCorrigido);
  // O Figma quebra a linha depois do valor, no desktop e no celular.
  return <PopupPadrao titulo="Desfazer conciliação?" mensagem={<>{primeira}<br />{segunda}</>} tom="perigo" icone={RelogioDoDesfazer} iconeDaAcao={X} mensagemCompacta
    rotuloDoVoltar="Voltar" rotuloDaAcao={ocupado ? "Desfazendo…" : "Desfazer"} acaoDesabilitada={ocupado}
    aoVoltar={() => { if (!ocupado) aoVoltar(); }} aoConfirmar={() => { if (!ocupado) aoDesfazer(); }}>
    {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
