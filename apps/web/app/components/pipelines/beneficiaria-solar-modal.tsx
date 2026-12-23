"use client";

import { lerNumeroDigitado, type LeadSolarProject } from "@plugga/shared";
import { Activity, Hash, Paperclip, PlugZap, Upload, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { enviarDocumentoDoLead } from "../../lib/documentos-lead";
import { CampoSolar } from "./campos-solar";
import { DescartarSolar } from "./descartar-solar";
import { AnexoSolar, ErroSolar, FormularioSolar, GradeSolar, ModalSolar } from "./modal-solar";

type Beneficiaria = LeadSolarProject["beneficiaryUcs"][number];

/** Adicionar beneficiária — Figma 245:116943 (desktop) / 245:117026 (mobile). */
export function BeneficiariaSolarModal({ negocioId, aoAdicionar, aoFechar }: {
  negocioId: string; aoAdicionar: (beneficiaria: Beneficiaria) => string | null; aoFechar: () => void;
}) {
  const [code, setCode] = useState("");
  const [consumo, setConsumo] = useState("");
  const [titular, setTitular] = useState("");
  const [conta, setConta] = useState<{ id: string; nome: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const pendente = useRef(false);
  const formulario = useId();
  const alterado = !!(code || consumo || titular || conta);
  useEffect(() => {
    if (!alterado && !enviando) return;
    const avisar = (evento: BeforeUnloadEvent) => { evento.preventDefault(); evento.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alterado, enviando]);
  function pedirSaida() { if (enviando) return; if (alterado) setConfirmarSaida(true); else aoFechar(); }
  async function anexar(arquivo: File) {
    if (pendente.current) return;
    pendente.current = true; setEnviando(true); setErro(null);
    try { const doc = await enviarDocumentoDoLead(negocioId, arquivo, "conta_de_energia"); setConta({ id: doc.id, nome: arquivo.name }); }
    catch (falha) { setErro(falha instanceof Error ? falha.message : "Não foi possível anexar a fatura."); }
    finally { pendente.current = false; setEnviando(false); }
  }
  function vincular() {
    if (enviando) return;
    const problema = aoAdicionar({ id: crypto.randomUUID(), code, averageConsumptionKwh: lerNumeroDigitado(consumo), ...(titular.trim() ? { holder: titular } : {}), ...(conta ? { energyBillDocumentId: conta.id } : {}) });
    if (problema) setErro(problema); else aoFechar();
  }
  return <>
    <ModalSolar titulo="Adicionar beneficiária" descricao={"Vincule uma unidade consumidora\nbeneficiária ao projeto."} icone={PlugZap} aoFechar={pedirSaida}
      formulario={formulario} rotuloDaAcao="Vincular unidade" iconeDaAcao={Paperclip} acaoDesabilitada={enviando}>
      <FormularioSolar id={formulario} aoEnviar={vincular}>
        {erro ? <ErroSolar>{erro}</ErroSolar> : null}
        <GradeSolar>
          <CampoSolar rotulo="Unidade consumidora" icone={Hash} valor={code} aoAlterar={setCode} desabilitado={enviando} />
          <CampoSolar rotulo="Consumo médio" icone={Activity} sufixo="kWh/mês" inputMode="decimal" valor={consumo} aoAlterar={setConsumo} desabilitado={enviando} />
        </GradeSolar>
        <CampoSolar rotulo="Titular" icone={UserRound} valor={titular} aoAlterar={setTitular} maxLength={200} desabilitado={enviando} />
        <AnexoSolar titulo={enviando ? "Enviando fatura…" : "Anexar fatura da beneficiária"} detalhe={conta?.nome ?? "PDF, JPG ou PNG · até 25 MB"} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png" desabilitado={enviando}
          aoEscolher={([arquivo]) => { if (arquivo) void anexar(arquivo); }} />
      </FormularioSolar>
    </ModalSolar>
    {confirmarSaida ? <DescartarSolar titulo="Descartar beneficiária?" mensagem="Os dados não serão vinculados. A fatura enviada continuará nos documentos do lead." aoDescartar={aoFechar} aoVoltar={() => setConfirmarSaida(false)} /> : null}
  </>;
}
