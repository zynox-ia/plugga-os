"use client";

import type { NotaFiscalDetalhada } from "@plugga/shared";
import { Ban, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { NotaFiscal } from "../../lib/notas-fiscais";
import { MOTIVO_DA_EXCLUSAO, MOTIVO_DO_CANCELAMENTO_MAX, problemaDoMotivo } from "../../lib/notas-fiscais-acoes";
import { cancelarNotaNaApi, excluirNotaNaApi } from "../../lib/notas-fiscais-api";
import { Alert, Button, Dialog, TextareaField } from "../ui";
import styles from "./notas-fiscais.module.css";

/** Cancelar a nota (PLU-361): o motivo é obrigatório; a nota fica na lista, cancelada, fora dos totais e do vínculo. */
export function CancelarNotaFiscal({ nota, aoConfirmar, aoVoltar }: {
  nota: NotaFiscal;
  aoConfirmar: (cancelada: NotaFiscalDetalhada) => void;
  aoVoltar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | undefined>();
  const [recusa, setRecusa] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function confirmar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    const problema = problemaDoMotivo(motivo, "cancelamento");
    if (problema) { setErro(problema); return; }
    setEnviando(true);
    setRecusa(null);
    const r = await cancelarNotaNaApi(nota.id, motivo.trim());
    if (r.ok) { aoConfirmar(r.dados); return; }
    setEnviando(false);
    if (r.erro.porCampo.motivo) setErro(r.erro.porCampo.motivo); else setRecusa(r.erro.mensagem);
  }
  return <Dialog title={`Cancelar a nota nº ${nota.numero}`} size="estreita" variant="danger" icon={<Ban size={20} />}
    description="A nota continua na lista, marcada como cancelada, e sai dos totais e do vínculo com o lançamento. Não dá para desfazer."
    onClose={aoVoltar} cancelText="Voltar"
    footer={<Button type="submit" form="form-cancelar-nota" variant="danger" loading={enviando}>Cancelar nota</Button>}>
    <form id="form-cancelar-nota" className="ui-dialog-form" onSubmit={(e) => void confirmar(e)} noValidate>
      {recusa ? <Alert tone="danger" title={recusa} /> : null}
      <TextareaField label="Motivo" required maxLength={MOTIVO_DO_CANCELAMENTO_MAX} autoFocus value={motivo} error={erro}
        onChange={(e) => { setMotivo(e.target.value); setErro(undefined); }} placeholder="Ex.: emitida em duplicidade" />
    </form>
  </Dialog>;
}

/** Excluir a nota (PLU-361): só para nota registrada por engano; ela some da lista e fica no histórico da API. */
export function ExcluirNotaFiscal({ nota, aoConfirmar, aoVoltar }: { nota: NotaFiscal; aoConfirmar: () => void; aoVoltar: () => void }) {
  const [recusa, setRecusa] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function excluir() {
    if (enviando) return;
    setEnviando(true);
    setRecusa(null);
    const r = await excluirNotaNaApi(nota.id, MOTIVO_DA_EXCLUSAO);
    if (r.ok) { aoConfirmar(); return; }
    setEnviando(false);
    setRecusa(r.erro.mensagem);
  }
  return <Dialog title="Excluir nota fiscal" size="estreita" variant="danger" icon={<Trash2 size={20} />} onClose={aoVoltar} cancelText="Voltar" cancelAutoFocus
    footer={<Button variant="danger" loading={enviando} onClick={() => void excluir()}>Excluir nota</Button>}>
    {recusa ? <Alert tone="danger" title={recusa} /> : null}
    <p className={styles.textoDoDialogo}>Excluir a nota nº {nota.numero}? Use só para nota registrada por engano.</p>
  </Dialog>;
}
