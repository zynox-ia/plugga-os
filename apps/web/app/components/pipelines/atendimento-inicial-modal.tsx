"use client";

import { SOLAR_PROCESS_TASKS, type Activity, type CompleteActivityRequest } from "@plugga/shared";
import { Check, Phone, Target, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { prepararConclusaoDoContato } from "../../lib/atendimento-inicial";
import type { ErroDoFormulario } from "../../lib/clientes";
import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO } from "../../lib/documentos-lead";
import { SelecaoSolar } from "./campos-solar";
import { DescartarSolar } from "./descartar-solar";
import { AnexoSolar, ErroSolar, ListaSolar, LinhaSolar, ModalSolar } from "./modal-solar";

const RESULTADOS = ["Cliente interessado", "Sem interesse", "Não atendido", "Retornar depois"].map((value) => ({ value, label: value }));

/** Atendimento inicial — Figma 245:116635 (desktop) / 245:116718 (mobile). */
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

  async function concluir() {
    setErroLocal(null);
    try {
      const dados = prepararConclusaoDoContato(resultado, evidencia ? [evidencia.id] : [], enviando);
      if (await aoConcluir(dados)) aoFechar();
    } catch (falha) { setErroLocal(falha instanceof Error ? falha.message : "Confira os dados informados."); }
  }

  const mensagemDeErro = erroLocal ?? erro?.mensagem;
  return <>
    <ModalSolar titulo="Atendimento inicial" descricao={`Registre o resultado do primeiro\ncontato com ${nomeLead}.`} icone={Phone}
      aoFechar={pedirSaida} rotuloDaAcao={salvando ? "Concluindo…" : "Concluir contato"} iconeDaAcao={Check} aoConfirmar={() => void concluir()} acaoDesabilitada={enviando} ocupado={salvando}>
      <ListaSolar>
        <LinhaSolar titulo="Primeiro contato" detalhe={`Prazo: ${SOLAR_PROCESS_TASKS.atendimento.businessDays} dias úteis, até 18h`}
          selo={{ texto: atividade.currentRound.status === "doing" ? "Em andamento" : "Em aberto", tom: "ambar" }} />
      </ListaSolar>
      {mensagemDeErro ? <ErroSolar>{mensagemDeErro}</ErroSolar> : null}
      <SelecaoSolar rotulo="Resultado" icone={Target} valor={resultado} aoAlterar={setResultado} opcoes={RESULTADOS} placeholder="Selecione o resultado" desabilitado={salvando || enviando} />
      <AnexoSolar titulo={enviando ? "Enviando evidência…" : evidencia ? "Substituir evidência" : "Anexar evidência"} detalhe={evidencia?.nome ?? "Registro do primeiro contato"}
        icone={Upload} aceita={FORMATOS_DOCUMENTO} desabilitado={salvando || enviando} aoEscolher={([arquivo]) => { if (arquivo) void anexar(arquivo); }} />
    </ModalSolar>
    {confirmarSaida ? <DescartarSolar titulo="Descartar atendimento?" mensagem="O resultado não será salvo. A evidência já enviada continuará nos documentos do lead." aoDescartar={aoFechar} aoVoltar={() => setConfirmarSaida(false)} /> : null}
  </>;
}
