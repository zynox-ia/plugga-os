"use client";

import type { Deal, DealTransitionOrigin, Pipeline } from "@plugga/shared";
import { useState, type ReactNode } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { hojeNoFuso, negocioConvertido, valorCurto } from "../../lib/negocios";
import { processoSolarAtivo } from "../../lib/processo-solar";
import { CircleX, Flag, MessageSquare, X } from "lucide-react";

import { Modal } from "../modal";
import { Checkbox } from "../ui";
import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { CampoSolar, DataSolar, SelecaoSolar } from "./campos-solar";
import { GanhoSolar } from "./ganho-solar";
import { Icone } from "./icones";
import { ErroSolar } from "./modal-solar";

type Props = { pipeline: Pipeline; negocio: Deal; origem?: DealTransitionOrigin; aoConcluir: (negocio: Deal) => void; aoFechar: () => void };

function Topo({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children?: ReactNode }) {
  return (
    <div className="modal-topo">
      <div>
        <h2>{titulo}</h2>
        {children}
      </div>
      <button className="botao-fechar config-botao-fechar" type="button" aria-label="Fechar" onClick={aoFechar}>
        <Icone nome="x" />
      </button>
    </div>
  );
}

function Resumo({ negocio }: { negocio: Deal }) {
  return (
    <p className="resumo-encerramento">
      <b>{negocio.title}</b> · {negocio.lead.name}
      {negocio.value ? ` · ${valorCurto(Number(negocio.value))}` : ""}
    </p>
  );
}

/** Ganho encerra o negócio na etapa em que ele está; não tem volta pela tela. */
export function GanhoDoNegocio(props: Props) {
  // Com o processo Solar ativo, o ganho segue o fluxo do Figma (245:118853): criar ou vincular o cliente.
  return processoSolarAtivo(props.pipeline) ? <GanhoSolar {...props} /> : <GanhoGenerico {...props} />;
}

function GanhoGenerico({ pipeline, negocio, origem = "quadro", aoConcluir, aoFechar }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [converterEmCliente, setConverterEmCliente] = useState(!negocioConvertido(negocio));

  async function confirmar() {
    setEnviando(true);
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/ganho`, "POST", { convertToClient: converterEmCliente, version: negocio.version, origin: origem });
    setEnviando(false);
    if (resposta.ok) aoConcluir(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  return (
    <Modal rotulo={`Marcar como ${pipeline.wonLabel}`} largura="estreita" aoFechar={aoFechar}>
      <Topo titulo={`Marcar como ${pipeline.wonLabel}`} aoFechar={aoFechar} />
      <div className="modal-corpo">
        <div className="desfecho-confirmacao desfecho-confirmacao--ganho">
          <Icone nome="trofeu" tamanho={22} />
          <Resumo negocio={negocio} />
        </div>
        <p className="dica">O negócio sai do quadro e fica na Lista, com a situação {pipeline.wonLabel}.</p>
        {!negocioConvertido(negocio) ? (
          <Checkbox
            label="Deseja converter este lead em cliente?"
            checked={converterEmCliente}
            onChange={(evento) => setConverterEmCliente(evento.target.checked)}
          />
        ) : null}
        {erro ? (
          <p className="aviso aviso--erro" role="alert">
            {erro}
          </p>
        ) : null}
      </div>
      <div className="modal-rodape">
        <button className="button button--secondary" type="button" onClick={aoFechar}>
          Cancelar
        </button>
        <button className="button button--ganho" type="button" disabled={enviando} onClick={confirmar}>
          <Icone nome="check" /> {enviando ? "Salvando…" : `Confirmar ${pipeline.wonLabel}`}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Perdido exige motivo. Se o motivo pede, a data para revisitar (o Figma não a desenha; sai quando a API aceitar a perda sem ela).
 * Pop-up de confirmação (Figma 245:101153 desktop, 245:101233 mobile): ícone de perigo, motivo, observação.
 */
export function PerdaDoNegocio({ pipeline, negocio, origem = "quadro", aoConcluir, aoFechar, sobreFicha = false }: Props & { /** Aberto por cima da ficha do lead (Figma 03A): fundo mais escuro. Também vale quando a origem é "ficha". */ sobreFicha?: boolean }) {
  const [motivoId, setMotivoId] = useState<string | null>(null);
  const [revisita, setRevisita] = useState("");
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const motivo = pipeline.lossReasons.find((m) => m.id === motivoId) ?? null;
  const hoje = hojeNoFuso();

  async function confirmar() {
    if (enviando) return;
    if (!motivo) return setErro({ mensagem: "Escolha o motivo da perda.", porCampo: { lossReasonId: "obrigatório" } });
    if (motivo.asksRevisitDate && !revisita) return setErro({ mensagem: "Este motivo pede a data para revisitar.", porCampo: { revisitOn: "obrigatório" } });
    setEnviando(true);
    setErro(null);
    const resposta = await enviar<Deal>(`/api/leads/${negocio.id}/perda`, "POST", { lossReasonId: motivo.id, revisitOn: revisita, note: nota, version: negocio.version, origin: origem });
    setEnviando(false);
    if (resposta.ok) aoConcluir(resposta.dados);
    else setErro(resposta.erro);
  }

  const semMotivos = pipeline.lossReasons.length === 0;
  return (
    <PopupDeConfirmacao
      titulo={`Marcar como ${pipeline.lostLabel.toLowerCase()}`}
      mensagem={<>A oportunidade sairá do quadro<br />de negócios abertos.</>}
      tom="perigo"
      icone={CircleX}
      rotuloDoVoltar="Cancelar"
      rotuloDaAcao={enviando ? "Salvando…" : "Registrar perda"}
      iconeDaAcao={X}
      acaoDesabilitada={enviando || semMotivos}
      aoConfirmar={() => void confirmar()}
      aoVoltar={aoFechar}
      sobreFicha={sobreFicha || origem === "ficha"}
    >
      {semMotivos ? (
        <ErroSolar>Este pipeline ainda não tem motivos de perda. Peça ao gestor para cadastrá-los em Configurar pipelines.</ErroSolar>
      ) : (
        <SelecaoSolar rotulo="Motivo" icone={Flag} valor={motivoId ?? undefined} aoAlterar={setMotivoId} placeholder="Escolha o motivo"
          opcoes={pipeline.lossReasons.map((m) => ({ value: m.id, label: m.name }))} erro={erro?.porCampo.lossReasonId ? "Escolha o motivo da perda." : undefined} />
      )}
      {motivo?.asksRevisitDate ? (
        <DataSolar rotulo="Revisitar em" valor={revisita} aoAlterar={setRevisita} min={hoje} erro={erro?.porCampo.revisitOn ? "Informe a data para revisitar." : undefined} />
      ) : null}
      <CampoSolar rotulo="Observação" icone={MessageSquare} valor={nota} aoAlterar={setNota} maxLength={500} />
      {erro && !erro.porCampo.lossReasonId ? <ErroSolar>{erro.mensagem}</ErroSolar> : null}
    </PopupDeConfirmacao>
  );
}
