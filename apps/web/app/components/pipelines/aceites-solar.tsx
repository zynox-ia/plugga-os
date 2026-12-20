"use client";

import type { LeadProposal } from "@plugga/shared";
import { CircleCheck, Check, Hash, Upload } from "lucide-react";
import { useState } from "react";

import { formatarBRL } from "../../lib/format";
import { hojeNoFuso } from "../../lib/negocios";
import { codigoProposta } from "../../lib/propostas-lead";
import { CampoSolar, DataSolar } from "./campos-solar";
import { AnexoSolar, GradeSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Aceites da proposta — Figma 245:118380 (desktop) / 245:118478 (mobile).
 * A API não registra aceite (cliente ou interno): "Registrar aceite" fica desabilitado e as linhas de aceite, sem dado, não aparecem.
 */
export function AceitesSolar({ proposta, cliente, aoFechar }: { proposta: LeadProposal; cliente: string; aoFechar: () => void }) {
  const [data, setData] = useState(hojeNoFuso());
  const [evidencia, setEvidencia] = useState<string | null>(null);
  const versao = String(proposta.version).padStart(2, "0");
  const codigo = codigoProposta(proposta);
  return (
    <ModalSolar titulo="Aceites da proposta" descricao={`Registre o aceite da versão ${versao}\nda proposta ${codigo}.`} icone={CircleCheck} aoFechar={aoFechar}
      rotuloDaAcao="Registrar aceite" iconeDaAcao={Check} acaoDesabilitada>
      <ListaSolar>
        <LinhaSolar titulo="Proposta vigente" detalhe={`${codigo} · v${proposta.version}`} selo={proposta.content.amount ? { texto: formatarBRL(proposta.content.amount) } : undefined} />
        <LinhaSolar titulo="Cliente" detalhe={cliente} />
      </ListaSolar>
      <GradeSolar>
        <CampoSolar rotulo="Versão" icone={Hash} valor={versao} somenteLeitura />
        <DataSolar rotulo="Data" valor={data} aoAlterar={setData} />
      </GradeSolar>
      <AnexoSolar titulo="Anexar evidência do aceite" detalhe={evidencia ?? `Confirmação referente à versão ${versao}`} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png"
        aoEscolher={([arquivo]) => setEvidencia(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
