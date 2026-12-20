"use client";

import { LEAD_DOCUMENT_MAX_BYTES, type DealDetail, type LeadSolarInstallationType, type LeadSolarRoofType } from "@plugga/shared";
import { Activity, ArrowRight, Banknote, Building2, CircleAlert, FileText, Hash, House, LayoutGrid, LoaderCircle, Plus, SolarPanel, Trash2, Upload, X, Zap } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { enviarDocumentoDoLead, tamanhoDocumento, validarArquivoDocumento } from "../../../lib/documentos-lead";
import {
  ROTULO_INSTALACAO_SOLAR,
  ROTULO_TELHADO_SOLAR,
  rascunhoProjetoSolarVazio,
  salvarProjetoSolarDoLead,
  validarRascunhoProjetoSolar,
  type RascunhoProjetoSolar,
} from "../../../lib/projetos-solares-lead";
import { CampoDeSelecao, CampoDeTexto, ModalPadrao, estilosDoModal } from "../base/modal-padrao";
import estilos from "./novo-projeto-modal.module.css";
import type { NegocioDoCliente } from "./projetos-dados";

type Conta = { id: string; nome: string; tamanho: string; documentoId?: string; estado: "enviando" | "pronta" | "erro"; erro?: string };

const SEM_TELHADO = "a-definir";
const CAMPOS_DA_ETAPA_1 = ["installationType", "roofType", "averageConsumptionKwh", "availableAreaM2", "estimatedPowerKwp", "estimatedInvestment"];

const OPCOES_INSTALACAO = (Object.keys(ROTULO_INSTALACAO_SOLAR) as LeadSolarInstallationType[]).map((valor) => ({ value: valor, label: ROTULO_INSTALACAO_SOLAR[valor] }));
const OPCOES_TELHADO = [
  ...(Object.keys(ROTULO_TELHADO_SOLAR) as LeadSolarRoofType[]).map((valor) => ({ value: valor, label: ROTULO_TELHADO_SOLAR[valor] })),
  { value: SEM_TELHADO, label: "A definir" },
];

/** `312000` ou `312.000,5` → `R$ 312.000,50`; texto que não é número fica como está. */
function formatarInvestimento(texto: string): string {
  const limpo = texto.replace(/[R$\s]/g, "");
  if (!limpo) return "";
  const numero = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
  return Number.isFinite(numero) ? numero.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : texto;
}

