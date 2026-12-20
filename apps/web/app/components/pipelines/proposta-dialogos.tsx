"use client";

import type { LeadProposal, LeadProposalContent, LeadProposalTemplate } from "@plugga/shared";
import { telefoneNacional } from "@plugga/shared";
import { ArrowRight, Banknote, Briefcase, Building2, CalendarDays, Check, CircleAlert, Download, FileText, Layers, Mail, MapPin, Pencil, Phone, Save, UserRound, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { caminhoPropostas, codigoProposta } from "../../lib/propostas-lead";
import { mascaraTelefone } from "../../lib/perfil-lead";
import { FecharModal, Modal } from "../modal";
import { CURRENCY_INPUT_PATTERN, displayCurrency, parseCurrencyInput } from "../ui/currency-value";
import { dateInputError, dateValue, displayDate, maskDateInput, parseDate, parseDateInput, valorDigitado } from "../ui/date-value";
import { PdfPreview } from "../ui/pdf-preview";
import { Calendar } from "../ui/shadcn/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import { AreaDeTexto, CaixaDeTexto, CampoDaFicha, IconeDoCampo, useIdsDosCampos } from "./campos-da-ficha";
import campos from "./campos-da-ficha.module.css";
import styles from "./proposta-dialogos.module.css";

const ICONE = { size: 16, strokeWidth: 1.4, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const moeda = (valor: string) => {
  const numero = Number(valor);
  if (!valor || !Number.isFinite(numero)) return "Valor a definir";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: Number.isInteger(numero) ? 0 : 2 }).format(numero).replace(/\u00a0/g, " ");
};

