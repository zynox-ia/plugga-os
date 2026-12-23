"use client";

import {
  Activity, BrickWall, Banknote, Building2, CircleHelp, FileText, Grid2x2, Hash, House, LandPlot,
  LayoutDashboard, PanelTop, Pencil, Plus, Save, SolarPanel, Square, Tractor, Trash2, Upload, Waves, X, Zap, ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listLeadDocumentsResponseSchema, type LeadSolarInstallationType, type LeadSolarProject, type LeadSolarRoofType } from "@plugga/shared";
import { enviar } from "../../lib/clientes";
import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO, tamanhoDocumento, validarArquivoDocumento } from "../../lib/documentos-lead";
import {
  projetoParaRascunho,
  ROTULO_INSTALACAO_SOLAR,
  ROTULO_TELHADO_SOLAR,
  rascunhoProjetoSolarVazio,
  validarRascunhoProjetoSolar,
  type RascunhoProjetoSolar,
} from "../../lib/projetos-solares-lead";
import { FecharModal, Modal } from "../modal";
import { CaixaDeTexto, CampoDaFicha, SeletorDaFicha, useIdsDosCampos } from "./campos-da-ficha";
import styles from "./novo-projeto-solar-modal.module.css";

type ContaLocal = { id: string; nome: string; tamanho: string; documentoId?: string; estado: "enviando" | "pronto" | "erro"; erro?: string };

