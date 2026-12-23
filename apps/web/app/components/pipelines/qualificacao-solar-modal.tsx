"use client";

import { Activity, Check, Hash, House, LayoutDashboard, Plus, SolarPanel, Upload, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { enviarDocumentoDoLead } from "../../lib/documentos-lead";
import { formatarNumero } from "../../lib/format";
import { rascunhoProjetoSolarVazio, ROTULO_INSTALACAO_SOLAR, ROTULO_TELHADO_SOLAR, validarRascunhoProjetoSolar, type RascunhoProjetoSolar } from "../../lib/projetos-solares-lead";
import { validarQualificacaoSolar } from "../../lib/qualificacao-solar";
import { CampoSolar, SelecaoSolar } from "./campos-solar";
import { DescartarSolar } from "./descartar-solar";
import { BeneficiariaSolarModal } from "./beneficiaria-solar-modal";
import { AnexoSolar, ErroSolar, FormularioSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";
import styles from "./qualificacao-solar.module.css";

/** Qualificação solar — Figma 245:116768 (desktop) / 245:116872 (mobile). */
export function QualificacaoSolarModal({ negocioId, salvando, erro, aoSalvar, aoAlterarRascunho, aoFechar }: {
  negocioId: string; salvando: boolean; erro: string | null;
  aoSalvar: (dados: RascunhoProjetoSolar) => Promise<boolean>; aoAlterarRascunho: (alterado: boolean) => void; aoFechar: () => void;
}) {
  const [dados, setDados] = useState(rascunhoProjetoSolarVazio);
  const [nomeConta, setNomeConta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erroUpload, setErroUpload] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const envioPendente = useRef(false);
  const formulario = useId();
  const alterado = Object.values(dados).some((valor) => Array.isArray(valor) ? valor.length > 0 : valor !== "");
  useEffect(() => { aoAlterarRascunho(alterado || enviando); }, [alterado, enviando, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);
  function alterar<K extends keyof RascunhoProjetoSolar>(campo: K, valor: RascunhoProjetoSolar[K]) { setDados((atual) => ({ ...atual, [campo]: valor })); }
  function pedirSaida() { if (salvando || enviando) return; if (alterado) setConfirmarSaida(true); else aoFechar(); }
  async function anexar(arquivo: File) {
    if (envioPendente.current) return;
    envioPendente.current = true; setEnviando(true); setErroUpload(null);
    try {
      const documento = await enviarDocumentoDoLead(negocioId, arquivo, "conta_de_energia");
      setNomeConta(arquivo.name); alterar("energyBillDocumentIds", [documento.id]); setErros((atuais) => { const restantes = { ...atuais }; delete restantes.energyBillDocumentIds; return restantes; });
    } catch (falha) { setErroUpload(falha instanceof Error ? falha.message : "Não foi possível anexar a conta."); }
    finally { envioPendente.current = false; setEnviando(false); }
  }
  async function confirmar() {
    if (salvando || enviando) return;
    const validacao = validarQualificacaoSolar(dados); setErros(validacao);
    if (!Object.keys(validacao).length && await aoSalvar(dados)) aoFechar();
  }
  const ocupado = salvando || enviando;
  const detalheDaConta = nomeConta || `${dados.consumerUnit.trim() ? `UC ${dados.consumerUnit.trim()} · fatura` : "Fatura"} em PDF, JPG ou PNG`;
  const modal = <>
    <ModalSolar titulo="Qualificação solar" descricao={"Confirme os dados obrigatórios (*)\npara seguir com a proposta."} icone={Zap} aoFechar={pedirSaida}
      formulario={formulario} rotuloDaAcao={salvando ? "Salvando…" : "Confirmar dados"} iconeDaAcao={Check} acaoDesabilitada={enviando} ocupado={salvando}>
      <FormularioSolar id={formulario} aoEnviar={() => void confirmar()}>
        {erro || erroUpload ? <ErroSolar>{erroUpload ?? erro}</ErroSolar> : null}
        <div className={styles.campos}>
          <div className={styles.tipo}><SelecaoSolar rotulo="Tipo de instalação *" icone={SolarPanel} valor={dados.installationType} aoAlterar={(valor) => alterar("installationType", valor as RascunhoProjetoSolar["installationType"])} erro={erros.installationType} desabilitado={ocupado} placeholder="Selecione"
            opcoes={Object.entries(ROTULO_INSTALACAO_SOLAR).map(([value, label]) => ({ value, label }))} /></div>
          <div className={styles.uc}><CampoSolar rotulo="UC principal *" icone={Hash} valor={dados.consumerUnit} aoAlterar={(valor) => alterar("consumerUnit", valor)} erro={erros.consumerUnit} desabilitado={ocupado} /></div>
          <div className={styles.consumo}><CampoSolar rotulo="Consumo da UC *" icone={Activity} sufixo="kWh/mês" inputMode="decimal" valor={dados.averageConsumptionKwh} aoAlterar={(valor) => alterar("averageConsumptionKwh", valor)} erro={erros.averageConsumptionKwh} desabilitado={ocupado} /></div>
          <div className={styles.potencia}><CampoSolar rotulo="Potência" icone={Zap} sufixo="kWp" inputMode="decimal" valor={dados.estimatedPowerKwp} aoAlterar={(valor) => alterar("estimatedPowerKwp", valor)} erro={erros.estimatedPowerKwp} desabilitado={ocupado} /></div>
          <div className={styles.telhado}><SelecaoSolar rotulo="Telhado" icone={House} valor={dados.roofType} aoAlterar={(valor) => alterar("roofType", valor as RascunhoProjetoSolar["roofType"])} erro={erros.roofType} desabilitado={ocupado} placeholder="Opcional"
            opcoes={Object.entries(ROTULO_TELHADO_SOLAR).map(([value, label]) => ({ value, label }))} /></div>
          <div className={styles.area}><CampoSolar rotulo="Área útil" icone={LayoutDashboard} sufixo="m²" inputMode="decimal" valor={dados.availableAreaM2} aoAlterar={(valor) => alterar("availableAreaM2", valor)} erro={erros.availableAreaM2} desabilitado={ocupado} /></div>
        </div>
        <AnexoSolar titulo={enviando ? "Enviando conta…" : "Anexar conta de energia *"} detalhe={detalheDaConta} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png" desabilitado={ocupado}
          aoEscolher={([arquivo]) => { if (arquivo) void anexar(arquivo); }} />
        {erros.energyBillDocumentIds ? <ErroSolar>{erros.energyBillDocumentIds}</ErroSolar> : null}
        {dados.beneficiaryUcs.length ? <ListaSolar rotulo="UCs beneficiárias">
          {dados.beneficiaryUcs.map((uc, indice) => <LinhaSolar key={uc.id} titulo={`UC beneficiária ${uc.code}`} detalhe={`${formatarNumero(uc.averageConsumptionKwh)} kWh/mês`} selo={{ texto: "Vinculada" }}
            aoRemover={() => alterar("beneficiaryUcs", dados.beneficiaryUcs.filter((item) => item.id !== uc.id))} rotuloDoRemover={`Remover beneficiária ${indice + 1}`} />)}
        </ListaSolar> : null}
        <button type="button" className={styles.novaBeneficiaria} disabled={ocupado || dados.beneficiaryUcs.length >= 50} onClick={() => setAdicionando(true)}>
          <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar beneficiária
        </button>
      </FormularioSolar>
    </ModalSolar>
    {adicionando ? <BeneficiariaSolarModal negocioId={negocioId} aoFechar={() => setAdicionando(false)} aoAdicionar={(uc) => {
      const proximas = [...dados.beneficiaryUcs, uc];
      const problema = validarRascunhoProjetoSolar({ ...dados, beneficiaryUcs: proximas }).beneficiaryUcs;
      if (problema) return problema;
      alterar("beneficiaryUcs", proximas); return null;
    }} /> : null}
    {confirmarSaida ? <DescartarSolar titulo="Descartar qualificação?" mensagem="Os dados não serão salvos. A conta já enviada continuará nos documentos do lead." aoDescartar={aoFechar} aoVoltar={() => setConfirmarSaida(false)} /> : null}
  </>;
  return typeof document === "undefined" ? null : createPortal(modal, document.body);
}
