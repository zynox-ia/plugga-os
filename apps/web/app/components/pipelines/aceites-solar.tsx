"use client";

import type { LeadProposal } from "@plugga/shared";
import { Check, CircleCheck, Hash, Upload } from "lucide-react";
import { useState } from "react";

import { hojeNoFuso } from "../../lib/negocios";
import { codigoProposta } from "../../lib/propostas-lead";
import { CampoSolar, DataSolar } from "./campos-solar";
import { AnexoSolar, GradeSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Aceites da proposta — Figma 245:118380 (desktop) / 245:118478 (mobile).
 * Proposta, cliente e responsável vêm do negócio. A API não registra aceite (nem a situação de cada um):
 * os selos de situação ficam de fora e "Registrar aceite" fica desabilitado.
 */
export function AceitesSolar({ proposta, cliente, responsavel, aoFechar }: { proposta: LeadProposal; cliente: string; responsavel: string; aoFechar: () => void }) {
  const [data, setData] = useState(hojeNoFuso());
  const [evidencia, setEvidencia] = useState<string | null>(null);
  const valor = Number(proposta.content.amount);
  const total = Number.isFinite(valor) && valor > 0 ? `R$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}` : null;
  const versao = String(proposta.version).padStart(2, "0");
  const codigo = codigoProposta(proposta);
  return (
    <ModalSolar titulo="Aceites da proposta" descricao={`Registre o aceite da versão ${versao}\nda proposta ${codigo}.`} icone={CircleCheck} aoFechar={aoFechar}
      rotuloDaAcao="Registrar aceite" iconeDaAcao={Check} acaoDesabilitada>
      <ListaSolar>
        <LinhaSolar titulo="Proposta vigente" detalhe={`${codigo} · v${proposta.version}`} selo={total ? { texto: total } : undefined} />
        <LinhaSolar titulo="Cliente" detalhe={cliente} />
        <LinhaSolar titulo="Aceite interno" detalhe={responsavel} />
      </ListaSolar>
      <GradeSolar mobile="par">
        <CampoSolar rotulo="Versão" icone={Hash} valor={versao} somenteLeitura />
        <DataSolar rotulo="Data" valor={data} aoAlterar={setData} />
      </GradeSolar>
      <AnexoSolar titulo="Anexar evidência do aceite" detalhe={evidencia ?? `Confirmação referente à versão ${versao}`} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png"
        aoEscolher={([arquivo]) => setEvidencia(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
