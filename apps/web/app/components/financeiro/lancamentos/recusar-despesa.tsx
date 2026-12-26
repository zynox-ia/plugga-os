"use client";

import type { AcaoDoLancamento } from "@plugga/shared";
import { Flag, Undo2, X } from "lucide-react";
import { useState } from "react";

import { CampoDeTexto } from "../../clientes/base/modal-padrao";
import { acaoDoCancelamento, acaoDoEstorno, motivoDaRecusa, TEXTOS_DA_RECUSA, TEXTOS_DO_CANCELAMENTO } from "../../../lib/janelas-do-lancamento";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { CampoDeCategoria } from "../tarefas/campo-de-categoria";
import estilos from "./popups-da-despesa.module.css";

/**
 * Recusar despesa (Figma 02H, desktop 378:313574 e celular 378:313941): o pop-up vermelho com o campo Motivo. O motivo é uma lista em que se
 * digita: os já usados vêm das opções (`motivosDeRecusa`, nada fixo no código) e, se o nome não existe, oferece "Criar motivo". Não há
 * observação. `aoRecusar` devolve o problema em texto ou nulo.
 */
export function RecusarDespesa({ motivosJaUsados, aoRecusar, aoVoltar }: {
  motivosJaUsados: readonly string[];
  aoRecusar: (motivo: string) => Promise<string | null>;
  aoVoltar: () => void;
}) {
  const textos = TEXTOS_DA_RECUSA;
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [erroDoMotivo, setErroDoMotivo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function recusar() {
    if (enviando) return;
    const conferido = motivoDaRecusa(motivo);
    setErroDoMotivo(conferido.erro ?? null); setErro(null);
    if (!conferido.motivo) return;
    setEnviando(true);
    const falha = await aoRecusar(conferido.motivo);
    setEnviando(false);
    if (falha) setErro(falha);
  }

  return <PopupPadrao titulo={textos.titulo} mensagem={<>Ela sai das contas a pagar e o<br />motivo fica guardado.</>} tom="perigo" icone={X}
    rotuloDoVoltar="Voltar" rotuloDaAcao={enviando ? textos.acaoEmCurso : textos.acao} iconeDaAcao={X} acaoDesabilitada={enviando}
    aoConfirmar={() => void recusar()} aoVoltar={() => { if (!enviando) aoVoltar(); }}>
    <div className={estilos.campo}>
      <CampoDeCategoria id="motivo-da-recusa" rotulo="Motivo" icone={Flag} valor={motivo} existentes={motivosJaUsados} aoMudar={(v) => { setMotivo(v); setErroDoMotivo(null); }}
        rotuloDoCriar="Criar motivo" semOpcao={false} placeholder="Selecione ou digite o motivo" rotuloDaLista="Motivos" comSeta maximo={120}
        textoVazio="Nenhum motivo ainda: digite para criar." desabilitado={enviando} erro={erroDoMotivo} />
    </div>
    {erro ? <p className={estilos.falha} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}

export function EstornarPagamento({ codigo, pagamentoVisto, aoEstornar, aoVoltar }: {
  codigo: string;
  pagamentoVisto: string;
  aoEstornar: (acao: Extract<AcaoDoLancamento, { acao: "estornar_pagamento" }>) => Promise<string | null>;
  aoVoltar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { corpo, erro: problema } = acaoDoEstorno(pagamentoVisto, motivo);

  async function confirmar() {
    if (enviando || !corpo) return;
    setEnviando(true);
    setErro(await aoEstornar(corpo));
    setEnviando(false);
  }

  return <PopupPadrao titulo="Estornar pagamento?" mensagem={`A despesa ${codigo} volta a aguardar pagamento.`} tom="perigo" icone={Undo2}
    rotuloDoVoltar="Voltar" rotuloDaAcao={enviando ? "Estornando…" : "Estornar pagamento"} iconeDaAcao={Undo2} acaoDesabilitada={enviando || !corpo}
    aoConfirmar={() => void confirmar()} aoVoltar={() => { if (!enviando) aoVoltar(); }}>
    <div className={estilos.campo}>
      <CampoDeTexto id="motivo-do-estorno" rotulo="Motivo" required value={motivo} maxLength={500} disabled={enviando}
        placeholder="Digite o motivo" onChange={(e) => setMotivo(e.target.value)} erro={motivo ? problema : null} />
    </div>
    {erro ? <p className={estilos.falha} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}

export function CancelarDespesaAprovada({ dePedido, aoCancelar, aoVoltar }: {
  dePedido: boolean;
  aoCancelar: (acao: Extract<AcaoDoLancamento, { acao: "cancelar" }>) => Promise<string | null>;
  aoVoltar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const acao = acaoDoCancelamento(dePedido, motivo);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function cancelar() {
    if (enviando || !acao) return;
    setErro(null); setEnviando(true);
    const falha = await aoCancelar(acao);
    setEnviando(false);
    if (falha) setErro(falha);
  }

  return <PopupPadrao titulo={TEXTOS_DO_CANCELAMENTO.titulo} mensagem="Ela sai das contas a pagar." tom="perigo" icone={X}
    rotuloDoVoltar="Voltar" rotuloDaAcao={enviando ? TEXTOS_DO_CANCELAMENTO.acaoEmCurso : TEXTOS_DO_CANCELAMENTO.acao} iconeDaAcao={X} acaoDesabilitada={enviando || !acao}
    aoConfirmar={() => void cancelar()} aoVoltar={() => { if (!enviando) aoVoltar(); }}>
    {dePedido ? <div className={estilos.campo}>
      <CampoDeTexto id="motivo-do-cancelamento" rotulo="Motivo" required value={motivo} maxLength={500} disabled={enviando}
        placeholder="Digite o motivo" onChange={(e) => setMotivo(e.target.value)} />
    </div> : null}
    {erro ? <p className={estilos.falha} role="alert">{erro}</p> : null}
  </PopupPadrao>;
}