/** Casca do modal (Figma 325:307898, painel do formulário): cabeçalho com etapa, título e descrição; corpo rolável; rodapé. */
function Casca({ etapa, titulo, descricao, classe, rodape, children }: {
  etapa: string; titulo: string; descricao: string; classe?: string; rodape: ReactNode; children: ReactNode;
}) {
  return <>
    <header className={styles.cabecalho}>
      <div className={styles.titulos}>
        <span className={styles.etapa}>{etapa}</span>
        <h2>{titulo}</h2>
        <p>{descricao}</p>
      </div>
      <FecharModal>{(fechar) => <button type="button" className={styles.fechar} aria-label="Fechar diálogo" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
    </header>
    <div className={`${styles.corpo} ${classe ?? ""}`}>{children}</div>
    <footer className={styles.rodape}>{rodape}</footer>
  </>;
}

export function ModelosDePropostaModal({ modelos, selecionado, aoSelecionar, aoContinuar, aoFechar }: {
  modelos: LeadProposalTemplate[]; selecionado: string; aoSelecionar: (id: string) => void; aoContinuar: () => void; aoFechar: () => void;
}) {
  return createPortal(<Modal rotulo="Nova proposta comercial" aoFechar={aoFechar} className={`${styles.dialogo} ${styles.modelosModal}`}>
    <Casca etapa="Etapa 1 de 3" titulo="Escolha o modelo" descricao="Comece com os dados deste lead já preenchidos; você revisa tudo antes de gerar o PDF."
      rodape={<>
        <FecharModal>{(fechar) => <button type="button" className={styles.botaoTexto} onClick={fechar}>Cancelar</button>}</FecharModal>
        <button type="button" className={styles.botaoPrimario} disabled={!selecionado} onClick={aoContinuar}><ArrowRight {...ICONE} />Continuar</button>
      </>}>
      <div className={styles.modelos} role="group" aria-label="Modelos de proposta">{modelos.map((modelo) => {
        const ativo = selecionado === modelo.id;
        return <button type="button" key={modelo.id} aria-pressed={ativo} className={styles.modelo} onClick={() => aoSelecionar(modelo.id)}>
          <span className={styles.modeloIcone} aria-hidden="true">{modelo.style === "consultiva" ? <Layers size={20} strokeWidth={1.3} absoluteStrokeWidth /> : <FileText size={20} strokeWidth={1.3} absoluteStrokeWidth />}</span>
          <span className={styles.modeloTexto}>
            <span className={styles.modeloNome}>{modelo.name}</span>
            <span className={styles.modeloDescricao}>{modelo.description}</span>
            <span className={styles.modeloFormato}>{modelo.style === "consultiva" ? "Capa + conteúdo" : "Formato direto"}</span>
          </span>
          {ativo ? <span className={styles.modeloMarca} aria-hidden="true"><Check size={16} strokeWidth={1.6} absoluteStrokeWidth /></span> : null}
        </button>;
      })}</div>
    </Casca>
  </Modal>, document.body);
}

/** Valor em reais: texto livre que formata ao sair, como o campo anterior (sem o prefixo, para o valor continuar "18.500,00"). */
function CampoMoeda({ id, valor, aoMudar }: { id: string; valor: string; aoMudar: (valor: string) => void }) {
  const [rascunho, setRascunho] = useState(() => displayCurrency(valor));
  const emitido = useRef(valor);
  useEffect(() => {
    if (valor !== emitido.current) { emitido.current = valor; setRascunho(displayCurrency(valor)); }
  }, [valor]);
  const lido = parseCurrencyInput(rascunho);
  return <>
    <CaixaDeTexto id={id} icone={Banknote} inputMode="decimal" placeholder="0,00" value={rascunho} pattern={CURRENCY_INPUT_PATTERN} invalido={lido === undefined} aria-description="Valor em reais"
      onChange={(evento) => {
        setRascunho(evento.target.value);
        const proximo = parseCurrencyInput(evento.target.value);
        if (proximo !== undefined) { emitido.current = proximo; aoMudar(proximo); }
      }}
      onBlur={() => { if (lido !== undefined) setRascunho(displayCurrency(lido)); }} />
    {lido === undefined ? <p className={campos.erro}>Informe um valor em reais, como 1.234,56.</p> : null}
  </>;
}

/** Data civil digitada (dd/mm/aaaa) com o calendário compartilhado da aplicação. */
function CampoData({ id, rotulo, valor, aoMudar }: { id: string; rotulo: string; valor: string; aoMudar: (valor: string) => void }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [rascunho, setRascunho] = useState(() => displayDate(valor));
  const [tocado, setTocado] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const emitido = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (valor === emitido.current) return;
    emitido.current = undefined; setRascunho(displayDate(valor)); setTocado(false);
  }, [valor]);
  const problema = dateInputError(rascunho, { required: true });
  useEffect(() => { entrada.current?.setCustomValidity(problema ?? ""); }, [problema]);
  const analisada = parseDateInput(rascunho);
  const mudar = (proximo: string) => { emitido.current = proximo; aoMudar(proximo); };
  return <>
    <div className={`${campos.caixa} ${styles.caixaData}`} data-invalido={tocado && problema ? "true" : undefined}>
      <span className={campos.icone}><IconeDoCampo icone={CalendarDays} /></span>
      <input ref={entrada} id={id} className={campos.entrada} type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" maxLength={10} required
        value={rascunho} aria-invalid={tocado && problema ? true : undefined}
        onBlur={() => setTocado(true)}
        onInvalid={(evento) => { evento.preventDefault(); setTocado(true); entrada.current?.focus(); }}
        onChange={(evento) => {
          const proximo = maskDateInput(evento.target.value);
          setRascunho(proximo); setTocado(false);
          mudar(valorDigitado(proximo, {}).valor);
        }} />
      <Popover open={aberto} onOpenChange={(proximo) => { if (proximo) setRecipiente(entrada.current?.closest("dialog") ?? null); setAberto(proximo); }}>
        <PopoverTrigger asChild><button type="button" className={styles.calendarioAbrir} aria-label={`Abrir calendário de ${rotulo}`}><CalendarDays size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button></PopoverTrigger>
        <PopoverContent container={recipiente} aria-label={`Calendário de ${rotulo}`} className="ui-date-popover" align="end" sideOffset={8} onOpenAutoFocus={(evento) => evento.preventDefault()}>
          <Calendar mode="single" required selected={problema ? undefined : analisada} defaultMonth={analisada ?? parseDate(valor) ?? new Date()}
            onSelect={(data) => { if (!data) return; const proximo = dateValue(data); mudar(proximo); setRascunho(displayDate(proximo)); setTocado(false); setAberto(false); }} autoFocus />
        </PopoverContent>
      </Popover>
    </div>
    {tocado && problema ? <p className={campos.erro}>{problema}</p> : null}
  </>;
}

