"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Phone, Save, Target, Upload, MessageSquare } from "lucide-react";
import { useState } from "react";

import { FORMATOS_DOCUMENTO } from "../../lib/documentos-lead";
import { hojeNoFuso } from "../../lib/negocios";
import { CampoSolar, DataSolar, SelecaoSolar } from "./campos-solar";
import { AnexoSolar, GradeSolar, ModalSolar } from "./modal-solar";

const CANAIS = [
  { value: "phone", label: "Telefone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
  { value: "presencial", label: "Presencial" },
  { value: "outro", label: "Outro" },
];

const RESULTADOS = [
  { value: "attempted", label: "Tentativa" },
  { value: "connected", label: "Conectou" },
  { value: "proposal_sent", label: "Proposta enviada" },
  { value: "no_answer", label: "Sem resposta" },
  { value: "declined", label: "Recusou" },
  { value: "scheduled", label: "Agendado" },
];

/**
 * Registrar contato com o lead (Figma 245:101012 desktop, 245:101099 mobile): canal, data, resultado, resumo e
 * evidência. Os contatos de negócios ainda não têm endpoint (o registro existente é o da oportunidade antiga,
 * sem data nem evidência), então o botão fica desabilitado; `aoConcluir` é o ponto de ligação futuro.
 */
export function RegistrarContatoDoNegocio({ negocio, aoFechar }: {
  negocio: Deal;
  pipeline: Pipeline;
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const [canal, setCanal] = useState("phone");
  const [data, setData] = useState(hojeNoFuso());
  const [resultado, setResultado] = useState("");
  const [resumo, setResumo] = useState("");
  const [evidencia, setEvidencia] = useState<string | null>(null);

  return (
    <ModalSolar titulo="Registrar contato" descricao={<>Registre o resultado do contato<br />com {negocio.lead.name}.</>} icone={Phone}
      aoFechar={aoFechar} rotuloDaAcao="Salvar contato" iconeDaAcao={Save} acaoDesabilitada>
      <GradeSolar>
        <SelecaoSolar rotulo="Canal" icone={Phone} valor={canal} aoAlterar={setCanal} opcoes={CANAIS} />
        <DataSolar rotulo="Data" valor={data} aoAlterar={setData} max={hojeNoFuso()} />
      </GradeSolar>
      <SelecaoSolar rotulo="Resultado" icone={Target} valor={resultado || undefined} aoAlterar={setResultado} placeholder="Selecione o resultado" opcoes={RESULTADOS} />
      <CampoSolar rotulo="Resumo" icone={MessageSquare} valor={resumo} aoAlterar={setResumo} maxLength={1000} />
      <AnexoSolar titulo={evidencia ? "Substituir evidência" : "Anexar evidência do contato"} detalhe={evidencia ?? "Registro da conversa · PDF, JPG ou PNG"}
        icone={Upload} aceita={FORMATOS_DOCUMENTO} aoEscolher={([arquivo]) => { if (arquivo) setEvidencia(arquivo.name); }} />
    </ModalSolar>
  );
}
