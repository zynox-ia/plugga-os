"use client";

import { criarVisitaSolarSchema, SOLAR_PROCESS_TASKS, type CriarVisitaSolar, type LeadSolarProject } from "@plugga/shared";
import { ClipboardList, Clock, MapPin, Plus, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { paraOFusoDaOperacao, paraOFusoDaPessoa } from "../../lib/fuso";
import { listarProjetosSolaresDoLead, tituloDoProjetoSolar } from "../../lib/projetos-solares-lead";
import { carregarTecnicosVisita, FalhaVisita, solicitarVisitaSolar } from "../../lib/visita-solar";
import { CampoSolar, DataSolar, SelecaoSolar } from "./campos-solar";
import { DescartarSolar } from "./descartar-solar";
import { AvisoSolar, ErroSolar, FormularioSolar, GradeSolar, ModalSolar } from "./modal-solar";

type Tecnico = { id: string; nome: string };
type Props = { negocioId: string; propostaId: string; versao: number; contatoInicial: string; projetoFixo?: string; aoFechar: () => void; aoCriar: (codigo: string) => void };

/** Criar OS de visita — Figma 245:117213 (desktop) / 245:117303 (mobile). */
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
  const emEnvio = useRef(false);
  const formulario = useId();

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
  // O pedido pendente já está em Manaus; o que a pessoa digita está no relógio dela.
  const agenda = pendente ? paraOFusoDaPessoa({ data: pendente.data, horario: pendente.horario }) : { data, horario };
  async function enviar() {
    if (emEnvio.current) return;
    const entrada = pendente ?? { requestId: crypto.randomUUID(), version: versao, proposalId: propostaId, projectId, tecnicoId, ...paraOFusoDaOperacao({ data, horario }), local, contato };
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
    <ModalSolar titulo="Criar OS de visita" descricao={`A técnica acompanha a visita\nem até ${SOLAR_PROCESS_TASKS.visita.businessDays} dias úteis, até 18h.`} icone={ClipboardList} aoFechar={fechar}
      formulario={formulario} rotuloDaAcao={ocupado ? "Criando…" : pendente ? "Confirmar solicitação" : "Criar OS"} iconeDaAcao={Plus} acaoDesabilitada={carregando} ocupado={ocupado}>
      <FormularioSolar id={formulario} aoEnviar={() => void enviar()}>
        {erro ? <ErroSolar>{erro}</ErroSolar> : null}
        {pendente ? <AvisoSolar>Uma solicitação anterior aguarda confirmação. Confira novamente antes de criar outra visita.</AvisoSolar> : null}
        {projetos.length > 1 && !projetoFixo ? <SelecaoSolar rotulo="Projeto" valor={pendente?.projectId ?? projectId} aoAlterar={setProjectId} desabilitado={bloqueado} opcoes={projetos.map((p) => ({ value: p.id, label: tituloDoProjetoSolar(p) }))} /> : null}
        <GradeSolar mobile="par-final">
          <SelecaoSolar rotulo="Técnica responsável" icone={UserRound} valor={pendente?.tecnicoId ?? tecnicoId} aoAlterar={setTecnicoId} desabilitado={bloqueado} placeholder="Selecione" opcoes={tecnicos.map((p) => ({ value: p.id, label: p.nome }))} />
          <CampoSolar rotulo="Contato" icone={UserRound} valor={pendente?.contato ?? contato} aoAlterar={setContato} desabilitado={bloqueado} maxLength={200} />
          <DataSolar rotulo="Data" valor={agenda.data} aoAlterar={setData} desabilitado={bloqueado} />
          <CampoSolar rotulo="Horário" tipo="time" icone={Clock} valor={agenda.horario} aoAlterar={setHorario} desabilitado={bloqueado} />
        </GradeSolar>
        <CampoSolar rotulo="Local" icone={MapPin} valor={pendente?.local ?? local} aoAlterar={setLocal} desabilitado={bloqueado} maxLength={300} />
      </FormularioSolar>
    </ModalSolar>
    {confirmarSaida ? <DescartarSolar titulo="Descartar solicitação?" mensagem="Os dados preenchidos não serão salvos." aoDescartar={aoFechar} aoVoltar={() => setConfirmarSaida(false)} /> : null}
  </>, document.body);
}
