"use client";

import type { ClientDetail } from "@plugga/shared";
import { ArrowRight, Building, Calendar, Check, FileText, IdCard, Upload, User, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";

import { createContract } from "../../../lib/commercial-client";
import { FecharModal, Modal } from "../../modal";
import { estilosDoModal as base, CampoPadrao } from "../base/modal-padrao";
import { mascaraDocumento } from "../base/mascaras";
import estilos from "./novo-contrato-modal.module.css";

/**
 * A leitura do PDF por IA ainda não tem serviço na API (a `ia-assinatura` é só o login da conta de IA, restrito a desenvolvedor).
 * Enquanto for `false`, o passo "Análise com IA" informa isso em vez de simular progresso ou dados.
 */
const ANALISE_COM_IA_DISPONIVEL = false;

const LIMITE_DO_PDF = 25 * 1024 * 1024;
const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const PASSOS = [
  { numero: "01", rotulo: "Enviar contrato", curto: "Enviar" },
  { numero: "02", rotulo: "Análise com IA", curto: "Análise" },
  { numero: "03", rotulo: "Revisão", curto: "Revisão" },
] as const;

const SUBTITULO = [
  "Envie o PDF do contrato.",
  "Análise por IA ainda indisponível.",
  "Revise os dados e confirme.",
] as const;

function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Meio-dia em Manaus (UTC−4): a data escolhida não escorrega de dia ao virar UTC. */
function isoDoDia(dia: string): string {
  return new Date(`${dia}T12:00:00-04:00`).toISOString();
}

/**
 * CRM / 05E · Novo contrato (Figma 330:336370 Enviar PDF · 330:339923 Análise com IA · 333:341206 Revisão; mobile 330:337128 / 330:340695 / 333:342057).
 * A API de contratos só grava cliente, datas, responsável e próxima ação: nome, PDF, valor e proposta não têm campo, e a análise por IA não tem serviço.
 */
export function NovoContratoModal({ cliente, aoFechar, aoCriar }: { cliente: ClientDetail; aoFechar: () => void; aoCriar: () => void }) {
  const id = useId();
  const entradaDeArquivo = useRef<HTMLInputElement>(null);
  const [passo, setPasso] = useState(0);
  const [nome, setNome] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erroDoArquivo, setErroDoArquivo] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [assinarAte, setAssinarAte] = useState("");
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const ehPj = cliente.personType === "pj";
  const documento = cliente.document ? mascaraDocumento(cliente.document, cliente.personType) : "";

  function escolherArquivo(candidato: File | undefined) {
    if (!candidato) return;
    const ehPdf = candidato.type === "application/pdf" || /\.pdf$/i.test(candidato.name);
    if (!ehPdf) { setArquivo(null); setErroDoArquivo("Escolha um arquivo em PDF."); return; }
    if (candidato.size > LIMITE_DO_PDF) { setArquivo(null); setErroDoArquivo("O PDF passa de 25 MB."); return; }
    setErroDoArquivo(null);
    setArquivo(candidato);
  }

  function soltar(evento: DragEvent<HTMLButtonElement>) {
    evento.preventDefault();
    setArrastando(false);
    escolherArquivo(evento.dataTransfer.files[0]);
  }

  async function criar() {
    if (criando) return;
    setCriando(true);
    setErro(null);
    const resposta = await createContract({ clientId: cliente.id, ...(assinarAte ? { nextActionAt: isoDoDia(assinarAte) } : {}) });
    setCriando(false);
    if (!resposta.ok) { setErro(resposta.message || "Não foi possível criar o contrato."); return; }
    aoCriar();
  }

  const ultimo = passo === PASSOS.length - 1;

  return (
    <Modal rotulo="Novo contrato" className={estilos.dialogo} saidaAnimada={false} aoFechar={aoFechar}>
      <div className={estilos.alca} aria-hidden="true" />
      <div className={estilos.cabecalho}>
        <span className={estilos.icone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
        <div className={estilos.titulos}>
          <h2>Novo contrato</h2>
          <p>{SUBTITULO[passo]}</p>
        </div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
      </div>

      <ol className={estilos.passos} aria-label="Etapas do novo contrato">
        {PASSOS.map((item, indice) => (
          <li key={item.numero} className={estilos.passo} data-estado={indice === passo ? "atual" : indice < passo ? "feito" : "futuro"} aria-current={indice === passo ? "step" : undefined}>
            <span className={estilos.passoNumero}>{item.numero}</span>
            <span className={estilos.passoRotulo}><span className={estilos.rotuloLongo}>{item.rotulo}</span><span className={estilos.rotuloCurto}>{item.curto}</span></span>
          </li>
        ))}
      </ol>

      <div className={estilos.corpo} data-passo={passo + 1}>
        {passo === 0 ? (
          <>
            <CampoPadrao id={`${id}-nome`} rotulo="Nome do contrato" icone={FileText}>
              <input id={`${id}-nome`} className={base.entrada} value={nome} maxLength={120} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
            </CampoPadrao>
            <input ref={entradaDeArquivo} type="file" accept="application/pdf,.pdf" hidden aria-label="Arquivo do contrato em PDF" onChange={(evento) => { escolherArquivo(evento.target.files?.[0]); evento.target.value = ""; }} />
            <button type="button" className={estilos.zona} data-arrastando={arrastando ? "true" : undefined} data-erro={erroDoArquivo ? "true" : undefined}
              onClick={() => entradaDeArquivo.current?.click()}
              onDragOver={(evento) => { evento.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={soltar}>
              <span className={estilos.zonaIcone} aria-hidden="true"><Upload size={22} {...ICONE} /></span>
              <span className={estilos.zonaTitulo}>{arquivo ? "Trocar o PDF" : "Arraste o contrato em PDF aqui"}</span>
              <span className={estilos.zonaTexto}>ou clique para selecionar · PDF até 25 MB</span>
              {arquivo ? <span className={estilos.arquivo}><FileText size={14} {...ICONE} /><span>{arquivo.name}</span><small>{tamanhoLegivel(arquivo.size)}</small></span> : null}
            </button>
            {erroDoArquivo ? <p className={estilos.erroDoArquivo} role="alert">{erroDoArquivo}</p> : null}
          </>
        ) : null}

        {passo === 1 ? (
          <div className={estilos.analise} data-disponivel={ANALISE_COM_IA_DISPONIVEL ? "true" : "false"}>
            <span className={estilos.documento} aria-hidden="true"><i /><b /><b /><b /><b /><b /><b /></span>
            <div className={estilos.analiseTexto}>
              {arquivo ? <span className={estilos.analiseArquivo}><FileText size={12} {...ICONE} /><span>{arquivo.name}</span></span> : null}
              <h3>Análise indisponível</h3>
              <p>Ainda não há serviço de leitura de contratos por IA. Preencha os dados na próxima etapa.</p>
            </div>
          </div>
        ) : null}

        {passo === 2 ? (
          <>
            <CampoPadrao id={`${id}-nome-final`} rotulo="Nome do contrato" icone={FileText}>
              <input id={`${id}-nome-final`} className={base.entrada} value={nome} maxLength={120} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
            </CampoPadrao>
            <CampoPadrao id={`${id}-contratante`} rotulo="Contratante" icone={ehPj ? Building : User}>
              <input id={`${id}-contratante`} className={base.entrada} value={cliente.legalName ?? cliente.name} readOnly />
            </CampoPadrao>
            <div className={estilos.duplo}>
              <CampoPadrao id={`${id}-documento`} rotulo={ehPj ? "CNPJ" : "CPF"} icone={IdCard}>
                <input id={`${id}-documento`} className={base.entrada} value={documento} placeholder="Não informado" readOnly />
              </CampoPadrao>
              <CampoPadrao id={`${id}-assinar-ate`} rotulo="Assinar até" icone={Calendar}>
                <input id={`${id}-assinar-ate`} type="date" className={base.entrada} value={assinarAte} onChange={(evento) => setAssinarAte(evento.target.value)} />
              </CampoPadrao>
            </div>
            <p className={estilos.aviso} role="note">Só o cliente e a data de assinatura são gravados. Nome e PDF ainda não têm campo na API de contratos.</p>
            {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
          </>
        ) : null}
      </div>

      <div className={estilos.rodape}>
        {passo === 0 ? (
          <FecharModal>{(fechar) => <button type="button" className={base.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
        ) : (
          <button type="button" className={base.texto} disabled={criando} onClick={() => setPasso(passo - 1)}>Voltar</button>
        )}
        {ultimo ? (
          <button type="button" className={`${base.primario} ${estilos.principal}`} disabled={criando} onClick={() => void criar()}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{criando ? "Criando…" : "Criar contrato"}
          </button>
        ) : (
          <button type="button" className={`${base.primario} ${estilos.principal}`} onClick={() => setPasso(passo + 1)}>
            <ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{passo === 0 ? "Continuar" : "Revisar dados"}
          </button>
        )}
      </div>
    </Modal>
  );
}
