"use client";

import type { ClientContact, ClientDetail } from "@plugga/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { enviar, ROTULO_PAPEL } from "../../../lib/clientes";
import { PopupPadrao } from "../base/popup-padrao";
import estilos from "./perfil.module.css";

/** Pop-up "Remover contato" (Figma 330:326643 desktop · 330:327369 mobile). */
export function RemoverContatoPopup({ clienteId, contato, aoRemover, aoVoltar }: { clienteId: string; contato: ClientContact; aoRemover: (cliente: ClientDetail) => void; aoVoltar: () => void }) {
  const [removendo, setRemovendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const funcao = [contato.role ? ROTULO_PAPEL[contato.role] : null, contato.jobTitle].filter(Boolean).join(" · ");

  async function remover() {
    setRemovendo(true);
    setErro(null);
    const resposta = await enviar<ClientDetail>(`/api/clientes/${clienteId}/contatos/${contato.id}`, "DELETE");
    setRemovendo(false);
    if (resposta.ok) aoRemover(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  return (
    <PopupPadrao tom="perigo" icone={Trash2} titulo={`Remover ${contato.name}?`} mensagem={<>O contato sai da ficha do cliente.<br />O histórico continua registrado.</>}
      registros={[{ titulo: contato.name, detalhe: funcao || undefined }]} rotuloDoVoltar="Cancelar" rotuloDaAcao="Remover" iconeDaAcao={Trash2}
      acaoDesabilitada={removendo} aoConfirmar={() => void remover()} aoVoltar={aoVoltar}>
      {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
    </PopupPadrao>
  );
}
