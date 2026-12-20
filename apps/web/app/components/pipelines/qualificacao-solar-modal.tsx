"use client";

import { Activity, Check, Hash, House, LayoutDashboard, Plus, SolarPanel, Upload, X, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { enviarDocumentoDoLead } from "../../lib/documentos-lead";
import { rascunhoProjetoSolarVazio, ROTULO_INSTALACAO_SOLAR, ROTULO_TELHADO_SOLAR, validarRascunhoProjetoSolar, type RascunhoProjetoSolar } from "../../lib/projetos-solares-lead";
import { validarQualificacaoSolar } from "../../lib/qualificacao-solar";
import { Button, Dialog, SelectField, TextField } from "../ui";
import modalStyles from "./atendimento-inicial.module.css";
import styles from "./qualificacao-solar.module.css";
import { BeneficiariaSolarModal } from "./beneficiaria-solar-modal";

export function QualificacaoSolarModal({ negocioId, salvando, erro, aoSalvar, aoAlterarRascunho, aoFechar }: {
  negocioId: string; salvando: boolean; erro: string | null;
  aoSalvar: (dados: RascunhoProjetoSolar) => Promise<boolean>; aoAlterarRascunho: (alterado: boolean) => void; aoFechar: () => void;
}) {
  const [dados, setDados] = useState(rascunhoProjetoSolarVazio);
  const [nomeConta, setNomeConta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erroUpload, setErroUpload] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const envioPendente = useRef(false);
  const alterado = Object.values(dados).some((valor) => Array.isArray(valor) ? valor.length > 0 : valor !== "");
  useEffect(() => { aoAlterarRascunho(alterado || enviando); }, [alterado, enviando, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);
  function alterar<K extends keyof RascunhoProjetoSolar>(campo: K, valor: RascunhoProjetoSolar[K]) { setDados((atual) => ({ ...atual, [campo]: valor })); }
  function pedirSaida() { if (salvando || enviando) return; if (alterado) setConfirmarSaida(true); else aoFechar(); }
  async function anexar(arquivo: File) {
    if (envioPendente.current) return;
    envioPendente.current = true; setEnviando(true); setErroUpload(null);
    try {
      const documento = await enviarDocumentoDoLead(negocioId, arquivo, "conta_de_energia");
      setNomeConta(arquivo.name); alterar("energyBillDocumentIds", [documento.id]); setErros((atuais) => { const restantes = { ...atuais }; delete restantes.energyBillDocumentIds; return restantes; });
    } catch (falha) { setErroUpload(falha instanceof Error ? falha.message : "Não foi possível anexar a conta."); }
    finally { envioPendente.current = false; setEnviando(false); }
  }
  const modal = <><Dialog title="Qualificação solar" description="Confirme os dados obrigatórios (*) para seguir com a proposta." icon={<Zap />} size="estreita" className={`${modalStyles.dialogo} ${styles.dialogo}`} saidaAnimada={false} onClose={pedirSaida}
    footer={<Button variant="primary" icon={<Check />} disabled={salvando || enviando} onClick={() => formulario.current?.requestSubmit()}>{salvando ? "Salvando…" : "Confirmar dados"}</Button>}>
    <form ref={formulario} className={styles.formulario} onSubmit={async (evento) => {
      evento.preventDefault(); if (salvando || enviando) return;
      const validacao = validarQualificacaoSolar(dados); setErros(validacao);
      if (!Object.keys(validacao).length && await aoSalvar(dados)) aoFechar();
    }}>
      {erro || erroUpload ? <p role="alert" className="aviso aviso--erro">{erroUpload ?? erro}</p> : null}
      <div className={styles.grade}>
        <SelectField label="Tipo de instalação *" required value={dados.installationType || undefined} error={erros.installationType} disabled={salvando || enviando} placeholder="Selecione" placeholderIcon={<SolarPanel />} onChange={(valor) => alterar("installationType", valor as RascunhoProjetoSolar["installationType"])} options={Object.entries(ROTULO_INSTALACAO_SOLAR).map(([value, label]) => ({ value, label, icon: <SolarPanel /> }))} />
        <TextField label="UC principal *" leadingIcon={<Hash size={20} />} required value={dados.consumerUnit} error={erros.consumerUnit} disabled={salvando || enviando} onChange={(evento) => alterar("consumerUnit", evento.target.value)} />
        <TextField label="Consumo da UC *" leadingIcon={<Activity size={20} />} required suffix="kWh/mês" value={dados.averageConsumptionKwh} error={erros.averageConsumptionKwh} disabled={salvando || enviando} onChange={(evento) => alterar("averageConsumptionKwh", evento.target.value)} />
        <TextField label="Potência" leadingIcon={<Zap size={20} />} suffix="kWp" value={dados.estimatedPowerKwp} error={erros.estimatedPowerKwp} disabled={salvando || enviando} onChange={(evento) => alterar("estimatedPowerKwp", evento.target.value)} />
        <SelectField label="Telhado" value={dados.roofType || undefined} error={erros.roofType} disabled={salvando || enviando} placeholder="Opcional" placeholderIcon={<House />} onChange={(valor) => alterar("roofType", valor as RascunhoProjetoSolar["roofType"])} options={Object.entries(ROTULO_TELHADO_SOLAR).map(([value, label]) => ({ value, label, icon: <House /> }))} />
        <TextField label="Área útil" leadingIcon={<LayoutDashboard size={20} />} suffix="m²" value={dados.availableAreaM2} error={erros.availableAreaM2} disabled={salvando || enviando} onChange={(evento) => alterar("availableAreaM2", evento.target.value)} />
      </div>
      <label className={modalStyles.upload}><Upload size={16} aria-hidden="true" /><strong>{enviando ? "Enviando conta…" : "Anexar conta de energia *"}</strong><span>{nomeConta || "Fatura em PDF, JPG ou PNG · até 25 MB"}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={salvando || enviando} onChange={(evento) => { const arquivo = evento.target.files?.[0]; evento.target.value = ""; if (arquivo) void anexar(arquivo); }} /></label>
      {erros.energyBillDocumentIds ? <p role="alert" className="ui-field-error">{erros.energyBillDocumentIds}</p> : null}
      <div className={styles.beneficiarias}>
        {dados.beneficiaryUcs.map((uc, indice) => <div key={uc.id} className={`${modalStyles.tarefa} ${styles.beneficiaria}`}><div><strong>UC beneficiária {uc.code}</strong><span>{uc.averageConsumptionKwh} kWh/mês</span></div><span className={styles.vinculada}>Vinculada</span><button type="button" className={styles.remover} onClick={() => alterar("beneficiaryUcs", dados.beneficiaryUcs.filter((item) => item.id !== uc.id))} aria-label={`Remover beneficiária ${indice + 1}`}><X size={16} /></button></div>)}
        <Button variant="secondary" size="sm" icon={<Plus />} disabled={salvando || enviando || dados.beneficiaryUcs.length >= 50} onClick={() => setAdicionando(true)}>Adicionar beneficiária</Button>
      </div>
    </form>
  </Dialog>{adicionando ? <BeneficiariaSolarModal negocioId={negocioId} aoFechar={() => setAdicionando(false)} aoAdicionar={(uc) => {
    const proximas = [...dados.beneficiaryUcs, uc];
    const problema = validarRascunhoProjetoSolar({ ...dados, beneficiaryUcs: proximas }).beneficiaryUcs;
    if (problema) return problema;
    alterar("beneficiaryUcs", proximas); return null;
  }} /> : null}{confirmarSaida ? <Dialog title="Descartar qualificação?" description="Os dados não serão salvos. A conta já enviada continuará nos documentos do lead." variant="danger" onClose={() => setConfirmarSaida(false)} cancelText="Continuar editando" cancelAutoFocus footer={<Button variant="danger" onClick={aoFechar}>Descartar e fechar</Button>}><p>Deseja sair sem confirmar os dados?</p></Dialog> : null}</>;
  return typeof document === "undefined" ? null : createPortal(modal, document.body);
}
