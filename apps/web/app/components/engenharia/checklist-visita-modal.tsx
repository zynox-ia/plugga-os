"use client";

import { checklistVisitaSolarSchema, type ChecklistVisitaSolar, type OrdemDeServico } from "@plugga/shared";
import { Save, SquareCheck, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Dialog } from "../ui";
import modal from "../pipelines/atendimento-inicial.module.css";
import styles from "./checklist-visita.module.css";

const CAMPOS: { chave: keyof ChecklistVisitaSolar; titulo: string; exemplo: string }[] = [
  { chave: "estrutura", titulo: "Estrutura e cobertura", exemplo: "Descreva a estrutura e a cobertura" },
  { chave: "area", titulo: "Área disponível", exemplo: "Informe a área disponível" },
  { chave: "padraoEntrada", titulo: "Padrão de entrada", exemplo: "Descreva o padrão de entrada" },
  { chave: "sombreamento", titulo: "Sombreamento", exemplo: "Descreva as condições de sombreamento" },
];

export function ChecklistVisitaModal({ ordem, ocupado, aoFechar, aoEnviarFotos, aoSalvar }: {
  ordem: OrdemDeServico; ocupado: boolean; aoFechar: () => void;
  aoEnviarFotos: (arquivos: File[]) => Promise<boolean>; aoSalvar: (dados: ChecklistVisitaSolar) => Promise<boolean>;
}) {
  const [dados, setDados] = useState<ChecklistVisitaSolar>({ estrutura: "", area: "", padraoEntrada: "", sombreamento: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  function fechar() { if (ocupado) return; if (Object.values(dados).some(Boolean)) setConfirmar(true); else aoFechar(); }
  return typeof document === "undefined" ? null : createPortal(<>
    <Dialog title="Checklist da visita" description={`${ordem.codigo} · Visita técnica. Confira cada item antes de salvar.`} icon={<SquareCheck />} size="estreita" className={`${modal.dialogo} ${styles.dialogo}`} saidaAnimada={false} onClose={fechar}
      footer={<Button icon={<Save />} disabled={ocupado} onClick={() => form.current?.requestSubmit()}>{ocupado ? "Salvando…" : "Salvar vistoria"}</Button>}>
      <form ref={form} className={styles.formulario} onSubmit={async (evento) => {
        evento.preventDefault(); setErro(null);
        const validado = checklistVisitaSolarSchema.safeParse(dados);
        if (!validado.success) { setErro("Confira e preencha os quatro itens da vistoria."); return; }
        if (!ordem.fotos.length) { setErro("Anexe ao menos uma foto da visita."); return; }
        if (await aoSalvar(validado.data)) aoFechar(); else setErro("Não foi possível salvar a vistoria. Confira a conexão e tente novamente.");
      }}>
        {erro ? <p role="alert" className="aviso aviso--erro">{erro}</p> : null}
        <div className={styles.lista}>{CAMPOS.map(({ chave, titulo, exemplo }) => <label key={chave} className={styles.linha}>
          <span><strong>{titulo}</strong><input aria-label={titulo} maxLength={500} value={dados[chave]} disabled={ocupado} placeholder={exemplo} onChange={(evento) => setDados((atual) => ({ ...atual, [chave]: evento.target.value }))} /></span>
          <small>{dados[chave].trim() ? "Conferido" : "Pendente"}</small>
        </label>)}</div>
        <label className={modal.upload}><Upload size={16} aria-hidden="true" /><strong>Anexar fotos da visita</strong><span>{ordem.fotos.length ? `${ordem.fotos.length} foto(s) anexada(s)` : "Cobertura, padrão e local do inversor"}</span><input type="file" accept="image/png,image/jpeg" multiple disabled={ocupado} onChange={(evento) => {
          const arquivos = Array.from(evento.target.files ?? []); evento.target.value = "";
          if (arquivos.length) void aoEnviarFotos(arquivos).then((ok) => { if (!ok) setErro("Não foi possível anexar as fotos. Confira os arquivos e tente novamente."); });
        }} /></label>
      </form>
    </Dialog>
    {confirmar ? <Dialog title="Descartar checklist?" description="Os dados ainda não salvos serão descartados; as fotos anexadas permanecem na OS." variant="danger" cancelText="Continuar editando" onClose={() => setConfirmar(false)} footer={<Button variant="danger" onClick={aoFechar}>Descartar e fechar</Button>}><p>Deseja sair sem salvar a vistoria?</p></Dialog> : null}
  </>, document.body);
}