const ICONE_INSTALACAO: Record<LeadSolarInstallationType, LucideIcon> = { residential: House, commercial: Building2, rural: Tractor };
const ICONE_TELHADO: Record<LeadSolarRoofType, LucideIcon> = {
  metalico: PanelTop, ceramico: BrickWall, fibra: Waves, cimento: Square, laje: Grid2x2, solo: LandPlot, outro: CircleHelp,
};
const OPCOES_INSTALACAO = (Object.keys(ROTULO_INSTALACAO_SOLAR) as LeadSolarInstallationType[]).map((valor) => ({ valor, rotulo: ROTULO_INSTALACAO_SOLAR[valor], icone: ICONE_INSTALACAO[valor] }));
const OPCOES_TELHADO = (Object.keys(ROTULO_TELHADO_SOLAR) as LeadSolarRoofType[]).map((valor) => ({ valor, rotulo: ROTULO_TELHADO_SOLAR[valor], icone: ICONE_TELHADO[valor] }));
/** Campos da etapa 1 (Dados do projeto); os demais erros pertencem à etapa 2. */
const CAMPOS_ETAPA_1 = ["installationType", "averageConsumptionKwh", "roofType", "availableAreaM2", "estimatedPowerKwp", "estimatedInvestment"];
const ICONE_BOTAO = { size: 16, strokeWidth: 1.4, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function contasDoProjeto(projeto?: LeadSolarProject): ContaLocal[] {
  return (projeto?.energyBillDocumentIds ?? []).map((documentoId, indice) => ({
    id: documentoId,
    documentoId,
    nome: `Conta de energia ${indice + 1}`,
    tamanho: "Anexada",
    estado: "pronto" as const,
  }));
}

export function NovoProjetoSolarModal({
  negocioId,
  projeto,
  salvando,
  erro,
  aoSalvar,
  aoAlterarRascunho,
  aoFechar,
}: {
  negocioId: string;
  projeto?: LeadSolarProject;
  /** Lead na Qualificação: salvar exige a conta de energia e avança para Cotações/Proposta. */
  naQualificacao?: boolean;
  salvando: boolean;
  erro: string | null;
  aoSalvar: (rascunho: RascunhoProjetoSolar) => Promise<boolean>;
  aoAlterarRascunho: (alterado: boolean) => void;
  aoFechar: () => void;
}) {
  const editando = !!projeto;
  const id = useIdsDosCampos();
  const [inicial] = useState(() => (projeto ? projetoParaRascunho(projeto) : rascunhoProjetoSolarVazio()));
  const [dados, setDados] = useState(inicial);
  const [contas, setContas] = useState<ContaLocal[]>(() => contasDoProjeto(projeto));
  const [erros, setErros] = useState<Record<string, string>>({});
  const [etapa, setEtapa] = useState<1 | 2>(1);
  const [arrastando, setArrastando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const arrastos = useRef(0);
  const ocupado = salvando || contas.some((conta) => conta.estado === "enviando");
  const [contasIndisponiveis, setContasIndisponiveis] = useState<Set<string>>(new Set());
  const [erroDisponibilidade, setErroDisponibilidade] = useState(false);
  const [tentativaDisponibilidade, setTentativaDisponibilidade] = useState(0);

  // Referência já persistida (hidratada de contasDoProjeto) pode ter sido reclassificada ou
  // arquivada depois: o servidor preserva, mas a ficha avisa (PLU-313) sem travar o salvamento.
  // Falha aqui (rede, HTTP, resposta inválida) nunca vira "disponível" em silêncio: o aviso de
  // "não foi possível verificar" é explícito, porque o servidor agora aceita salvar uma conta já
  // persistida mesmo indisponível — sem o aviso, o usuário salvaria sem saber do risco.
  useEffect(() => {
    if (!editando) return;
    const controller = new AbortController();
    setErroDisponibilidade(false);
    void enviar<unknown>(`/api/leads/${negocioId}/documentos`, "GET", undefined, controller.signal).then((resposta) => {
      if (controller.signal.aborted) return;
      if (!resposta.ok) { setErroDisponibilidade(true); return; }
      const lista = listLeadDocumentsResponseSchema.safeParse(resposta.dados);
      if (!lista.success) { setErroDisponibilidade(true); return; }
      const disponiveis = new Set(lista.data.documents.filter((doc) => doc.category === "conta_de_energia" && !doc.archivedAt).map((doc) => doc.id));
      setContasIndisponiveis(new Set(contasDoProjeto(projeto).map((conta) => conta.documentoId!).filter((idConta) => !disponiveis.has(idConta))));
    }).catch(() => { if (!controller.signal.aborted) setErroDisponibilidade(true); });
    return () => controller.abort();
  }, [editando, negocioId, tentativaDisponibilidade]);

  useEffect(() => {
    aoAlterarRascunho(JSON.stringify(dados) !== JSON.stringify(inicial) || contas.length > 0);
  }, [dados, inicial, contas, aoAlterarRascunho]);
  useEffect(() => () => aoAlterarRascunho(false), [aoAlterarRascunho]);

  function alterar<K extends keyof RascunhoProjetoSolar>(campo: K, valor: RascunhoProjetoSolar[K]) {
    setDados((atual) => ({ ...atual, [campo]: valor }));
  }

  async function anexar(arquivos: File[]) {
    for (const arquivo of arquivos) {
      const localId = crypto.randomUUID();
      const invalido = validarArquivoDocumento(arquivo);
      if (invalido) {
        setContas((atuais) => [...atuais, { id: localId, nome: arquivo.name, tamanho: tamanhoDocumento(arquivo.size), estado: "erro", erro: invalido }]);
        continue;
      }
      setContas((atuais) => [...atuais, { id: localId, nome: arquivo.name, tamanho: tamanhoDocumento(arquivo.size), estado: "enviando" }]);
      try {
        const documento = await enviarDocumentoDoLead(negocioId, arquivo, "conta_de_energia");
        setContas((atuais) => atuais.map((item) => item.id === localId ? { ...item, estado: "pronto", documentoId: documento.id } : item));
        setDados((atual) => ({ ...atual, energyBillDocumentIds: [...atual.energyBillDocumentIds, documento.id] }));
      } catch (falha) {
        setContas((atuais) => atuais.map((item) => item.id === localId ? { ...item, estado: "erro", erro: falha instanceof Error ? falha.message : "Falha no envio." } : item));
      }
    }
  }

  function removerConta(localId: string) {
    const alvo = contas.find((item) => item.id === localId);
    setContas((atuais) => atuais.filter((item) => item.id !== localId));
    if (alvo?.documentoId) {
      setDados((atual) => ({ ...atual, energyBillDocumentIds: atual.energyBillDocumentIds.filter((idConta) => idConta !== alvo.documentoId) }));
    }
  }

  const validar = () => validarRascunhoProjetoSolar(dados);

  async function enviarFormulario() {
    if (ocupado) return;
    const validacao = validar();
    if (etapa === 1) {
      // Continuar: só a etapa 1 precisa estar certa para seguir.
      const daEtapa = Object.fromEntries(Object.entries(validacao).filter(([campo]) => CAMPOS_ETAPA_1.includes(campo)));
      setErros(daEtapa);
      if (!Object.keys(daEtapa).length) setEtapa(2);
      return;
    }
    setErros(validacao);
    if (Object.keys(validacao).some((campo) => CAMPOS_ETAPA_1.includes(campo))) { setEtapa(1); return; }
    if (Object.keys(validacao).length) return;
    if (await aoSalvar(dados)) aoFechar();
  }

  const rotulo = editando ? "Editar projeto" : "Novo projeto";
  const principalErro = erros.consumerUnit;
  const modal = (
    <Modal rotulo={rotulo} aoFechar={() => { if (!ocupado) aoFechar(); }} className={styles.dialogo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true">{editando ? <Pencil size={22} strokeWidth={1.3} absoluteStrokeWidth /> : <SolarPanel size={22} strokeWidth={1.3} absoluteStrokeWidth />}</span>
        <div className={styles.titulos}>
          <h2>{rotulo}</h2>
          <p>{editando
            ? <><span className={styles.textoLongo}>Atualize os dados deste projeto Solar. As alterações ficam só nesta ficha.</span><span className={styles.textoCurto}>Atualize os dados do projeto.</span></>
            : <><span className={styles.textoLongo}>Cadastre um projeto solar vinculado a este lead.</span><span className={styles.textoCurto}>Projeto solar vinculado ao lead.</span></>}</p>
        </div>
        <FecharModal>{(fechar) => <button type="button" className={styles.fechar} aria-label="Fechar diálogo" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.etapas} role="tablist" aria-label="Etapas do projeto">
        <button type="button" role="tab" id={id("aba-1")} aria-selected={etapa === 1} aria-controls={id("painel")} className={styles.etapa} onClick={() => setEtapa(1)}><span className={styles.numero}>01</span>Dados do projeto</button>
        <button type="button" role="tab" id={id("aba-2")} aria-selected={etapa === 2} aria-controls={id("painel")} className={styles.etapa} onClick={() => setEtapa(2)}><span className={styles.numero}>02</span>Unidades e contas</button>
      </div>
      <form className={styles.formulario} noValidate onSubmit={(evento) => { evento.preventDefault(); void enviarFormulario(); }}>
        <div className={styles.corpo} role="tabpanel" id={id("painel")} aria-labelledby={id(`aba-${etapa}`)}>
          {erro ? <div role="alert" className={styles.alerta}>{erro}</div> : null}
          {etapa === 1 ? <>
            <div className={styles.grade}>
              <CampoDaFicha id="projeto-instalacao" rotulo="Tipo de instalação" erro={erros.installationType}>
                <SeletorDaFicha id="projeto-instalacao" valor={dados.installationType} aoMudar={(valor) => alterar("installationType", valor as RascunhoProjetoSolar["installationType"])} icone={House} opcoes={OPCOES_INSTALACAO} invalido={!!erros.installationType} desabilitado={ocupado} />
              </CampoDaFicha>
              <CampoDaFicha id="projeto-telhado" rotulo="Tipo de telhado" erro={erros.roofType}>
                <SeletorDaFicha id="projeto-telhado" valor={dados.roofType} aoMudar={(valor) => alterar("roofType", valor as RascunhoProjetoSolar["roofType"])} icone={Building2} opcoes={OPCOES_TELHADO} invalido={!!erros.roofType} desabilitado={ocupado} />
              </CampoDaFicha>
              <CampoDaFicha id={id("consumo")} rotulo="Consumo médio (kWh)" erro={erros.averageConsumptionKwh}>
                <CaixaDeTexto id={id("consumo")} icone={Activity} inputMode="decimal" aria-required="true" value={dados.averageConsumptionKwh} invalido={!!erros.averageConsumptionKwh} disabled={ocupado} onChange={(evento) => alterar("averageConsumptionKwh", evento.target.value)} />
              </CampoDaFicha>
              <CampoDaFicha id={id("area")} rotulo="Área disponível (m²)" erro={erros.availableAreaM2}>
                <CaixaDeTexto id={id("area")} icone={LayoutDashboard} inputMode="decimal" value={dados.availableAreaM2} invalido={!!erros.availableAreaM2} disabled={ocupado} onChange={(evento) => alterar("availableAreaM2", evento.target.value)} />
              </CampoDaFicha>
              <CampoDaFicha id={id("potencia")} rotulo="Potência estimada (kWp)" erro={erros.estimatedPowerKwp}>
                <CaixaDeTexto id={id("potencia")} icone={Zap} inputMode="decimal" value={dados.estimatedPowerKwp} invalido={!!erros.estimatedPowerKwp} disabled={ocupado} onChange={(evento) => alterar("estimatedPowerKwp", evento.target.value)} />
              </CampoDaFicha>
              <CampoDaFicha id={id("investimento")} rotulo="Investimento estimado (R$)" erro={erros.estimatedInvestment}>
                <CaixaDeTexto id={id("investimento")} icone={Banknote} inputMode="decimal" value={dados.estimatedInvestment} invalido={!!erros.estimatedInvestment} disabled={ocupado} onChange={(evento) => alterar("estimatedInvestment", evento.target.value)} />
              </CampoDaFicha>
            </div>
          </> : <>
            <p className={styles.orientacao}>Informe a UC principal e, se houver, as beneficiárias.</p>
            <div className={styles.cartao}>
              <CampoDaFicha id={id("uc")} rotulo="UC principal" erro={principalErro}>
                <CaixaDeTexto id={id("uc")} icone={Hash} aria-required="true" value={dados.consumerUnit} invalido={!!principalErro} disabled={ocupado} onChange={(evento) => alterar("consumerUnit", evento.target.value)} />
              </CampoDaFicha>
            </div>
            {dados.beneficiaryUcs.map((uc, indice) => <div key={uc.id} className={styles.cartao}>
              <div className={styles.beneficiaria}>
                <CampoDaFicha id={`${id("benef")}-${uc.id}`} rotulo={`UC beneficiária ${indice + 1}`} className={styles.campoUc}>
                  <CaixaDeTexto id={`${id("benef")}-${uc.id}`} icone={Hash} value={uc.code} disabled={ocupado}
                    onChange={(evento) => alterar("beneficiaryUcs", dados.beneficiaryUcs.map((item) => item.id === uc.id ? { ...item, code: evento.target.value } : item))} />
                </CampoDaFicha>
                <div className={styles.remover}>
                  <button type="button" className={styles.botaoIcone} aria-label={`Remover UC beneficiária ${indice + 1}`} disabled={ocupado}
                    onClick={() => alterar("beneficiaryUcs", dados.beneficiaryUcs.filter((item) => item.id !== uc.id))}><Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
                </div>
              </div>
            </div>)}
            {erros.beneficiaryUcs ? <p className={styles.erroCampo} role="alert">{erros.beneficiaryUcs}</p> : null}
            <button type="button" className={styles.adicionar} disabled={ocupado || dados.beneficiaryUcs.length >= 50}
              onClick={() => alterar("beneficiaryUcs", [...dados.beneficiaryUcs, { id: crypto.randomUUID(), code: "" }])}><Plus {...ICONE_BOTAO} />Adicionar UC beneficiária</button>
            <section className={styles.cartao} aria-labelledby={id("contas")}>
              <h3 id={id("contas")} className={styles.cartaoTitulo}>Contas de energia</h3>
              <p className={styles.cartaoDescricao}>Anexe as contas usadas neste projeto. Elas ficam também na aba Documentos.</p>
              {erroDisponibilidade ? <div role="alert" className={styles.alerta}>
                <span>Não foi possível verificar a disponibilidade das contas.</span>{" "}
                <button type="button" className={styles.botaoTexto} onClick={() => setTentativaDisponibilidade((valor) => valor + 1)}>Tentar novamente</button>
              </div> : null}
              {contas.length ? <div className={styles.contas}>{contas.map((conta) => <div key={conta.id} className={styles.conta}>
                <span className={styles.contaIcone} aria-hidden="true"><FileText size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <div className={styles.contaTexto}>
                  <strong>{conta.nome}</strong>
                  <small>{conta.tamanho} · {conta.estado === "enviando" ? "Enviando…" : conta.estado === "pronto" ? "Anexada" : "Erro"}</small>
                  {conta.erro ? <p className={styles.erroCampo} role="alert">{conta.erro}</p> : null}
                  {conta.documentoId && contasIndisponiveis.has(conta.documentoId)
                    ? <p className={styles.erroCampo} role="alert">Conta indisponível (reclassificada ou arquivada). É preservada até você removê-la ou anexar outra.</p>
                    : null}
                </div>
                <button type="button" className={styles.botaoIcone} aria-label={`Remover ${conta.nome}`} disabled={ocupado && conta.estado === "enviando"} onClick={() => removerConta(conta.id)}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
              </div>)}</div> : null}
              <div
                className={styles.anexar} role="button" tabIndex={0} aria-disabled={ocupado ? true : undefined} data-ativo={arrastando ? "true" : undefined}
                onKeyDown={(evento) => { if (evento.key === "Enter" || evento.key === " ") { evento.preventDefault(); if (!ocupado) input.current?.click(); } }}
                onClick={() => { if (!ocupado) input.current?.click(); }}
                onDragEnter={(evento) => { evento.preventDefault(); arrastos.current += 1; setArrastando(true); }}
                onDragOver={(evento) => evento.preventDefault()}
                onDragLeave={(evento) => { evento.preventDefault(); arrastos.current = Math.max(0, arrastos.current - 1); if (!arrastos.current) setArrastando(false); }}
                onDrop={(evento) => {
                  evento.preventDefault(); arrastos.current = 0; setArrastando(false);
                  if (!ocupado) void anexar(Array.from(evento.dataTransfer.files ?? []));
                }}
              >
                <strong><Upload size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Anexar contas de energia</strong>
                <span>PDF, JPG ou PNG · até 25 MB</span>
              </div>
              <input ref={input} hidden type="file" multiple accept={FORMATOS_DOCUMENTO}
                onChange={(evento) => { void anexar(Array.from(evento.target.files ?? [])); evento.target.value = ""; }} />
            </section>
          </>}
        </div>
        {etapa === 1 ? <footer className={styles.rodape}>
          <FecharModal>{(fechar) => <button type="button" className={styles.botaoTexto} disabled={ocupado} onClick={fechar}>Cancelar</button>}</FecharModal>
          <button type="submit" className={styles.botaoPrimario} disabled={ocupado}><ArrowRight {...ICONE_BOTAO} />Continuar</button>
        </footer> : <footer className={`${styles.rodape} ${styles.rodapeEntre}`}>
          <button type="button" className={styles.botaoTexto} disabled={ocupado} onClick={() => setEtapa(1)}>Voltar</button>
          <button type="submit" className={styles.botaoPrimario} aria-busy={salvando ? true : undefined} disabled={ocupado}>{editando ? <Save {...ICONE_BOTAO} /> : <Plus {...ICONE_BOTAO} />}{editando ? "Salvar alterações" : "Criar projeto"}</button>
        </footer>}
      </form>
    </Modal>
  );

  return typeof document === "undefined" ? null : createPortal(modal, document.body);
}
