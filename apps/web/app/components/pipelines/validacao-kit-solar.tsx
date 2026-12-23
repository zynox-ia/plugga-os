"use client";

import { Check, Flag, History, MessageSquare, Package, Upload } from "lucide-react";
import { useState } from "react";

import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { AnexoSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Validação do kit — Figma 245:118096 (desktop) / 245:118188 (mobile).
 * Cotação vencedora, módulos e inversor não existem na API: só a potência (kWp) do projeto aparece.
 * "Confirmar kit" não tem endpoint e fica desabilitado.
 */
export function ValidacaoKitSolar({ kwp, aoReanalisar, aoFechar }: { kwp: string | null; aoReanalisar: () => void; aoFechar: () => void }) {
  const [parecer, setParecer] = useState("");
  return (
    <ModalSolar titulo="Validação do kit" descricao={"Confira o kit da cotação vencedora\nantes de confirmar."} icone={Package} aoFechar={aoFechar}
      rotuloSecundario="Reanalisar" secundario="branco" aoSecundario={aoReanalisar} rotuloDaAcao="Confirmar kit" iconeDaAcao={Check} acaoDesabilitada>
      {kwp ? <ListaSolar><LinhaSolar titulo={`Kit de ${kwp} kWp`} /></ListaSolar> : null}
      <CampoSolar rotulo="Parecer" icone={MessageSquare} valor={parecer} aoAlterar={setParecer} maxLength={2000} />
    </ModalSolar>
  );
}

const MOTIVOS = [{ value: "Divergência técnica", label: "Divergência técnica" }];

/**
 * Reanálise do kit — Figma 245:118247 (desktop) / 245:118330 (mobile).
 * Sem endpoint de reanálise: "Solicitar reanálise" fica desabilitado.
 */
export function ReanaliseKitSolar({ aoFechar }: { aoFechar: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [observacao, setObservacao] = useState("");
  const [evidencia, setEvidencia] = useState<string | null>(null);
  return (
    <ModalSolar titulo="Reanálise do kit" descricao={"A compra fica bloqueada até\na confirmação do kit."} icone={History} tom="aviso" aoFechar={aoFechar}
      rotuloDaAcao="Solicitar reanálise" iconeDaAcao={History} acaoDesabilitada>
      <SelecaoSolar rotulo="Motivo" icone={Flag} valor={motivo} aoAlterar={setMotivo} opcoes={MOTIVOS} />
      <CampoSolar rotulo="Observação" icone={MessageSquare} valor={observacao} aoAlterar={setObservacao} maxLength={2000} />
      <AnexoSolar titulo="Anexar evidência" detalhe={evidencia ?? "Ficha técnica para conferência"} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png"
        aoEscolher={([arquivo]) => setEvidencia(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