export function NovoProjetoModal({ negocios, aoFechar, aoCriado }: { negocios: NegocioDoCliente[]; aoFechar: () => void; aoCriado: () => void }) {
  const [etapa, setEtapa] = useState<1 | 2>(1);
  const [rascunho, setRascunho] = useState<RascunhoProjetoSolar>(rascunhoProjetoSolarVazio);
  const [investimento, setInvestimento] = useState("");
  const [negocioId, setNegocioId] = useState(negocios[0]?.id ?? "");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [contas, setContas] = useState<Conta[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const seletor = useRef<HTMLInputElement>(null);
  // Figma: o subtítulo do mobile é outro texto ("vinculado ao cliente").
  const [noMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  const ucs = rascunho.beneficiaryUcs;
  const enviandoConta = contas.some((conta) => conta.estado === "enviando");

  const mudar = <K extends keyof RascunhoProjetoSolar>(campo: K, valor: RascunhoProjetoSolar[K]) => {
    setRascunho((atual) => ({ ...atual, [campo]: valor }));
    setErros((atuais) => { if (!atuais[campo]) return atuais; const resto = { ...atuais }; delete resto[campo]; return resto; });
  };

  function irParaEtapa2() {
    const encontrados = validarRascunhoProjetoSolar(rascunho);
    const daEtapa = Object.fromEntries(Object.entries(encontrados).filter(([campo]) => CAMPOS_DA_ETAPA_1.includes(campo)));
    setErros(daEtapa);
    if (Object.keys(daEtapa).length === 0) { setErroGeral(null); setEtapa(2); }
  }

  async function anexar(evento: ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(evento.target.files ?? []);
    evento.target.value = "";
    for (const arquivo of arquivos) {
      const localId = `${Date.now()}-${arquivo.name}-${Math.random().toString(36).slice(2, 6)}`;
      const invalido = validarArquivoDocumento(arquivo);
      setContas((atuais) => [...atuais, { id: localId, nome: arquivo.name, tamanho: tamanhoDocumento(arquivo.size), estado: invalido ? "erro" : "enviando", erro: invalido ?? undefined }]);
      if (invalido) continue;
      try {
        const documento = await enviarDocumentoDoLead(negocioId, arquivo, "conta_de_energia");
        setContas((atuais) => atuais.map((conta) => conta.id === localId ? { ...conta, estado: "pronta", documentoId: documento.id } : conta));
        setRascunho((atual) => ({ ...atual, energyBillDocumentIds: [...atual.energyBillDocumentIds, documento.id] }));
      } catch (erro) {
        setContas((atuais) => atuais.map((conta) => conta.id === localId ? { ...conta, estado: "erro", erro: erro instanceof Error ? erro.message : "Não foi possível enviar o arquivo." } : conta));
      }
    }
  }

  function removerConta(conta: Conta) {
    setContas((atuais) => atuais.filter((item) => item.id !== conta.id));
    if (conta.documentoId) setRascunho((atual) => ({ ...atual, energyBillDocumentIds: atual.energyBillDocumentIds.filter((id) => id !== conta.documentoId) }));
  }

  async function criar(evento?: FormEvent) {
    evento?.preventDefault();
    if (etapa === 1) { irParaEtapa2(); return; }
    if (salvando || enviandoConta) return;
    const encontrados = validarRascunhoProjetoSolar(rascunho);
    if (Object.keys(encontrados).length > 0) {
      setErros(encontrados);
      if (Object.keys(encontrados).some((campo) => CAMPOS_DA_ETAPA_1.includes(campo))) setEtapa(1);
      return;
    }
    if (!negocioId) { setErroGeral("Escolha o negócio do projeto."); return; }
    setSalvando(true);
    setErroGeral(null);
    try {
      const detalhe = await enviar<DealDetail>(`/api/leads/${negocioId}`, "GET");
      if (!detalhe.ok) throw new Error(detalhe.erro.mensagem);
      await salvarProjetoSolarDoLead(negocioId, null, rascunho, detalhe.dados.version);
      aoCriado();
    } catch (erro) {
      setErroGeral(erro instanceof Error ? erro.message : "Não foi possível criar o projeto.");
      setSalvando(false);
    }
  }

  const negocioEscolhido = negocios.find((negocio) => negocio.id === negocioId);
  const rodape = etapa === 1
    ? <div className={estilos.rodape}>
        <button type="button" className={estilosDoModal.texto} onClick={aoFechar}>Cancelar</button>
        <button type="submit" className={estilosDoModal.primario}><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Continuar</button>
      </div>
    : <div className={`${estilos.rodape} ${estilos.rodapeEntre}`}>
        <button type="button" className={estilosDoModal.texto} onClick={() => setEtapa(1)} disabled={salvando}>Voltar</button>
        <button type="submit" className={estilosDoModal.primario} disabled={salvando || enviandoConta}>
          {salvando ? <LoaderCircle size={16} strokeWidth={1.4} absoluteStrokeWidth className={estilos.girando} aria-hidden="true" /> : <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}
          {salvando ? "Criando…" : "Criar projeto"}
        </button>
      </div>;

  return <ModalPadrao
    titulo="Novo projeto"
    subtitulo={noMobile ? "Projeto solar vinculado ao cliente." : "Cadastre um projeto solar para este cliente."}
    icone={SolarPanel}
    cabecalho="grande"
    larguraDoModal={512}
    className={estilos.dialogo}
    aoFechar={() => { if (!salvando) aoFechar(); }}
    saidaAnimada={false}
    rodapeEntre={etapa === 2}
    rodape={rodape}
    onSubmit={criar}
  >
    <nav className={estilos.etapas} aria-label="Etapas do projeto">
      <button type="button" className={estilos.etapa} data-ativa={etapa === 1} data-feita={etapa === 2} aria-current={etapa === 1 ? "step" : undefined} onClick={() => setEtapa(1)}><span>01</span>Dados do projeto</button>
      <button type="button" className={estilos.etapa} data-ativa={etapa === 2} aria-current={etapa === 2 ? "step" : undefined} onClick={irParaEtapa2}><span>02</span>Unidades e contas</button>
    </nav>
    <div className={estilos.conteudo} data-etapa={etapa}>
      {erroGeral ? <p className={`${estilosDoModal.aviso} ${estilosDoModal.avisoErro}`} role="alert"><CircleAlert size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{erroGeral}</p> : null}
      {etapa === 1 ? <>
        {negocios.length > 1 ? <CampoDeSelecao id="projeto-negocio" rotulo="Negócio" opcoes={negocios.map((negocio) => ({ value: negocio.id, label: negocio.titulo }))} valor={negocioId} aoMudar={setNegocioId} desabilitado={contas.length > 0} /> : null}
        <div className={estilos.linha}>
          <CampoDeSelecao id="projeto-instalacao" rotulo="Tipo de instalação" icone={House} opcoes={OPCOES_INSTALACAO} valor={rascunho.installationType} aoMudar={(valor) => mudar("installationType", valor as LeadSolarInstallationType)} placeholder="Selecionar" erro={erros.installationType} />
          <CampoDeSelecao id="projeto-telhado" rotulo="Tipo de telhado" icone={Building2} opcoes={OPCOES_TELHADO} valor={rascunho.roofType || SEM_TELHADO} aoMudar={(valor) => mudar("roofType", valor === SEM_TELHADO ? "" : valor as LeadSolarRoofType)} erro={erros.roofType} />
        </div>
        <div className={estilos.linha}>
          <CampoDeTexto id="projeto-consumo" rotulo="Consumo médio (kWh)" icone={Activity} inputMode="decimal" autoComplete="off" value={rascunho.averageConsumptionKwh} onChange={(e) => mudar("averageConsumptionKwh", e.target.value)} erro={erros.averageConsumptionKwh} />
          <CampoDeTexto id="projeto-area" rotulo="Área disponível (m²)" icone={LayoutGrid} inputMode="decimal" autoComplete="off" value={rascunho.availableAreaM2} onChange={(e) => mudar("availableAreaM2", e.target.value)} erro={erros.availableAreaM2} />
        </div>
        <div className={estilos.linha}>
          <CampoDeTexto id="projeto-potencia" rotulo="Potência estimada (kWp)" icone={Zap} inputMode="decimal" autoComplete="off" value={rascunho.estimatedPowerKwp} onChange={(e) => mudar("estimatedPowerKwp", e.target.value)} erro={erros.estimatedPowerKwp} />
          <CampoDeTexto id="projeto-investimento" rotulo="Investimento estimado (R$)" icone={Banknote} inputMode="decimal" autoComplete="off" value={investimento}
            onChange={(e) => { setInvestimento(e.target.value); mudar("estimatedInvestment", e.target.value.replace(/[R$\s]/g, "")); }}
            onBlur={() => setInvestimento((atual) => formatarInvestimento(atual))} erro={erros.estimatedInvestment} />
        </div>
      </> : <>
        <p className={estilos.orientacao}>Informe a UC principal e, se houver, as beneficiárias.</p>
        <div className={estilos.bloco}>
          <CampoDeTexto id="projeto-uc-principal" rotulo="UC principal" icone={Hash} autoComplete="off" value={rascunho.consumerUnit} onChange={(e) => mudar("consumerUnit", e.target.value)} erro={erros.consumerUnit} />
        </div>
        {ucs.map((uc, indice) => <div key={uc.id} className={estilos.bloco}>
          <div className={estilos.ucLinha}>
            <CampoDeTexto id={`projeto-uc-${indice}`} rotulo={`UC beneficiária ${indice + 1}`} icone={Hash} autoComplete="off" value={uc.code} className={estilos.ucCampo}
              onChange={(e) => mudar("beneficiaryUcs", ucs.map((item) => item.id === uc.id ? { ...item, code: e.target.value } : item))} />
            <button type="button" className={estilos.iconeBotao} aria-label={`Remover unidade ${indice + 1}`} onClick={() => mudar("beneficiaryUcs", ucs.filter((item) => item.id !== uc.id))}><Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
          </div>
        </div>)}
        {erros.beneficiaryUcs ? <p className={estilosDoModal.erro} role="alert">{erros.beneficiaryUcs}</p> : null}
        <button type="button" className={`${estilosDoModal.secundario} ${estilos.adicionar}`} onClick={() => mudar("beneficiaryUcs", [...ucs, { id: crypto.randomUUID(), code: "" }])}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Adicionar UC beneficiária</button>
        <div className={estilos.bloco}>
          <h3 className={estilos.blocoTitulo}>Contas de energia</h3>
          <p className={estilos.blocoTexto}>Anexe as contas usadas neste projeto. Elas ficam também na aba Documentos.</p>
          {contas.map((conta) => <div key={conta.id} className={estilos.conta} data-erro={conta.estado === "erro" ? "true" : undefined}>
            <span className={estilos.contaIcone} aria-hidden="true"><FileText size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <div className={estilos.contaTexto}>
              <strong>{conta.nome}</strong>
              <span>{conta.estado === "erro" ? conta.erro : `${conta.tamanho} · ${conta.estado === "enviando" ? "Enviando…" : "Anexada"}`}</span>
            </div>
            <button type="button" className={estilos.iconeBotao} aria-label={`Remover ${conta.nome}`} onClick={() => removerConta(conta)}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
          </div>)}
          <input ref={seletor} type="file" hidden multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => void anexar(e)} />
          <button type="button" className={estilos.anexar} disabled={!negocioId} title={negocioEscolhido ? undefined : "Escolha o negócio do projeto"} onClick={() => seletor.current?.click()}>
            <span className={estilos.anexarTitulo}><Upload size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Anexar contas de energia</span>
            <span className={estilos.anexarAjuda}>PDF, JPG ou PNG · até {Math.round(LEAD_DOCUMENT_MAX_BYTES / 1024 / 1024)} MB</span>
          </button>
        </div>
      </>}
    </div>
  </ModalPadrao>;
}
