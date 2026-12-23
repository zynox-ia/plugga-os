"use client";

import { Flag, ToggleLeft, User } from "lucide-react";
import { useState } from "react";

import { CampoDeSelecao } from "../base/modal-padrao";
import { PopupPadrao } from "../base/popup-padrao";

/** Motivos oferecidos no pop-up (Figma 330:319156 mostra só "Encerramento da relação"; a lista completa é pergunta de negócio). */
const MOTIVOS = [{ value: "Encerramento da relação", label: "Encerramento da relação" }] as const;

/** Pop-up "Inativar cliente" (Figma CRM / 05A · Clientes · Inativar cliente, 330:319156 desktop · 330:319424 mobile). */
export function InativarClientePopup({ nome, ocupado, aoConfirmar, aoVoltar }: { nome: string; ocupado: boolean; aoConfirmar: (motivo: string) => void; aoVoltar: () => void }) {
  const [motivo, setMotivo] = useState<string>(MOTIVOS[0].value);
  return (
    <PopupPadrao tom="aviso" icone={User} titulo={`Inativar ${nome}?`} mensagem="O histórico comercial continuará disponível na ficha do cliente."
      rotuloDoVoltar="Cancelar" voltarEmPerigo rotuloDaAcao="Inativar" iconeDaAcao={ToggleLeft} acaoDesabilitada={ocupado} aoConfirmar={() => aoConfirmar(motivo)} aoVoltar={aoVoltar}>
      <CampoDeSelecao id="inativar-cliente-motivo" rotulo="Motivo" icone={Flag} opcoes={MOTIVOS} valor={motivo} aoMudar={setMotivo} />
    </PopupPadrao>
  );
}
