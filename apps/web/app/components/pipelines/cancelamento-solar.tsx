"use client";

import { Check, CircleAlert, Mail, MessageSquare } from "lucide-react";
import { useState } from "react";

import { hojeNoFuso } from "../../lib/negocios";
import { CampoSolar, DataSolar, SelecaoSolar } from "./campos-solar";
import { AnexoGrandeSolar, GradeSolar, ModalSolar } from "./modal-solar";

const CANAIS = [{ value: "email", label: "E-mail" }];

/**
 * Cancelamento após aceite — Figma 245:143260 (desktop) / 245:143346 (mobile).
 * Não existe ocorrência pós-ganho na API: "Registrar ocorrência" fica desabilitado.
 */
export function CancelamentoAposAceiteSolar({ aoFechar }: { aoFechar: () => void }) {
  const [data, setData] = useState(hojeNoFuso());
  const [canal, setCanal] = useState("");
  const [motivo, setMotivo] = useState("");
  const [evidencia, setEvidencia] = useState<string | null>(null);
  return (
    <ModalSolar titulo="Cancelamento após aceite" descricao={"O negócio continuará ganho. Registre\na comunicação recebida após o aceite."} icone={CircleAlert} tom="aviso" aoFechar={aoFechar}
      rotuloDaAcao="Registrar ocorrência" iconeDaAcao={Check} acaoDesabilitada>
      <GradeSolar mobile="par">
        <DataSolar rotulo="Data" valor={data} aoAlterar={setData} />
        <SelecaoSolar rotulo="Canal" icone={Mail} valor={canal} aoAlterar={setCanal} opcoes={CANAIS} />
      </GradeSolar>
      <CampoSolar rotulo="Motivo" icone={MessageSquare} valor={motivo} aoAlterar={setMotivo} maxLength={2000} />
      <AnexoGrandeSolar titulo="Anexar evidência do cancelamento" detalhe="Registro recebido · PDF, JPG ou PNG" aceita=".pdf,.jpg,.jpeg,.png" obrigatorio arquivo={evidencia}
        aoEscolher={([arquivo]) => setEvidencia(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
