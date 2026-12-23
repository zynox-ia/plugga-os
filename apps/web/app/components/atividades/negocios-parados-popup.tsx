"use client";

import type { CreateActivitiesBatchRequest } from "@plugga/shared";
import { Clock, Plus } from "lucide-react";
import { useState } from "react";

import type { ErroDoFormulario } from "../../lib/clientes";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { proximoDiaUtil, type NegocioParado } from "./agenda-de-atividades";
import estilos from "./modal-de-atividade.module.css";

/**
 * 10I · Negócios parados. "Criar atividades" agenda um próximo passo para cada um, no próximo dia útil,
 * para o dono do negócio. O pedido (requestId e horário) nasce com o pop-up: repetir o clique não duplica.
 */
export function NegociosParadosPopup({ podeCriar, negocios, carregando, erroDeCarga, salvando, erro, aoCriar, aoVoltar }: {
  podeCriar: boolean; negocios: readonly NegocioParado[]; carregando: boolean; erroDeCarga: string | null; salvando: boolean; erro: ErroDoFormulario | null;
  aoCriar: (dados: CreateActivitiesBatchRequest) => Promise<boolean>; aoVoltar: () => void;
}) {
  const [pedido] = useState(() => ({ requestId: crypto.randomUUID(), ...proximoDiaUtil(new Date()) }));
  async function criar() {
    const criadas = await aoCriar({ ...pedido, dealIds: negocios.map((negocio) => negocio.id), type: "task", title: "Próximo passo", notes: "", priority: "normal" });
    if (criadas) aoVoltar();
  }
  return (
    <PopupDeConfirmacao tom="aviso" icone={Clock} titulo={carregando || erroDeCarga ? "Negócios parados" : `${negocios.length} ${negocios.length === 1 ? "negócio parado" : "negócios parados"}`}
      mensagem={<>Sem atividade há mais de 7 dias.<br />Agende um próximo passo para cada um.</>}
      rotuloDaAcao={salvando ? "Criando…" : "Criar atividades"} iconeDaAcao={Plus} acaoDesabilitada={!podeCriar || salvando || negocios.length === 0}
      aoConfirmar={() => void criar()} aoVoltar={() => { if (!salvando) aoVoltar(); }}>
      {carregando ? <p className={estilos.semDadosNoPopup} role="status">Carregando negócios parados…</p> : erroDeCarga ? <p className={estilos.erroDoPopup} role="alert">{erroDeCarga}</p> : (
        <ul className={estilos.parados} aria-label="Negócios parados" style={{ margin: 0, padding: "12px 14px", listStyle: "none" }}>
          {negocios.map((negocio) => (
            <li key={negocio.id} className={estilos.parado}>
              <strong>{negocio.titulo} · {negocio.etapa}</strong>
              <span>Parado há {negocio.dias} {negocio.dias === 1 ? "dia" : "dias"} · {negocio.responsavel}</span>
            </li>
          ))}
        </ul>
      )}
      {erro ? <p className={estilos.erroDoPopup} role="alert">{erro.mensagem}</p> : null}
    </PopupDeConfirmacao>
  );
}
