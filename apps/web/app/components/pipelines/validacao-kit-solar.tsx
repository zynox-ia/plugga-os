"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { Check, Flag, History, MessageSquare, Package, Upload } from "lucide-react";
import { useState } from "react";

import { formatarNumero } from "../../lib/format";
import { tituloDoProjetoSolar } from "../../lib/projetos-solares-lead";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { AnexoSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

const detalheDoProjeto = (projeto: LeadSolarProject) => projeto.estimatedPowerKwp && Number(projeto.estimatedPowerKwp) > 0 ? `${formatarNumero(projeto.estimatedPowerKwp)} kWp` : undefined;

/**
 * Validação do kit — Figma 245:118096 (desktop) / 245:118188 (mobile).
 * Sem kit, fornecedor nem parecer na API: a lista traz só os projetos reais e "Confirmar kit" fica desabilitado.
 */
export function ValidacaoKitSolar({ projetos, aoReanalisar, aoFechar }: { projetos: LeadSolarProject[]; aoReanalisar: () => void; aoFechar: () => void }) {
  const [parecer, setParecer] = useState("");
  return (
    <ModalSolar titulo="Validação do kit" descricao={"Confira o kit do projeto\nantes de confirmar."} icone={Package} aoFechar={aoFechar}
      rotuloSecundario="Reanalisar" secundario="branco" aoSecundario={aoReanalisar} rotuloDaAcao="Confirmar kit" iconeDaAcao={Check} acaoDesabilitada>
      {projetos.length ? <ListaSolar>
        {projetos.map((projeto) => <LinhaSolar key={projeto.id} titulo={tituloDoProjetoSolar(projeto)} detalhe={detalheDoProjeto(projeto)} />)}
      </ListaSolar> : null}
      <CampoSolar rotulo="Parecer" icone={MessageSquare} valor={parecer} aoAlterar={setParecer} maxLength={2000} />
    </ModalSolar>
  );
}

const MOTIVOS = [{ value: "Divergência técnica", label: "Divergência técnica" }];

/**
 * Reanálise do kit — Figma 245:118247 (desktop) / 245:118330 (mobile).
 * Não há endpoint de reanálise: "Solicitar reanálise" fica desabilitado. O único motivo listado é o que o desenho mostra.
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
