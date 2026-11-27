"use client";

import { Ban, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { cancelarNota } from "../../lib/notas-fiscais-acoes";
import type { NotaFiscal } from "../../lib/notas-fiscais";
import { Button, Dialog, TextareaField } from "../ui";
import styles from "./notas-fiscais.module.css";

/** Cancelar a nota (PLU-361, protótipo): o motivo é obrigatório; a nota fica na lista, cancelada, fora dos totais e do vínculo. */
export function CancelarNotaFiscal({ nota, hoje, por, aoConfirmar, aoVoltar }: {
  nota: NotaFiscal;
  hoje: string;
  por: string;
  aoConfirmar: (cancelada: NotaFiscal) => void;
  aoVoltar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | undefined>();
  function confirmar(evento: FormEvent) {
    evento.preventDefault();
    const { nota: cancelada, erro: problema } = cancelarNota(nota, motivo, hoje, por);
    if (!cancelada) { setErro(problema); return; }
    aoConfirmar(cancelada);
  }
  return <Dialog title={`Cancelar a nota nº ${nota.numero}`} size="estreita" variant="danger" icon={<Ban size={20} />}
    description="A nota continua na lista, marcada como cancelada, e sai dos totais e do vínculo com o lançamento. Não dá para desfazer."
    onClose={aoVoltar} cancelText="Voltar"
    footer={<Button type="submit" form="form-cancelar-nota" variant="danger">Cancelar nota</Button>}>
    <form id="form-cancelar-nota" className="ui-dialog-form" onSubmit={confirmar} noValidate>
      <TextareaField label="Motivo" required maxLength={500} autoFocus value={motivo} error={erro}
        onChange={(e) => { setMotivo(e.target.value); setErro(undefined); }} placeholder="Ex.: emitida em duplicidade" />
    </form>
  </Dialog>;
}

/** Excluir a nota (PLU-361, protótipo): só para nota registrada por engano; ela some da lista. */
export function ExcluirNotaFiscal({ nota, aoConfirmar, aoVoltar }: { nota: NotaFiscal; aoConfirmar: () => void; aoVoltar: () => void }) {
  return <Dialog title="Excluir nota fiscal" size="estreita" variant="danger" icon={<Trash2 size={20} />} onClose={aoVoltar} cancelText="Voltar" cancelAutoFocus
    footer={<Button variant="danger" onClick={aoConfirmar}>Excluir nota</Button>}>
    <p className={styles.textoDoDialogo}>Excluir a nota nº {nota.numero}? Use só para nota registrada por engano.</p>
  </Dialog>;
}
