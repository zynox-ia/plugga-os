"use client";

import type { Activity, CompleteActivityResponse, Deal, Pipeline } from "@plugga/shared";
import { MessageSquare, Phone, Save, Target, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { enviar } from "../../lib/clientes";
import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO } from "../../lib/documentos-lead";
import { hojeNoFuso } from "../../lib/negocios";
import { CampoSolar, DataSolar, SelecaoSolar } from "./campos-solar";
import { AnexoSolar, ErroSolar, GradeSolar, ModalSolar } from "./modal-solar";

/** O canal define o tipo da atividade: ligação ou reunião. */
const CANAIS = [
  { value: "telefone", label: "Telefone", tipo: "call" },
  { value: "whatsapp", label: "WhatsApp", tipo: "call" },
  { value: "presencial", label: "Presencial", tipo: "meeting" },
] as const;

const RESULTADOS = ["Cliente interessado", "Sem interesse", "Não atendido", "Retornar depois"].map((value) => ({ value, label: value }));

/**
 * Registrar contato com o lead (Figma 245:101012 desktop, 245:101099 mobile). Grava uma atividade concluída do
 * negócio (ligação ou reunião, conforme o canal) pela API de atividades: o resultado e o resumo vão no desfecho
 * e a evidência segue como documento do lead.
 */
export function RegistrarContatoDoNegocio({ negocio, aoConcluir, aoFechar }: {
  negocio: Deal;
  pipeline: Pipeline;
  aoConcluir: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const [canal, setCanal] = useState<string>("telefone");
  const [data, setData] = useState(hojeNoFuso());
  const [resultado, setResultado] = useState("");
  const [resumo, setResumo] = useState("");
  const [evidencia, setEvidencia] = useState<{ id: string; nome: string } | null>(null);
  const [enviandoEvidencia, setEnviandoEvidencia] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const criada = useRef<Activity | null>(null);

  async function anexar(arquivo: File) {
    setEnviandoEvidencia(true);
    setErro(null);
    try {
      const documento = await enviarDocumentoDoLead(negocio.id, arquivo, "outros");
      setEvidencia({ id: documento.id, nome: arquivo.name });
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível anexar a evidência.");
    } finally {
      setEnviandoEvidencia(false);
    }
  }

  async function salvar() {
    if (salvando || enviandoEvidencia) return;
    if (!resultado) return setErro("Escolha o resultado do contato.");
    if (!data) return setErro("Informe a data do contato.");
    const opcao = CANAIS.find((item) => item.value === canal) ?? CANAIS[0];
    setSalvando(true);
    setErro(null);
    if (!criada.current) {
      const instante = `${data}T12:00:00-04:00`;
      const criacao = await enviar<Activity>("/api/atividades", "POST", {
        requestId: requestId.current, target: { kind: "deal", dealId: negocio.id }, type: opcao.tipo, title: `Contato · ${opcao.label}`,
        notes: resumo.trim(), priority: "normal", ownerId: negocio.owner.id, startsAt: instante, dueAt: instante,
      });
      if (!criacao.ok) { setSalvando(false); return setErro(criacao.erro.mensagem); }
      criada.current = criacao.dados;
    }
    const atividade = criada.current;
    const conclusao = await enviar<CompleteActivityResponse>(`/api/atividades/${atividade.id}/conclusao`, "POST", {
      version: atividade.version, roundId: atividade.currentRound.id,
      outcome: { summary: resumo.trim() ? `${resultado}: ${resumo.trim()}` : resultado, documentIds: evidencia ? [evidencia.id] : [] },
    });
    setSalvando(false);
    if (!conclusao.ok) return setErro(conclusao.erro.mensagem);
    aoConcluir(negocio);
    aoFechar();
  }

  return (
    <ModalSolar titulo="Registrar contato" descricao={<>Registre o resultado do contato<br />com {negocio.lead.name}.</>} icone={Phone}
      aoFechar={aoFechar} rotuloDaAcao={salvando ? "Salvando…" : "Salvar contato"} iconeDaAcao={Save} aoConfirmar={() => void salvar()} acaoDesabilitada={enviandoEvidencia} ocupado={salvando}>
      <GradeSolar>
        <SelecaoSolar rotulo="Canal" icone={Phone} valor={canal} aoAlterar={setCanal} opcoes={CANAIS} desabilitado={salvando} />
        <DataSolar rotulo="Data" valor={data} aoAlterar={setData} max={hojeNoFuso()} desabilitado={salvando} />
      </GradeSolar>
      <SelecaoSolar rotulo="Resultado" icone={Target} valor={resultado || undefined} aoAlterar={setResultado} placeholder="Selecione o resultado" opcoes={RESULTADOS} desabilitado={salvando} />
      <CampoSolar rotulo="Resumo" icone={MessageSquare} valor={resumo} aoAlterar={setResumo} maxLength={1000} desabilitado={salvando} />
      <AnexoSolar titulo={enviandoEvidencia ? "Enviando evidência…" : evidencia ? "Substituir evidência" : "Anexar evidência do contato"} detalhe={evidencia?.nome ?? "Registro da conversa · PDF, JPG ou PNG"}
        icone={Upload} aceita={FORMATOS_DOCUMENTO} desabilitado={salvando || enviandoEvidencia} aoEscolher={([arquivo]) => { if (arquivo) void anexar(arquivo); }} />
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
    </ModalSolar>
  );
}
