"use client";

import { FileText, Paperclip, Save, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import { consumoDosMeses } from "../../../lib/propostas-solar";
import { fasesPossiveis, ROTULO_DAS_FASES, trocarFases, type ContaDeEnergia } from "../../../lib/propostas-contas";
import { FecharModal, Modal } from "../../modal";
import { CampoDeNumero } from "./campos";
import { MenuSuspenso } from "./menu-suspenso";
import styles from "./modal-conta.module.css";

const VINCULOS = [{ value: "principal", label: "Principal" }, { value: "beneficiaria", label: "Beneficiária" }] as const;

/**
 * "Adicionar conta" (Figma 07C, 245:78352): a unidade consumidora, o vínculo, a distribuidora, a ligação, o consumo médio, a tarifa
 * e o anexo da fatura (só o nome do arquivo fica no protótipo). Também edita uma conta que já está na lista.
 */
export function ModalConta({ conta, projeto, aoSalvar, aoRemover, aoFechar }: {
  /** A conta a editar, ou a conta nova já preenchida com o que a cidade traz. */
  conta: ContaDeEnergia;
  projeto: string;
  aoSalvar: (conta: ContaDeEnergia) => void;
  aoRemover?: (() => void) | undefined;
  aoFechar: () => void;
}) {
  const id = useId();
  const [nome, setNome] = useState(conta.nome);
  const [vinculo, setVinculo] = useState<"principal" | "beneficiaria">(conta.vinculo ?? "principal");
  const [distribuidora, setDistribuidora] = useState(conta.distribuidora);
  const [fases, setFases] = useState(conta.fases);
  const mediaDosMeses = conta.modoDeConsumo === "meses" ? Math.round(consumoDosMeses(conta.consumoMeses).media) : conta.consumoMedioKwh;
  const [consumo, setConsumo] = useState(mediaDosMeses);
  const [mexeuNoConsumo, setMexeuNoConsumo] = useState(false);
  const [tarifa, setTarifa] = useState(conta.tarifa);
  const [fatura, setFatura] = useState(conta.faturaNome ?? "");
  const [tentou, setTentou] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  function salvar() {
    setTentou(true);
    if (!(consumo > 0) || !(tarifa > 0)) return;
    const base = fases === conta.fases ? conta : trocarFases(conta, fases);
    const comConsumo = mexeuNoConsumo || conta.modoDeConsumo === "media" ? { modoDeConsumo: "media" as const, consumoMedioKwh: consumo } : {};
    aoSalvar({ ...base, ...comConsumo, nome: nome.trim() || conta.nome, vinculo, distribuidora: distribuidora.trim(), tarifa, ...(fatura ? { faturaNome: fatura } : {}) });
  }

  return <Modal rotulo={aoRemover ? "Editar conta" : "Adicionar conta"} aoFechar={aoFechar} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.corpo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true"><FileText size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={styles.titulos}>
          <h2>{aoRemover ? "Editar conta" : "Adicionar conta"}</h2>
          <p>{projeto}</p>
        </div>
        <FecharModal>{() => <button type="button" className={styles.fechar} aria-label="Fechar" onClick={aoFechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.campos}>
        <div className={styles.campo}><label htmlFor={`${id}-uc`}>Unidade consumidora</label>
          <input id={`${id}-uc`} className={styles.caixa} value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} /></div>
        <Seletor rotulo="Vínculo" valor={vinculo} opcoes={VINCULOS} aoMudar={(v) => setVinculo(v as typeof vinculo)} />
        <div className={styles.campo}><label htmlFor={`${id}-dist`}>Distribuidora</label>
          <input id={`${id}-dist`} className={styles.caixa} value={distribuidora} maxLength={60} onChange={(e) => setDistribuidora(e.target.value)} /></div>
        <Seletor rotulo="Ligação" valor={fases} opcoes={fasesPossiveis.map((f) => ({ value: f, label: ROTULO_DAS_FASES[f] }))} aoMudar={(f) => setFases(f as typeof fases)} />
        <CampoDeNumero variante="plano" rotulo="Consumo médio" valor={consumo} sufixo="kWh/mês" max={10_000_000} erro={tentou && !(consumo > 0) ? "Informe o consumo." : undefined}
          aoMudar={(v) => { setConsumo(v); setMexeuNoConsumo(true); }} />
        <CampoDeNumero variante="plano" rotulo="Tarifa" valor={tarifa} prefixo="R$" sufixo="por kWh" casas={4} max={100} erro={tentou && !(tarifa > 0) ? "Informe a tarifa." : undefined} aoMudar={setTarifa} />
      </div>
      <input ref={arquivo} type="file" accept="application/pdf,image/*" hidden aria-label="Arquivo da fatura" onChange={(e) => setFatura(e.target.files?.[0]?.name ?? "")} />
      <button type="button" className={styles.anexar} onClick={() => arquivo.current?.click()}>
        <span className={styles.anexarTitulo}><Paperclip size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{fatura ? "Trocar fatura" : "Anexar fatura"}</span>
        <span className={styles.anexarSub}>{fatura || "PDF ou imagem da conta de energia"}</span>
      </button>
      <footer className={styles.rodape}>
        {aoRemover ? <button type="button" className={styles.remover} onClick={aoRemover}>Remover conta</button> : null}
        <button type="button" className={styles.cancelar} onClick={aoFechar}>Cancelar</button>
        <button type="button" className={styles.salvar} onClick={salvar}><Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Salvar conta</button>
      </footer>
    </div>
  </Modal>;
}

function Seletor({ rotulo, valor, opcoes, aoMudar }: { rotulo: string; valor: string; opcoes: readonly { value: string; label: string }[]; aoMudar: (v: string) => void }) {
  const id = useId();
  return <div className={styles.campo}>
    <label id={id}>{rotulo}</label>
    <MenuSuspenso rotulo={rotulo} opcoes={opcoes} valor={valor} aoEscolher={aoMudar} noDialogo classeDoPainel={styles.painel}
      gatilho={(props, aberto) => <button {...props} aria-labelledby={`${id}-v ${id}`} className={styles.caixa} data-aberto={aberto || undefined}>
        <span id={`${id}-v`} className={styles.valor}>{opcoes.find((o) => o.value === valor)?.label}</span>
        <svg className={styles.seta} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>} />
  </div>;
}
