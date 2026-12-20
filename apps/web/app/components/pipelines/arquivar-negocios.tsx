"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Archive } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";

/**
 * A API ainda não arquiva negócio (o Deal não tem campo "arquivado" nem há endpoint).
 * Enquanto for `false` o pop-up abre com os dados reais e o botão fica desabilitado.
 */
const ARQUIVAR_DISPONIVEL = false;

/**
 * Pop-up "Arquivar negócios" (Figma 245:101715 desktop e 245:101800 mobile).
 * Vale para um ou vários negócios: a lista, o menu da linha e a barra de lote passam os seus.
 */
export function ArquivarNegocios({
  negocios,
  aoFechar,
}: {
  negocios: Deal[];
  pipeline: Pipeline;
  aoConcluir: (negocios: Deal[]) => void;
  aoFechar: () => void;
}) {
  const total = negocios.length;
  return (
    <PopupDeConfirmacao
      titulo={total === 1 ? "Arquivar 1 negócio?" : `Arquivar ${total} negócios?`}
      mensagem={total === 1 ? "Ele continuará disponível no filtro de arquivados." : "Eles continuarão disponíveis no filtro de arquivados."}
      tom="aviso"
      icone={Archive}
      rotuloDaAcao="Arquivar"
      rotuloDoVoltar="Cancelar"
      iconeDaAcao={Archive}
      acaoDesabilitada={!ARQUIVAR_DISPONIVEL}
      aoConfirmar={() => {
        // Quando houver endpoint: enviar o arquivamento e chamar `aoConcluir(negocios)`.
      }}
      aoVoltar={aoFechar}
    >
      <ListaDoPopup rotulo="Negócios a arquivar">
        {negocios.map((negocio) => <LinhaDoPopup key={negocio.id} titulo={negocio.title} apoio={negocio.owner.name} />)}
      </ListaDoPopup>
    </PopupDeConfirmacao>
  );
}
