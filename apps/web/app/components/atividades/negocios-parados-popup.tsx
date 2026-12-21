"use client";

import { Clock, Plus } from "lucide-react";
import { useState } from "react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import type { NegocioParado } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/**
 * 10I · Negócios parados. "Criar atividades" em lote ainda não tem endpoint: ao confirmar, o pop-up avisa.
 */
export function NegociosParadosPopup({ negocios, carregando, erroDeCarga, aoVoltar }: { negocios: readonly NegocioParado[]; carregando: boolean; erroDeCarga: string | null; aoVoltar: () => void }) {
  const [indisponivel, setIndisponivel] = useState(false);
  const vazio = !carregando && !erroDeCarga && negocios.length === 0;
  return (
    <PopupDeConfirmacao tom="aviso" icone={Clock} titulo={vazio ? "Nenhum negócio parado" : carregando || erroDeCarga ? "Negócios parados" : `${negocios.length} ${negocios.length === 1 ? "negócio parado" : "negócios parados"}`}
      mensagem={vazio ? "Nenhum negócio aberto está há mais de 7 dias sem atividade." : <>Sem atividade há mais de 7 dias.<br />Agende um próximo passo para cada um.</>}
      rotuloDaAcao="Criar atividades" iconeDaAcao={Plus} aoConfirmar={() => setIndisponivel(true)} aoVoltar={aoVoltar} acaoDesabilitada={carregando || !!erroDeCarga || vazio}>
      {carregando ? <p className={estilos.semDadosNoPopup} role="status">Carregando negócios parados…</p> : erroDeCarga ? <p className={estilos.erroDoPopup} role="alert">{erroDeCarga}</p> : vazio ? null : (
      <ul className={estilos.parados} aria-label="Negócios parados" style={{ margin: 0, padding: "12px 14px", listStyle: "none" }}>
        {negocios.map((negocio) => (
          <li key={negocio.id} className={estilos.parado}>
            <strong>{negocio.titulo} · {negocio.etapa}</strong>
            <span>Parado há {negocio.dias} {negocio.dias === 1 ? "dia" : "dias"} · {negocio.responsavel}</span>
          </li>
        ))}
      </ul>)}
      {indisponivel ? <p className={estilos.erroDoPopup} role="alert">Não foi possível criar as atividades: a criação em lote ainda não está disponível.</p> : null}
    </PopupDeConfirmacao>
  );
}
