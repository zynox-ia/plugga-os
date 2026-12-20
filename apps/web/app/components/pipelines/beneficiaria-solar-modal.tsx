"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { Activity, Hash, Paperclip, PlugZap, Upload, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { enviarDocumentoDoLead } from "../../lib/documentos-lead";
import { Button, Dialog, TextField } from "../ui";
import modalStyles from "./atendimento-inicial.module.css";
import styles from "./qualificacao-solar.module.css";

type Beneficiaria = LeadSolarProject["beneficiaryUcs"][number];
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
  const formulario = useRef<HTMLFormElement>(null);
  const pendente = useRef(false);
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
  return <><Dialog title="Adicionar beneficiária" description="Vincule uma unidade consumidora beneficiária ao projeto." icon={<PlugZap />} size="estreita" className={`${modalStyles.dialogo} ${styles.dialogo}`} saidaAnimada={false} onClose={pedirSaida}
    footer={<Button variant="primary" icon={<Paperclip />} disabled={enviando} onClick={() => formulario.current?.requestSubmit()}>Vincular unidade</Button>}>
    <form ref={formulario} className={styles.formulario} onSubmit={(evento) => {
      evento.preventDefault(); if (enviando) return;
      const problema = aoAdicionar({ id: crypto.randomUUID(), code, averageConsumptionKwh: consumo, ...(titular.trim() ? { holder: titular } : {}), ...(conta ? { energyBillDocumentId: conta.id } : {}) });
      if (problema) setErro(problema); else aoFechar();
    }}>
      {erro ? <p role="alert" className="aviso aviso--erro">{erro}</p> : null}
      <div className={styles.gradeBeneficiaria}>
        <TextField label="Unidade consumidora" leadingIcon={<Hash size={20} />} required value={code} onChange={(evento) => setCode(evento.target.value)} disabled={enviando} />
        <TextField label="Consumo médio" leadingIcon={<Activity size={20} />} required value={consumo} suffix="kWh/mês" onChange={(evento) => setConsumo(evento.target.value)} disabled={enviando} />
      </div>
      <TextField label="Titular" leadingIcon={<UserRound size={20} />} value={titular} maxLength={200} onChange={(evento) => setTitular(evento.target.value)} disabled={enviando} />
      <label className={modalStyles.upload}><Upload size={16} aria-hidden="true" /><strong>{enviando ? "Enviando fatura…" : "Anexar fatura da beneficiária"}</strong><span>{conta?.nome ?? "PDF, JPG ou PNG · até 25 MB"}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={enviando} onChange={(evento) => { const arquivo = evento.target.files?.[0]; evento.target.value = ""; if (arquivo) void anexar(arquivo); }} /></label>
    </form>
  </Dialog>{confirmarSaida ? <Dialog title="Descartar beneficiária?" description="Os dados não serão vinculados. A fatura enviada continuará nos documentos do lead." variant="danger" onClose={() => setConfirmarSaida(false)} cancelText="Continuar editando" cancelAutoFocus footer={<Button variant="danger" onClick={aoFechar}>Descartar e fechar</Button>}><p>Deseja sair sem vincular a unidade?</p></Dialog> : null}</>;
}
