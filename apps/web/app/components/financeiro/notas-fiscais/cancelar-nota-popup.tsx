"use client";

import { Flag, X } from "lucide-react";
import { useEffect, useState } from "react";

import type { NotaFiscal } from "../../../lib/notas-fiscais";
import { cancelarNotaNaApi, opcoesDasNotas } from "../../../lib/notas-fiscais-api";
import { avisoDaNotaCancelada, linhasDoCancelamento, motivoDoCancelamento, TAMANHO_DO_MOTIVO_NO_CAMPO } from "../../../lib/notas-fiscais-janelas";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { CampoDeCategoria } from "../tarefas/campo-de-categoria";
import estilos from "./popups-da-nota.module.css";
import { recusaDaApi } from "../../../lib/recusa-da-api";

/**
 * Cancelar nota (Figma 05G): o pop-up vermelho com o campo Motivo, obrigatório. O motivo é uma lista em que se digita: os já usados vêm das opções da
 * API (`motivosDeCancelamento`, nada fixo no código) e, se o nome não existe, oferece "Criar motivo". A nota continua na lista, cancelada, fora dos
 * totais e solta do lançamento. Ao cancelar, chama `aoConcluido` com o aviso que a página mostra e fecha.
 */
export function CancelarNotaPopup({ nota, aoFechar, aoConcluido }: {
  nota: NotaFiscal;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const { primeira, segunda } = linhasDoCancelamento(nota);
  const [motivos, setMotivos] = useState<readonly string[]>([]);
  const [motivo, setMotivo] = useState("");
  const [erroDoMotivo, setErroDoMotivo] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Os motivos já usados pela equipe; se a leitura falhar, o campo continua servindo: a pessoa digita e cria o motivo.
  useEffect(() => {
    const aborto = new AbortController();
    void opcoesDasNotas({ tipo: nota.tipo, empresa: nota.empresa, contraparteId: nota.contraparte.id }, aborto.signal).then((r) => {
      if (!aborto.signal.aborted && r.ok) setMotivos(r.dados.motivosDeCancelamento ?? []);
    });
    return () => aborto.abort();
  }, [nota]);

  async function cancelar() {
    if (enviando) return;
    const conferido = motivoDoCancelamento(motivo);
    setErroDoMotivo(conferido.erro ?? null);
    setFalha(null);
    if (!conferido.motivo) return;
    setEnviando(true);
    const r = await cancelarNotaNaApi(nota.id, conferido.motivo);
    if (r.ok) { aoConcluido(avisoDaNotaCancelada(nota)); aoFechar(); return; }
    setEnviando(false);
    const recusa = recusaDaApi(r.erro, ["motivo"]);
    setErroDoMotivo(recusa.porCampo.motivo ?? null);
    setFalha(recusa.geral);
  }

  return <PopupPadrao titulo="Cancelar esta nota?" mensagem={<>{primeira}<br />{segunda}</>} tom="perigo" icone={X} mensagemCompacta rotuloDoVoltar="Voltar"
    rotuloDaAcao={enviando ? "Cancelando…" : "Cancelar nota"} iconeDaAcao={X} acaoDesabilitada={enviando} aoConfirmar={() => void cancelar()} aoVoltar={() => { if (!enviando) aoFechar(); }}>
    <div className={estilos.campo}>
      <CampoDeCategoria id="motivo-do-cancelamento" rotulo="Motivo" icone={Flag} valor={motivo} existentes={motivos} aoMudar={(v) => { setMotivo(v); setErroDoMotivo(null); }}
        rotuloDoCriar="Criar motivo" semOpcao={false} placeholder="Selecione ou digite o motivo" rotuloDaLista="Motivos" comSeta maximo={TAMANHO_DO_MOTIVO_NO_CAMPO}
        textoVazio="Nenhum motivo ainda: digite para criar." desabilitado={enviando} erro={erroDoMotivo} />
    </div>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </PopupPadrao>;
}
