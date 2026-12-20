"use client";

import { ArrowUpRight, CircleAlert, MessageSquare, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog, SelectField, TextField } from "../ui";
import modal from "../pipelines/atendimento-inicial.module.css";
import lista from "../pipelines/cotacoes-proposta.module.css";
import styles from "./assinaturas-visita.module.css";

export function RevisaoVisitaModal({ codigo, ocupado, erro, aoFechar, aoConcluir }: {
  codigo: string; ocupado: boolean; erro: string | null; aoFechar: () => void;
  aoConcluir: (alteracao: string, justificativa: string) => void;
}) {
  const [tipo, setTipo] = useState("");
  const [outra, setOutra] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [validacao, setValidacao] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const alteracao = tipo === "outra" ? outra : tipo;
  function fechar() { if (ocupado) return; if (tipo || outra || justificativa) setConfirmar(true); else aoFechar(); }
  return typeof document === "undefined" ? null : createPortal(<><Dialog title="Revisão após visita" description="A vistoria alterou o escopo. Volte à proposta para revisar a versão vigente." icon={<CircleAlert />} size="estreita" className={`${modal.dialogo} ${styles.dialogo} ${lista.revisao}`} saidaAnimada={false} onClose={fechar}
    footer={<Button icon={<ArrowUpRight />} disabled={ocupado} onClick={() => {
      if (!alteracao.trim() || !justificativa.trim()) { setValidacao("Informe a alteração e a justificativa."); return; }
      aoConcluir(alteracao.trim(), justificativa.trim());
    }}>{ocupado ? "Concluindo…" : "Revisar proposta"}</Button>}>
    <div className={styles.conteudo}>
      {erro || validacao ? <p role="alert" className="aviso aviso--erro">{erro || validacao}</p> : null}
      <SelectField label="Alteração" value={tipo || undefined} disabled={ocupado} placeholder="Selecione" placeholderIcon={<SlidersHorizontal />} onChange={setTipo} options={[{ value: "Kit e preço", label: "Kit e preço", icon: <SlidersHorizontal /> }, { value: "outra", label: "Outra alteração", icon: <SlidersHorizontal /> }]} />
      {tipo === "outra" ? <TextField label="Qual alteração?" maxLength={200} value={outra} disabled={ocupado} onChange={(evento) => setOutra(evento.target.value)} /> : null}
      <TextField label="Justificativa" leadingIcon={<MessageSquare size={20} />} maxLength={2000} value={justificativa} disabled={ocupado} onChange={(evento) => setJustificativa(evento.target.value)} placeholder="Descreva o motivo" />
      <div className={lista.lista}><div className={lista.linha}><div><strong>Proposta da {codigo}</strong><span>Manter no histórico</span></div><span className={lista.selo}>Revisar</span></div></div>
    </div>
  </Dialog>{confirmar ? <Dialog title="Descartar alteração?" description="A alteração e a justificativa ainda não foram salvas." variant="danger" cancelText="Continuar editando" onClose={() => setConfirmar(false)} footer={<Button variant="danger" onClick={aoFechar}>Descartar</Button>}><p>Deseja voltar sem salvar?</p></Dialog> : null}</>, document.body);
}
