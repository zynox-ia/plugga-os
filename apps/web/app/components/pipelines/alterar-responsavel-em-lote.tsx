"use client";

import type { Deal, PipelinePerson } from "@plugga/shared";
import * as Select from "@radix-ui/react-select";
import { ArrowRight, Check, ChevronDown, User, Users } from "lucide-react";
import { useId, useState } from "react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import estilos from "./acoes-em-lote.module.css";

/**
 * Pop-up "Alterar responsável" da lista de negócios (Figma 245:101421 desktop e 245:101513 mobile).
 * Passa os negócios selecionados para um novo responsável pela ação em lote `owner` da API.
 */
export function AlterarResponsavelEmLote({
  negocios,
  responsaveis,
  responsavelInicial = "",
  aoConfirmar,
  aoVoltar,
}: {
  negocios: Deal[];
  responsaveis: PipelinePerson[];
  responsavelInicial?: string;
  /** Devolve `true` quando a API aceitou, para o pop-up fechar. */
  aoConfirmar: (responsavelId: string) => Promise<boolean>;
  aoVoltar: () => void;
}) {
  const [responsavelId, setResponsavelId] = useState(responsavelInicial);
  const [enviando, setEnviando] = useState(false);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const idDoCampo = useId();
  const total = negocios.length;
  const escolhido = responsaveis.find((pessoa) => pessoa.id === responsavelId);

  async function confirmar() {
    if (!responsavelId || enviando) return;
    setEnviando(true);
    const ok = await aoConfirmar(responsavelId);
    setEnviando(false);
    if (ok) aoVoltar();
  }

  return (
    <PopupDeConfirmacao
      titulo="Alterar responsável"
      mensagem={total === 1 ? <>O negócio selecionado passa <br />para o novo responsável.</> : <>Os {total} negócios selecionados passam <br />para o novo responsável.</>}
      tom="sucesso"
      icone={Users}
      rotuloDaAcao={enviando ? "Transferindo…" : "Transferir negócios"}
      iconeDaAcao={ArrowRight}
      rotuloDoVoltar="Cancelar"
      acaoDesabilitada={!responsavelId || enviando}
      aoConfirmar={confirmar}
      aoVoltar={aoVoltar}
    >
      <div ref={(elemento) => setDialogo(elemento?.closest("dialog") ?? null)} style={{ display: "contents" }}>
        <div className={estilos.lista} role="list" aria-label="Negócios selecionados">
          {negocios.map((negocio) => (
            <div key={negocio.id} className={estilos.linha} role="listitem">
              <strong title={negocio.title}>{negocio.title}</strong>
              <span>{negocio.owner.name}</span>
            </div>
          ))}
        </div>
        <div className={estilos.campo}>
          <span className={estilos.rotulo} id={`${idDoCampo}-rotulo`}>Novo responsável</span>
          <Select.Root value={responsavelId} onValueChange={setResponsavelId}>
            <Select.Trigger className={estilos.caixa} aria-labelledby={`${idDoCampo}-rotulo`}>
              <User size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span><Select.Value placeholder="Escolha o responsável">{escolhido?.name}</Select.Value></span>
              <Select.Icon asChild><ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal container={dialogo ?? undefined}>
              <Select.Content className={estilos.popover} position="popper" align="start" sideOffset={6} collisionPadding={8}>
                <Select.Viewport className={estilos.opcoes}>
                  {responsaveis.map((pessoa) => (
                    <Select.Item key={pessoa.id} value={pessoa.id} className={estilos.opcao}>
                      <Select.ItemText>{pessoa.name}</Select.ItemText>
                      <Select.ItemIndicator className={estilos.marca}><Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></Select.ItemIndicator>
                    </Select.Item>
                  ))}
                </Select.Viewport>
              </Select.Content>
            </Select.Portal>
          </Select.Root>
        </div>
      </div>
    </PopupDeConfirmacao>
  );
}
