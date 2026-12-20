"use client";

import { ArrowUpRight, CircleAlert, MessageSquare, SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { CampoSolar, SelecaoSolar } from "../pipelines/campos-solar";
import { DescartarSolar } from "../pipelines/descartar-solar";
import { ErroSolar, FormularioSolar, LinhaSolar, ListaSolar, ModalSolar } from "../pipelines/modal-solar";

/** Revisão após visita (lado da Engenharia) — Figma 245:117660 (desktop) / 245:117747 (mobile). */
export function RevisaoVisitaModal({ codigo, ocupado, erro, aoFechar, aoConcluir }: {
  codigo: string; ocupado: boolean; erro: string | null; aoFechar: () => void;
  aoConcluir: (alteracao: string, justificativa: string) => void;
}) {
  const [tipo, setTipo] = useState("");
  const [outra, setOutra] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [validacao, setValidacao] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const formulario = useId();
  const alteracao = tipo === "outra" ? outra : tipo;
  function fechar() { if (ocupado) return; if (tipo || outra || justificativa) setConfirmar(true); else aoFechar(); }
  function concluir() {
    if (!alteracao.trim() || !justificativa.trim()) { setValidacao("Informe a alteração e a justificativa."); return; }
    aoConcluir(alteracao.trim(), justificativa.trim());
  }
  return typeof document === "undefined" ? null : createPortal(<>
    <ModalSolar titulo="Revisão após visita" descricao={"A vistoria alterou o escopo. Volte à\nproposta para revisar a versão vigente."} icone={CircleAlert} tom="aviso" aoFechar={fechar}
      formulario={formulario} rotuloDaAcao={ocupado ? "Concluindo…" : "Revisar proposta"} iconeDaAcao={ArrowUpRight} ocupado={ocupado}>
      <FormularioSolar id={formulario} aoEnviar={concluir}>
        {erro || validacao ? <ErroSolar>{erro || validacao}</ErroSolar> : null}
        <SelecaoSolar rotulo="Alteração" icone={SlidersHorizontal} valor={tipo} aoAlterar={setTipo} desabilitado={ocupado} placeholder="Selecione"
          opcoes={[{ value: "Kit e preço", label: "Kit e preço" }, { value: "outra", label: "Outra alteração" }]} />
        {tipo === "outra" ? <CampoSolar rotulo="Qual alteração?" valor={outra} aoAlterar={setOutra} maxLength={200} desabilitado={ocupado} /> : null}
        <CampoSolar rotulo="Justificativa" icone={MessageSquare} valor={justificativa} aoAlterar={setJustificativa} maxLength={2000} desabilitado={ocupado} placeholder="Descreva o motivo" />
        <ListaSolar>
          <LinhaSolar titulo={`Proposta da ${codigo}`} detalhe="Manter no histórico" selo={{ texto: "Revisar", tom: "ambar" }} />
        </ListaSolar>
      </FormularioSolar>
    </ModalSolar>
    {confirmar ? <DescartarSolar titulo="Descartar alteração?" mensagem="A alteração e a justificativa ainda não foram salvas." aoDescartar={aoFechar} aoVoltar={() => setConfirmar(false)} /> : null}
  </>, document.body);
}
