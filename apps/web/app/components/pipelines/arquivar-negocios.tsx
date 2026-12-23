"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Archive } from "lucide-react";
import { useState } from "react";

import { arquivarNegocio } from "../../lib/negocios-arquivo";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { ErroDoPopup, LinhaDoPopup, ListaDoPopup } from "./campos-do-popup-em-lote";

/**
 * Pop-up "Arquivar negócios" (Figma 245:101715 desktop e 245:101800 mobile).
 * Vale para um ou vários negócios: a lista, o menu da linha e a barra de lote passam os seus.
 * Arquiva um a um (POST /leads/:id/arquivar); `aoConcluir` recebe os negócios já arquivados.
 */
export function ArquivarNegocios({
  negocios,
  aoConcluir,
  aoFechar,
}: {
  negocios: Deal[];
  pipeline: Pipeline;
  aoConcluir: (negocios: Deal[]) => void;
  aoFechar: () => void;
}) {
  const [pendentes, setPendentes] = useState(negocios);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const total = pendentes.length;

  async function confirmar() {
    if (enviando || total === 0) return;
    setEnviando(true);
    setErro(null);
    const feitos: Deal[] = [];
    let falha: string | null = null;
    for (const negocio of pendentes) {
      const resposta = await arquivarNegocio(negocio.id, negocio.version === undefined ? {} : { version: negocio.version });
      if (!resposta.ok) {
        falha = resposta.erro.mensagem;
        break;
      }
      feitos.push(resposta.dados);
    }
    setEnviando(false);
    if (feitos.length > 0) aoConcluir(feitos);
    if (falha === null) return aoFechar();
    // Os já arquivados saem da lista do pop-up; o que falhou continua para nova tentativa.
    const arquivados = new Set(feitos.map((negocio) => negocio.id));
    setPendentes((atuais) => atuais.filter((negocio) => !arquivados.has(negocio.id)));
    setErro(falha);
  }

  return (
    <PopupDeConfirmacao
      titulo={total === 1 ? "Arquivar 1 negócio?" : `Arquivar ${total} negócios?`}
      mensagem={total === 1 ? "Ele continuará disponível no filtro de arquivados." : "Eles continuarão disponíveis no filtro de arquivados."}
      tom="aviso"
      icone={Archive}
      rotuloDaAcao="Arquivar"
      rotuloDoVoltar="Cancelar"
      iconeDaAcao={Archive}
      acaoDesabilitada={enviando || total === 0}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
    >
      <ListaDoPopup rotulo="Negócios a arquivar">
        {pendentes.map((negocio) => <LinhaDoPopup key={negocio.id} titulo={negocio.title} apoio={negocio.owner.name} />)}
      </ListaDoPopup>
      <ErroDoPopup mensagem={erro} />
    </PopupDeConfirmacao>
  );
}
