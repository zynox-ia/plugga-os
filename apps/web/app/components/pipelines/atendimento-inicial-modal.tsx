"use client";

import type { Activity, CompleteActivityRequest } from "@plugga/shared";
import { Check, Phone, Target, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { prepararConclusaoDoContato } from "../../lib/atendimento-inicial";
import type { ErroDoFormulario } from "../../lib/clientes";
import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO } from "../../lib/documentos-lead";
import { formatarDataHoraCurta } from "../../lib/format";
import { Button, Dialog, SelectField } from "../ui";
import styles from "./atendimento-inicial.module.css";

export function AtendimentoInicialModal({ atividade, negocioId, nomeLead, salvando, erro, aoConcluir, aoAlterarRascunho, aoFechar }: {
  atividade: Activity; negocioId: string; nomeLead: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoConcluir: (dados: Omit<CompleteActivityRequest, "version" | "roundId">) => Promise<boolean>;
  aoAlterarRascunho: (alterado: boolean) => void; aoFechar: () => void;
}) {
  const [resultado, setResultado] = useState("");
  const [evidencia, setEvidencia] = useState<{ id: string; nome: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const envioPendente = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  useEffect(() => { aoAlterarRascunho(!!resultado || !!evidencia || enviando); }, [resultado, evidencia, enviando, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);

  async function anexar(arquivo: File) {
    if (envioPendente.current) return;
    envioPendente.current = true; setEnviando(true); setErroLocal(null);
    try {
      const documento = await enviarDocumentoDoLead(negocioId, arquivo, "outros");
      setEvidencia({ id: documento.id, nome: arquivo.name });
    } catch (falha) { setErroLocal(falha instanceof Error ? falha.message : "Não foi possível anexar a evidência."); }
    finally { envioPendente.current = false; setEnviando(false); }
  }

  function pedirSaida() {
    if (salvando || enviando) return;
    if (resultado || evidencia) setConfirmarSaida(true);
    else aoFechar();
  }

  return <><Dialog title="Atendimento inicial" description={`Registre o resultado do primeiro contato com ${nomeLead}.`} icon={<Phone />} size="estreita" className={styles.dialogo} saidaAnimada={false}
    onClose={pedirSaida}
    footer={<Button variant="primary" icon={<Check />} disabled={salvando || enviando} onClick={() => formulario.current?.requestSubmit()}>{salvando ? "Concluindo…" : "Concluir contato"}</Button>}>
    <form ref={formulario} className={styles.formulario} onSubmit={async (evento) => {
      evento.preventDefault(); setErroLocal(null);
      try {
        const dados = prepararConclusaoDoContato(resultado, evidencia ? [evidencia.id] : [], enviando);
        if (await aoConcluir(dados)) aoFechar();
      } catch (falha) { setErroLocal(falha instanceof Error ? falha.message : "Confira os dados informados."); }
    }}>
      <div className={styles.tarefa}><div><strong>Primeiro contato</strong><span>Prazo: {formatarDataHoraCurta(atividade.currentRound.dueAt)} (Manaus)</span></div><span className={styles.selo}>{atividade.currentRound.status === "doing" ? "Em andamento" : "Em aberto"}</span></div>
      {erroLocal || erro ? <p className="aviso aviso--erro" role="alert">{erroLocal ?? erro?.mensagem}</p> : null}
      <SelectField label="Resultado" required placeholder="Selecione o resultado" value={resultado || undefined} disabled={salvando || enviando} onChange={setResultado} options={[
        { value: "Cliente interessado", label: "Cliente interessado", icon: <Target /> },
        { value: "Sem interesse", label: "Sem interesse", icon: <Target /> },
        { value: "Não atendido", label: "Não atendido", icon: <Target /> },
        { value: "Retornar depois", label: "Retornar depois", icon: <Target /> },
      ]} />
      <label className={styles.upload}><Upload size={16} aria-hidden="true" /><strong>{enviando ? "Enviando evidência…" : evidencia ? "Substituir evidência" : "Anexar evidência"}</strong><span>{evidencia?.nome ?? "Registro do primeiro contato"}</span><input type="file" accept={FORMATOS_DOCUMENTO} disabled={salvando || enviando} onChange={(evento) => { const arquivo = evento.target.files?.[0]; evento.target.value = ""; if (arquivo) void anexar(arquivo); }} /></label>
      {evidencia ? <button type="button" className={styles.remover} disabled={salvando || enviando} onClick={() => setEvidencia(null)}>Desvincular evidência</button> : null}
    </form>
  </Dialog>{confirmarSaida ? <Dialog title="Descartar atendimento?" description="O resultado não será salvo. A evidência já enviada continuará nos documentos do lead." variant="danger" onClose={() => setConfirmarSaida(false)} cancelText="Continuar editando" cancelAutoFocus
    footer={<Button variant="danger" onClick={aoFechar}>Descartar e fechar</Button>}><p>Deseja sair sem concluir o contato?</p></Dialog> : null}</>;
}
