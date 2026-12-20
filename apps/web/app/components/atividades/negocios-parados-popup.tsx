"use client";

import { Clock, Plus } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import type { NegocioParado } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/**
 * 10I · Negócios parados. "Criar atividades" em lote não tem endpoint: a ação fica desabilitada.
 */
export function NegociosParadosPopup({ negocios, aoVoltar }: { negocios: readonly NegocioParado[]; aoVoltar: () => void }) {
  return (
    <PopupDeConfirmacao tom="aviso" icone={Clock} titulo={`${negocios.length} ${negocios.length === 1 ? "negócio parado" : "negócios parados"}`}
      mensagem={<>Sem atividade há mais de 7 dias.<br />Agende um próximo passo para cada um.</>}
      rotuloDaAcao="Criar atividades" iconeDaAcao={Plus} acaoDesabilitada aoConfirmar={() => undefined} aoVoltar={aoVoltar}>
      <ul className={estilos.parados} aria-label="Negócios parados" style={{ margin: 0, padding: "12px 14px", listStyle: "none" }}>
        {negocios.map((negocio) => (
          <li key={negocio.id} className={estilos.parado}>
            <strong>{negocio.titulo} · {negocio.etapa}</strong>
            <span>Parado há {negocio.dias} {negocio.dias === 1 ? "dia" : "dias"} · {negocio.responsavel}</span>
          </li>
        ))}
      </ul>
    </PopupDeConfirmacao>
  );
}