export function EditorPropostaModal({ conteudo, modelo, atual, ocupado, erro, bloqueado, aoAlterar, aoAcao, aoModelo, aoFechar, aoRecarregar }: {
  conteudo: LeadProposalContent; modelo: string; atual: LeadProposal | null; ocupado: boolean; erro: string | null; bloqueado: boolean;
  aoAlterar: (campo: keyof LeadProposalContent, valor: string) => void; aoAcao: (acao: "salvar" | "preview" | "gerar") => void;
  aoModelo: () => void; aoFechar: () => void; aoRecarregar: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const id = useIdsDosCampos();
  const acao = (valor: "salvar" | "preview" | "gerar") => { if (form.current?.reportValidity()) aoAcao(valor); };
  const rotulo = atual ? "Editar proposta comercial" : "Nova proposta comercial";
  const texto = (nome: keyof LeadProposalContent) => ({ value: conteudo[nome], maxLength: 300, onChange: (evento: { target: { value: string } }) => aoAlterar(nome, evento.target.value) });
  return createPortal(<Modal rotulo={rotulo} aoFechar={aoFechar} saidaAnimada={false} className={`${styles.dialogo} ${styles.editorModal}`}>
    <Casca etapa={atual ? "Proposta comercial" : "Etapa 2 de 3"} titulo={atual ? "Editar proposta" : "Conteúdo da proposta"}
      descricao={atual ? `${codigoProposta(atual)} · Seus ajustes não alteram o perfil do lead.` : "Revise o conteúdo e personalize a proposta comercial."}
      rodape={<>
        <button type="button" className={styles.botaoTexto} disabled={ocupado} onClick={aoFechar}>Cancelar</button>
        <span className={styles.espaco} />
        {!atual ? <button type="button" className={styles.botaoSecundario} disabled={ocupado} onClick={aoModelo}>Trocar modelo</button> : null}
        <button type="button" className={styles.botaoSecundario} disabled={ocupado || bloqueado} onClick={() => acao("salvar")}><Save {...ICONE} />Salvar rascunho</button>
        <button type="button" className={styles.botaoSecundario} disabled={ocupado || bloqueado} onClick={() => acao("preview")}><FileText {...ICONE} />Visualizar prévia</button>
        <button type="button" className={styles.botaoPrimario} aria-busy={ocupado ? true : undefined} disabled={ocupado || bloqueado} onClick={() => acao("gerar")}><FileText {...ICONE} />Gerar PDF</button>
      </>}>
      <div className={styles.aviso}>
        <span className={styles.avisoIcone} aria-hidden="true"><UserRound size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div><strong>Dados do lead preenchidos automaticamente</strong><p>Os ajustes abaixo valem apenas para esta proposta.</p></div>
      </div>
      {erro ? <div role="alert" className={styles.erro}><CircleAlert size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><p>{erro}</p>{bloqueado ? <button type="button" className={styles.botaoSecundario} disabled={ocupado} onClick={aoRecarregar}>{atual ? "Recarregar proposta atual" : "Conferir lista de propostas"}</button> : null}</div> : null}
      <form ref={form} className={styles.formulario} onSubmit={(evento) => evento.preventDefault()}><fieldset disabled={ocupado}>
        <section className={styles.secao} aria-labelledby={id("identificacao")}>
          <div className={styles.secaoTitulo}><h3 id={id("identificacao")}>Identificação da proposta</h3><span><Layers size={12} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{modelo}</span></div>
          <CampoDaFicha id={id("titulo")} rotulo="Título da proposta" obrigatorio><CaixaDeTexto id={id("titulo")} icone={FileText} required {...texto("title")} /></CampoDaFicha>
          <div className={styles.grade}>
            <CampoDaFicha id={id("destinatario")} rotulo="Cliente / destinatário" obrigatorio><CaixaDeTexto id={id("destinatario")} icone={UserRound} required {...texto("recipient")} /></CampoDaFicha>
            <CampoDaFicha id={id("empresa")} rotulo="Empresa"><CaixaDeTexto id={id("empresa")} icone={Building2} {...texto("company")} /></CampoDaFicha>
            <CampoDaFicha id={id("email")} rotulo="E-mail"><CaixaDeTexto id={id("email")} icone={Mail} type="email" autoComplete="email" {...texto("email")} /></CampoDaFicha>
            <CampoDaFicha id={id("celular")} rotulo="Celular / WhatsApp"><CaixaDeTexto id={id("celular")} icone={Phone} inputMode="tel" autoComplete="tel-national" value={mascaraTelefone(conteudo.phone)} onChange={(evento) => aoAlterar("phone", telefoneNacional(evento.target.value).slice(0, 11))} /></CampoDaFicha>
            <CampoDaFicha id={id("responsavel")} rotulo="Responsável comercial"><CaixaDeTexto id={id("responsavel")} icone={Users} {...texto("owner")} /></CampoDaFicha>
            <CampoDaFicha id={id("cargo")} rotulo="Cargo / função do contato"><CaixaDeTexto id={id("cargo")} icone={Briefcase} {...texto("jobTitle")} /></CampoDaFicha>
            <CampoDaFicha id={id("cidade")} rotulo="Cidade / UF" className={styles.largo}><CaixaDeTexto id={id("cidade")} icone={MapPin} {...texto("city")} /></CampoDaFicha>
          </div>
        </section>
        <section className={styles.secao} aria-labelledby={id("escopo")}>
          <div className={styles.secaoTitulo}><h3 id={id("escopo")}>Apresentação e escopo</h3></div>
          <CampoDaFicha id={id("apresentacao")} rotulo="Apresentação"><AreaDeTexto id={id("apresentacao")} rows={3} maxLength={6000} value={conteudo.introduction} onChange={(evento) => aoAlterar("introduction", evento.target.value)} /></CampoDaFicha>
          <CampoDaFicha id={id("escopoCampo")} rotulo="Escopo e entregáveis"><AreaDeTexto id={id("escopoCampo")} rows={4} maxLength={6000} value={conteudo.scope} onChange={(evento) => aoAlterar("scope", evento.target.value)} /></CampoDaFicha>
        </section>
        <section className={styles.secao} aria-labelledby={id("investimento")}>
          <div className={styles.secaoTitulo}><h3 id={id("investimento")}>Investimento e condições</h3></div>
          <div className={styles.grade}>
            <CampoDaFicha id={id("valor")} rotulo="Investimento proposto"><CampoMoeda id={id("valor")} valor={conteudo.amount} aoMudar={(valor) => aoAlterar("amount", valor)} /></CampoDaFicha>
            <CampoDaFicha id={id("validade")} rotulo="Validade da proposta" obrigatorio><CampoData id={id("validade")} rotulo="Validade da proposta" valor={conteudo.validUntil} aoMudar={(valor) => aoAlterar("validUntil", valor)} /></CampoDaFicha>
          </div>
          <CampoDaFicha id={id("condicoes")} rotulo="Condições comerciais"><AreaDeTexto id={id("condicoes")} rows={3} maxLength={6000} value={conteudo.payment} onChange={(evento) => aoAlterar("payment", evento.target.value)} /></CampoDaFicha>
          <CampoDaFicha id={id("observacoes")} rotulo="Observações"><AreaDeTexto id={id("observacoes")} rows={3} maxLength={6000} value={conteudo.notes} onChange={(evento) => aoAlterar("notes", evento.target.value)} /></CampoDaFicha>
        </section>
      </fieldset></form>
    </Casca>
  </Modal>, document.body);
}

export function VisualizacaoPropostaModal({ proposta, aoEditar, aoFechar, voltar }: { proposta: LeadProposal; aoEditar: () => void; aoFechar: () => void; voltar: boolean }) {
  const gerada = proposta.status === "generated";
  return createPortal(<Modal rotulo="Visualizar proposta" aoFechar={aoFechar} className={`${styles.dialogo} ${styles.visualizacaoModal}`}>
    <Casca etapa={voltar ? "Etapa 3 de 3" : "Proposta comercial"} titulo="Visualizar proposta"
      descricao={`${codigoProposta(proposta)} · ${proposta.templateName} · ${gerada ? `Versão ${proposta.version}` : "Prévia do rascunho"}`}
      classe={styles.corpoPdf}
      rodape={<>
        <FecharModal>{(fechar) => <button type="button" className={styles.botaoTexto} onClick={fechar}>{voltar ? "Voltar à edição" : "Fechar"}</button>}</FecharModal>
        <span className={styles.espaco} />
        {!proposta.preservedByVisit ? <button type="button" className={styles.botaoSecundario} onClick={aoEditar}><Pencil {...ICONE} />Editar proposta</button> : null}
        <a className={styles.botaoPrimario} href={`${caminhoPropostas(proposta.dealId)}/${proposta.id}/download`} download><Download {...ICONE} />{gerada ? "Baixar PDF" : "Baixar prévia"}</a>
      </>}>
      <div className={styles.meta}>
        <span className={`${styles.selo} ${gerada ? styles.seloGerada : ""}`}>{gerada ? "Gerada" : "Rascunho"}</span>
        <span className={styles.metaTitulo}>{proposta.content.title}</span>
        <strong>{moeda(proposta.content.amount)}</strong>
      </div>
      <PdfPreview key={`${proposta.id}-${proposta.revision}`} url={`${caminhoPropostas(proposta.dealId)}/${proposta.id}/preview`} nome={proposta.content.title} />
    </Casca>
  </Modal>, document.body);
}
