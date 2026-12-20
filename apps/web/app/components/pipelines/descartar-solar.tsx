"use client";

import { Trash2 } from "lucide-react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";

/** Confirmação de descarte dos pop-ups Solar: usa o Pop-up de confirmação aprovado (343:270594). */
export function DescartarSolar({ titulo, mensagem, aoDescartar, aoVoltar }: { titulo: string; mensagem: string; aoDescartar: () => void; aoVoltar: () => void }) {
  return <PopupDeConfirmacao titulo={titulo} mensagem={mensagem} tom="perigo" icone={Trash2} rotuloDaAcao="Descartar e fechar" aoConfirmar={aoDescartar} aoVoltar={aoVoltar} />;
}
