"use client";

import { criarVisitaSolarSchema, type CriarVisitaSolar, type LeadSolarProject } from "@plugga/shared";
import { ClipboardList, Clock, MapPin, Plus, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listarProjetosSolaresDoLead, tituloDoProjetoSolar } from "../../lib/projetos-solares-lead";
import { carregarTecnicosVisita, FalhaVisita, solicitarVisitaSolar } from "../../lib/visita-solar";
import { Button, DatePicker, Dialog, SelectField, TextField } from "../ui";
import modalStyles from "./atendimento-inicial.module.css";
import styles from "./criar-visita-solar.module.css";

type Tecnico = { id: string; nome: string };
type Props = { negocioId: string; propostaId: string; versao: number; contatoInicial: string; projetoFixo?: string; aoFechar: () => void; aoCriar: (codigo: string) => void };

export function CriarVisitaSolarModal({ negocioId, propostaId, versao, contatoInicial, projetoFixo, aoFechar, aoCriar }: Props) {
  const chave = `visita-solar:${negocioId}:${propostaId}`;
  const [tecnicos, setTecnicos] = useState<Tecnico[]>([]);
  const [projetos, setProjetos] = useState<LeadSolarProject[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [tecnicoId, setTecnicoId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [contato, setContato] = useState(contatoInicial);
  const [data, setData] = useState("");
  const [horario, setHorario] = useState("");
  const [local, setLocal] = useState("");
  const [pendente, setPendente] = useState<CriarVisitaSolar | null>(null);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const emEnvio = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const salvo = sessionStorage.getItem(chave);
    if (salvo) {
      try {
        const recuperado = criarVisitaSolarSchema.safeParse(JSON.parse(salvo));
        if (recuperado.success && recuperado.data.proposalId === propostaId) setPendente(recuperado.data);
        else sessionStorage.removeItem(chave);
      } catch { sessionStorage.removeItem(chave); }
    }
    Promise.all([carregarTecnicosVisita(controller.signal), listarProjetosSolaresDoLead(negocioId, controller.signal)])
      .then(([pessoas, lista]) => { if (!controller.signal.aborted) { setTecnicos(pessoas); setProjetos(lista); if (projetoFixo && lista.some((projeto) => projeto.id === projetoFixo)) setProjectId(projetoFixo); else if (!projetoFixo && lista.length === 1) setProjectId(lista[0]!.id); else if (projetoFixo) setErro("O projeto da visita cancelada não está disponível. Recarregue o negócio."); } })
      .catch((falha: unknown) => { if (!controller.signal.aborted) setErro(falha instanceof Error ? falha.message : "Não foi possível carregar os dados da visita."); })
      .finally(() => { if (!controller.signal.aborted) setCarregando(false); });
    return () => controller.abort();
  }, [chave, negocioId, propostaId, projetoFixo]);

  function fechar() {
    if (ocupado) return;
    if (!pendente && (tecnicoId || data || horario || local || contato !== contatoInicial)) setConfirmarSaida(true);
    else aoFechar();
  }
  async function enviar() {
    if (emEnvio.current) return;
    const entrada = pendente ?? { requestId: crypto.randomUUID(), version: versao, proposalId: propostaId, projectId, tecnicoId, data, horario, local, contato };
    const validado = criarVisitaSolarSchema.safeParse(entrada);
    if (!validado.success) { setErro("Preencha a técnica, o projeto, a data, o horário e o local da visita."); return; }
    emEnvio.current = true; setOcupado(true); setErro(null);
    sessionStorage.setItem(chave, JSON.stringify(validado.data));
    try {
      const criada = await solicitarVisitaSolar(negocioId, validado.data);
      sessionStorage.removeItem(chave); aoCriar(criada.codigo);
    } catch (falha) {
      if (falha instanceof FalhaVisita && !falha.incerta) { sessionStorage.removeItem(chave); setPendente(null); }
      else setPendente(validado.data);
      setErro(falha instanceof Error ? falha.message : "Não foi possível solicitar a visita.");
    } finally { emEnvio.current = false; setOcupado(false); }
  }
  const bloqueado = ocupado || carregando || !!pendente;
  return typeof document === "undefined" ? null : createPortal(<>
    <Dialog title="Criar OS de visita" description="A técnica acompanha a visita em até 4 dias úteis, até 18h." icon={<ClipboardList />} size="estreita" className={`${modalStyles.dialogo} ${styles.dialogo}`} saidaAnimada={false} onClose={fechar}
      footer={<Button icon={<Plus />} disabled={ocupado || carregando} onClick={() => formulario.current?.requestSubmit()}>{ocupado ? "Criando…" : pendente ? "Confirmar solicitação" : "Criar OS"}</Button>}>
      <form ref={formulario} className={styles.formulario} onSubmit={(evento) => { evento.preventDefault(); void enviar(); }}>
        {erro ? <p role="alert" className="aviso aviso--erro">{erro}</p> : null}
        {pendente ? <p role="status">Uma solicitação anterior aguarda confirmação. Confira novamente antes de criar outra visita.</p> : null}
        {projetos.length > 1 && !projetoFixo ? <SelectField label="Projeto" value={pendente?.projectId ?? projectId} disabled={bloqueado} onChange={setProjectId} options={projetos.map((p) => ({ value: p.id, label: tituloDoProjetoSolar(p) }))} /> : null}
        <div className={styles.grade}>
          <SelectField label="Técnica responsável" value={pendente?.tecnicoId ?? (tecnicoId || undefined)} disabled={bloqueado} placeholder="Selecione" placeholderIcon={<UserRound />} onChange={setTecnicoId} options={tecnicos.map((p) => ({ value: p.id, label: p.nome, icon: <UserRound /> }))} />
          <TextField label="Contato" leadingIcon={<UserRound size={20} />} value={pendente?.contato ?? contato} disabled={bloqueado} maxLength={200} onChange={(evento) => setContato(evento.target.value)} />
          <div className={styles.data}><DatePicker label="Data" value={pendente?.data ?? data} disabled={bloqueado} onChange={setData} /></div>
          <TextField label="Horário" type="time" leadingIcon={<Clock size={20} />} value={pendente?.horario ?? horario} disabled={bloqueado} onChange={(evento) => setHorario(evento.target.value)} />
        </div>
        <TextField label="Local" leadingIcon={<MapPin size={20} />} value={pendente?.local ?? local} disabled={bloqueado} maxLength={300} onChange={(evento) => setLocal(evento.target.value)} />
      </form>
    </Dialog>
    {confirmarSaida ? <Dialog title="Descartar solicitação?" description="Os dados preenchidos não serão salvos." variant="danger" cancelText="Continuar editando" onClose={() => setConfirmarSaida(false)} footer={<Button variant="danger" onClick={aoFechar}>Descartar e fechar</Button>}><p>Deseja sair sem criar a OS?</p></Dialog> : null}
  </>, document.body);
}
