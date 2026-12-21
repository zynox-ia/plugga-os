"use client";

import {
  cnpjValido,
  cpfValido,
  somenteDigitos,
  type Deal,
  type DealPriority,
  type DuplicateLeadMatch,
  type Pipeline,
  type PipelinePerson,
} from "@plugga/shared";
import * as SelectPrimitive from "@radix-ui/react-select";
import {
  Building2,
  ChevronDown,
  Check,
  FileText,
  Flag,
  IdCard,
  Kanban,
  Mail,
  Pencil,
  Plus,
  Save,
  Smartphone,
  User,
  UserPlus,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { FecharModal, Modal } from "../modal";
import { buscarPossiveisDuplicidades } from "../../lib/duplicidade-de-lead";
import { ehRetorno, etapasAnteriores } from "../../lib/processo-solar";
import { PossivelDuplicidade, type CoincidenciaDeLead } from "./possivel-duplicidade";
import { RetornarEtapaModal } from "./retornar-etapa-solar";
import styles from "./modal-lead-figma.module.css";

/** Ícone do Figma: traço 1.3 de largura fixa, 20 px nos campos. */
function Icone({ icone: Glifo, tamanho = 20 }: { icone: LucideIcon; tamanho?: number }) {
  return <Glifo size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;
}

function Campo({
  id,
  rotulo,
  obrigatorio = false,
  compacto = false,
  erro,
  children,
}: {
  id?: string;
  rotulo: string;
  obrigatorio?: boolean;
  /** Rótulo com a entrelinha de 16.8 px do Figma (o do responsável). */
  compacto?: boolean;
  erro?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.campo}>
      <label id={id ? `${id}-rotulo` : undefined} htmlFor={id} className={`${styles.rotulo}${compacto ? ` ${styles.rotuloCompacto}` : ""}`}>
        {rotulo}
        {obrigatorio ? <span className={styles.somenteLeitor}> (obrigatório)</span> : null}
      </label>
      {children}
      {erro ? <p className={styles.erro} role="alert">{erro}</p> : null}
    </div>
  );
}

function CaixaDeTexto({
  id,
  icone,
  invalido,
  ...entrada
}: { id: string; icone: LucideIcon; invalido?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={styles.caixa} data-invalido={invalido ? "true" : undefined}>
      <span className={styles.iconeDaCaixa}><Icone icone={icone} /></span>
      <input id={id} className={styles.entrada} aria-invalid={invalido ? true : undefined} {...entrada} />
    </div>
  );
}

/** Seletor de uma opção só (Radix Select): gatilho no padrão do campo e lista dentro do `<dialog>`. */
function Seletor({
  id,
  valor,
  aoMudar,
  icone,
  texto,
  opcoes,
  recipiente,
  invalido,
}: {
  id: string;
  valor: string;
  aoMudar: (valor: string) => void;
  icone: LucideIcon;
  texto: ReactNode;
  opcoes: { valor: string; rotulo: string; icone: LucideIcon; conteudo?: ReactNode }[];
  recipiente: HTMLElement | null;
  invalido?: boolean;
}) {
  return (
    <SelectPrimitive.Root value={valor} onValueChange={aoMudar}>
      <SelectPrimitive.Trigger
        id={id}
        aria-labelledby={`${id}-rotulo`}
        aria-invalid={invalido ? true : undefined}
        className={styles.gatilho}
      >
        <span className={styles.iconeDaCaixa}><Icone icone={icone} /></span>
        <span className={styles.valor}>{texto}</span>
        <span className={styles.seta}><Icone icone={ChevronDown} /></span>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal container={recipiente}>
        <SelectPrimitive.Content className={styles.menu} position="popper" align="start" sideOffset={6} collisionPadding={12}>
          <SelectPrimitive.Viewport className={styles.menuLista}>
            {opcoes.map((opcao) => (
              <SelectPrimitive.Item key={opcao.valor} value={opcao.valor} textValue={opcao.rotulo} className={styles.opcao}>
                <span className={styles.opcaoIcone}><Icone icone={opcao.icone} tamanho={18} /></span>
                <SelectPrimitive.ItemText className={styles.opcaoTexto}>{opcao.conteudo ?? opcao.rotulo}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className={styles.opcaoMarca}><Icone icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

function PessoaDoSeletor({ nome, email }: { nome: string; email: string }) {
  return (
    <span className={styles.pessoa}>
      <span className={styles.avatar}><Icone icone={User} tamanho={18} /></span>
      <span className={styles.pessoaTexto}>
        <span className={`ui-member-name ${styles.pessoaNome}`}>{nome}</span>
        <span className={styles.pessoaEmail}>{email}</span>
      </span>
    </span>
  );
}

const PRIORIDADES: { valor: DealPriority; rotulo: string }[] = [
  { valor: "urgente", rotulo: "Urgente" },
  { valor: "medio", rotulo: "Médio" },
  { valor: "normal", rotulo: "Normal" },
];

/** Selo de prioridade do cartão (Plugga/Selo pequeno, Figma 191:25868). */
function SeloDePrioridade({ valor }: { valor: DealPriority }) {
  return <span className={styles.selo} data-prioridade={valor}>{PRIORIDADES.find((p) => p.valor === valor)?.rotulo}</span>;
}

function mascaraTelefone(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 11);
  if (!d) return "";
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function mascaraDocumento(valor: string, tipo: "pf" | "pj"): string {
  const d = valor.replace(/\D/g, "");
  if (tipo === "pf") {
    const s = d.slice(0, 11);
    if (s.length <= 3) return s;
    if (s.length <= 6) return `${s.slice(0, 3)}.${s.slice(3)}`;
    if (s.length <= 9) return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6)}`;
    return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
  }
  const s = d.slice(0, 14);
  if (s.length <= 2) return s;
  if (s.length <= 5) return `${s.slice(0, 2)}.${s.slice(2)}`;
  if (s.length <= 8) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5)}`;
  if (s.length <= 12) return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8)}`;
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}

type LeadFormBaseProps = {
  modo: "criar" | "editar";
  negocioInicial?: Deal;
  pipelines: Pipeline[];
  pipelineInicial: Pipeline;
  etapaInicialId: string | null;
  usuarioId: string | null;
  podeAtribuir: boolean;
  responsaveis: PipelinePerson[];
  aoSalvar: (negocio: Deal) => void;
  aoFechar: () => void;
  /** Aberto por cima de outro modal (a ficha do lead): fundo mais escuro, como no Figma 03A. */
  sobreFicha?: boolean;
  /** Abre o negócio existente apontado pelo aviso de duplicidade (a API acha pelo e-mail, telefone ou documento). */
  aoAbrirExistente?: (negocio: DuplicateLeadMatch) => void;
};

function FormularioLeadModal({
  modo,
  negocioInicial,
  pipelines,
  pipelineInicial,
  etapaInicialId,
  usuarioId,
  podeAtribuir,
  responsaveis,
  aoSalvar,
  aoFechar,
  sobreFicha = false,
  aoAbrirExistente,
}: LeadFormBaseProps) {
  const isEditar = modo === "editar" && Boolean(negocioInicial);
  const [pipelineId, setPipelineId] = useState(negocioInicial?.pipelineId ?? pipelineInicial.id);
  const pipeline = pipelines.find((p) => p.id === pipelineId) ?? pipelineInicial;
  const equipe = responsaveis
    .filter((pessoa) => podeAtribuir || pessoa.id === usuarioId || pessoa.id === negocioInicial?.owner.id)
    .map((pessoa) => ({ ...pessoa, userId: pessoa.id }));

  const responsavelPadrao = () => {
    if (negocioInicial?.owner.id) return negocioInicial.owner.id;
    return usuarioId && equipe.some((m) => m.userId === usuarioId) ? usuarioId : (equipe[0]?.userId ?? "");
  };

  const [etapaId, setEtapaId] = useState(
    negocioInicial?.stageId ?? etapaInicialId ?? pipelineInicial.stages[0]?.id ?? "",
  );

  const tipoInicial: "pf" | "pj" = negocioInicial?.lead.personType === "pf" ? "pf" : "pj";
  const [nomeLead, setNomeLead] = useState(negocioInicial?.lead.name ?? "");
  const [telefoneLead, setTelefoneLead] = useState(
    negocioInicial?.lead.phone ? mascaraTelefone(negocioInicial.lead.phone) : "",
  );
  const [emailLead, setEmailLead] = useState(negocioInicial?.lead.email ?? "");
  const [tipoPessoa, setTipoPessoa] = useState<"pf" | "pj">(tipoInicial);
  const [documentoLead, setDocumentoLead] = useState(
    negocioInicial?.lead.document ? mascaraDocumento(negocioInicial.lead.document, tipoInicial) : "",
  );
  const [responsavelId, setResponsavelId] = useState(responsavelPadrao());
  const responsavelEfetivo = podeAtribuir ? responsavelId : (negocioInicial?.owner.id ?? usuarioId ?? "");
  // O Radix não aceita item de valor vazio: "sem" representa negócio sem prioridade.
  const [prioridade, setPrioridade] = useState<DealPriority | "sem">(negocioInicial?.priority ?? "sem");
  const [pedindoMotivo, setPedindoMotivo] = useState(false);

  const responsavelTriggerRef = useRef<HTMLButtonElement>(null);
  const [containerModal, setContainerModal] = useState<HTMLElement | null>(null);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [duplicidade, setDuplicidade] = useState<{ coincidencia: CoincidenciaDeLead; valor: string; negocios: DuplicateLeadMatch[] } | null>(null);
  const duplicidadesAvisadas = useRef(new Set<string>());

  function trocarPipeline(id: string) {
    const proximo = pipelines.find((p) => p.id === id);
    if (!proximo) return;
    setPipelineId(id);
    setEtapaId(proximo.stages[0]?.id ?? "");
  }

  async function salvar(motivoDoRetorno?: string, etapaEscolhida = etapaId): Promise<string | null> {
    const porCampo: Record<string, string> = {};

    if (!nomeLead.trim()) porCampo.nomeLead = "Informe o nome do lead.";
    const telLimpo = somenteDigitos(telefoneLead);
    const emailLimpo = emailLead.trim();
    if (!telLimpo && !emailLimpo) {
      porCampo.telefoneLead = "Informe pelo menos um telefone ou e-mail de contato.";
    }
    const docLimpo = somenteDigitos(documentoLead);
    if (docLimpo) {
      if (tipoPessoa === "pf" && !cpfValido(docLimpo)) {
        porCampo.documentoLead = "CPF inválido.";
      } else if (tipoPessoa === "pj" && !cnpjValido(docLimpo)) {
        porCampo.documentoLead = "CNPJ inválido.";
      }
    }
    if (!responsavelEfetivo) porCampo.ownerId = "Escolha o responsável.";

    if (Object.keys(porCampo).length > 0) {
      setErro({ mensagem: "Confira os campos destacados.", porCampo });
      return null;
    }

    // Voltar de etapa no mesmo pipeline pede o motivo antes de gravar qualquer coisa: a API recusa o retorno sem ele.
    if (negocioInicial && pipelineId === negocioInicial.pipelineId && ehRetorno(pipeline, negocioInicial, etapaId) && !motivoDoRetorno) {
      setErro(null);
      setPedindoMotivo(true);
      return null;
    }

    setEnviando(true);
    setErro(null);

    if (!isEditar) {
      const achados = await buscarPossiveisDuplicidades({ email: emailLimpo, phone: telefoneLead, document: documentoLead });
      const chave = achados.map((negocio) => negocio.id).join(",");
      if (achados.length > 0 && !duplicidadesAvisadas.current.has(chave)) {
        duplicidadesAvisadas.current.add(chave);
        const coincidencia = achados[0]!.matchedOn[0]!;
        const valor = coincidencia === "email" ? emailLimpo : coincidencia === "phone" ? telefoneLead : documentoLead;
        setEnviando(false);
        setDuplicidade({ coincidencia, valor, negocios: achados });
        return null;
      }
    }

    if (isEditar && negocioInicial) {
      let atualizado = negocioInicial;
      const resposta = await enviar<Deal>(`/api/leads/${negocioInicial.id}`, "PATCH", {
        version: negocioInicial.version,
        title: nomeLead.trim(),
        ownerId: responsavelEfetivo,
        lead: {
          personType: tipoPessoa,
          name: nomeLead.trim(),
          phone: telLimpo || null,
          email: emailLimpo || null,
          document: docLimpo || null,
        },
      });
      if (!resposta.ok) {
        setEnviando(false);
        setErro(resposta.erro);
        return resposta.erro.mensagem;
      }
      atualizado = resposta.dados;

      if (pipelineId !== atualizado.pipelineId) {
        const respTransf = await enviar<Deal>(`/api/leads/${atualizado.id}/transferencia`, "POST", {
          pipelineId,
          stageId: etapaId,
          ownerId: responsavelEfetivo,
          version: atualizado.version,
        });
        if (!respTransf.ok) {
          setEnviando(false);
          setErro(respTransf.erro);
          return respTransf.erro.mensagem;
        }
        atualizado = respTransf.dados;
      } else if (etapaEscolhida !== atualizado.stageId) {
        const respEtapa = await enviar<Deal>(`/api/leads/${atualizado.id}/etapa`, "POST", {
          stageId: etapaEscolhida,
          version: atualizado.version,
          origin: "quadro",
          ...(motivoDoRetorno ? { note: motivoDoRetorno } : {}),
        });
        if (!respEtapa.ok) {
          setEnviando(false);
          setErro(respEtapa.erro);
          return respEtapa.erro.mensagem;
        }
        atualizado = respEtapa.dados;
      }

      const novaPrioridade = prioridade === "sem" ? null : prioridade;
      if (novaPrioridade !== (negocioInicial.priority ?? null)) {
        const respPrioridade = await enviar<Deal>(`/api/leads/${atualizado.id}/prioridade`, "PATCH", { priority: novaPrioridade });
        if (!respPrioridade.ok) {
          setEnviando(false);
          setErro(respPrioridade.erro);
          return respPrioridade.erro.mensagem;
        }
        atualizado = respPrioridade.dados;
      }

      setEnviando(false);
      aoSalvar(atualizado);
      return null;
    }

    const respostaNegocio = await enviar<Deal>("/api/leads", "POST", {
      pipelineId,
      stageId: etapaId,
      title: nomeLead.trim(),
      value: null,
      expectedCloseDate: null,
      ownerId: responsavelEfetivo,
      tagIds: [],
      lead: {
        personType: tipoPessoa,
        name: nomeLead.trim(),
        phone: telLimpo || null,
        email: emailLimpo || null,
        document: docLimpo || null,
        postalCode: null,
        street: null,
        addressComplement: null,
        district: null,
        city: null,
        state: null,
        origin: null,
        notes: null,
        legalName: null,
      },
    });

    setEnviando(false);
    if (respostaNegocio.ok) {
      aoSalvar(respostaNegocio.dados);
    } else {
      setErro(respostaNegocio.erro);
    }
    return null;
  }

  const e = erro?.porCampo ?? {};
  const erroNome = e.nomeLead ?? e["lead.name"] ?? e.title;
  const erroTelefone = e.telefoneLead ?? e["lead.phone"];
  const erroEmail = e.emailLead ?? e["lead.email"];
  const erroDocumento = e.documentoLead ?? e["lead.document"];
  const mensagensDeCampo = [erroNome, erroTelefone, erroEmail, erroDocumento, e.ownerId, e.pipelineId, e.stageId].filter(Boolean);
  const responsavelAtual = equipe.find((m) => m.userId === responsavelEfetivo);
  const emailDoResponsavel = (m: (typeof equipe)[number]) => m.email || "Equipe comercial";
  const empresaDoPipeline = EMPRESAS_POR_ID[pipeline.companyId]?.nome ?? pipeline.companyId;
  const rotuloDoPipeline = (p: Pipeline) => `${p.name} · ${EMPRESAS_POR_ID[p.companyId]?.nome ?? p.companyId}`;
  const titulo = isEditar ? "Editar lead" : "Novo lead";
  const rotuloDoSalvar = enviando
    ? isEditar ? "Salvando…" : "Cadastrando…"
    : isEditar ? "Salvar alterações" : "Cadastrar lead";
  const IconeDoTitulo = isEditar ? Pencil : UserPlus;
  const IconeDoSalvar = isEditar ? Save : Plus;

  return (
    <>
    <Modal rotulo={titulo} aoFechar={aoFechar} className={`${styles.dialogo} ${isEditar ? styles.editar : styles.criar}${sobreFicha ? ` ${styles.sobreFicha}` : ""}`}>
      <div
        className={styles.estrutura}
        data-modo={isEditar ? "editar" : "criar"}
        ref={(node) => {
          const dialogo = node?.closest("dialog") ?? null;
          if (dialogo && containerModal !== dialogo) setContainerModal(dialogo);
        }}
      >
        <header className={styles.cabecalho}>
          <span className={styles.icone} aria-hidden="true"><IconeDoTitulo size={isEditar ? 22 : 18} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={styles.titulos}>
            <h2>{titulo}</h2>
            <p>
              <span className={styles.textoLongo}>
                {isEditar ? "Atualize os dados do contato e do negócio." : "Cadastre o contato e escolha onde ele entra no funil"}
              </span>
              <span className={styles.textoCurto}>
                {isEditar ? "Dados do contato e do negócio." : "Contato e etapa de entrada no funil"}
              </span>
            </p>
          </div>
          <FecharModal>
            {(fechar) => (
              <button type="button" className={styles.fechar} aria-label="Fechar" onClick={fechar}>
                <X size={isEditar ? 18 : 16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            )}
          </FecharModal>
        </header>

        <div className={styles.corpo}>
          {erro && mensagensDeCampo.length === 0 ? (
            <p className={styles.alerta} role="alert">
              {erro.mensagem || (isEditar ? "Não foi possível atualizar o lead." : "Não foi possível cadastrar o lead.")}
            </p>
          ) : null}

          <div className={styles.secao}>
            <div className={styles.par} data-par="funil">
              <Campo id="lead-pipeline" rotulo="Pipeline" erro={e.pipelineId}>
                <Seletor
                  id="lead-pipeline"
                  valor={pipelineId}
                  aoMudar={trocarPipeline}
                  icone={Kanban}
                  texto={rotuloDoPipeline(pipeline)}
                  opcoes={pipelines.map((p) => ({ valor: p.id, rotulo: rotuloDoPipeline(p), icone: Kanban }))}
                  recipiente={containerModal}
                  invalido={Boolean(e.pipelineId)}
                />
              </Campo>
              <Campo id="lead-etapa" rotulo={isEditar ? "Etapa atual" : "Etapa inicial"} erro={e.stageId}>
                <Seletor
                  id="lead-etapa"
                  valor={etapaId}
                  aoMudar={setEtapaId}
                  icone={Workflow}
                  texto={pipeline.stages.find((s) => s.id === etapaId)?.name ?? "Selecione a etapa"}
                  opcoes={pipeline.stages.map((s) => ({ valor: s.id, rotulo: s.name, icone: Workflow }))}
                  recipiente={containerModal}
                  invalido={Boolean(e.stageId)}
                />
              </Campo>
            </div>

            {!isEditar ? (
              <p className={styles.aviso}>
                <Icone icone={Building2} tamanho={16} />
                <span>
                  A empresa vem do pipeline: este lead pertence à <strong>{empresaDoPipeline}</strong>.
                </span>
              </p>
            ) : null}
          </div>

          <div className={styles.divisor} role="separator" />

          <div className={styles.secao}>
            <Campo id="lead-nome" rotulo="Nome do lead / Razão Social" obrigatorio erro={erroNome}>
              <CaixaDeTexto
                id="lead-nome"
                icone={IdCard}
                type="text"
                aria-required="true"
                invalido={Boolean(erroNome)}
                value={nomeLead}
                placeholder="Ex.: Condomínio Solar Ponta Negra"
                onChange={(ev) => setNomeLead(ev.target.value)}
              />
            </Campo>

            <div className={styles.par}>
              <Campo id="lead-telefone" rotulo="Telefone / WhatsApp" erro={erroTelefone}>
                <CaixaDeTexto
                  id="lead-telefone"
                  icone={Smartphone}
                  type="tel"
                  inputMode="tel"
                  maxLength={15}
                  invalido={Boolean(erroTelefone)}
                  value={telefoneLead}
                  placeholder="(92) 98765-4321"
                  onChange={(ev) => setTelefoneLead(mascaraTelefone(ev.target.value))}
                />
              </Campo>
              <Campo id="lead-email" rotulo="E-mail" erro={erroEmail}>
                <CaixaDeTexto
                  id="lead-email"
                  icone={Mail}
                  type="email"
                  invalido={Boolean(erroEmail)}
                  value={emailLead}
                  placeholder="contato@solarpn.com.br"
                  onChange={(ev) => setEmailLead(ev.target.value)}
                />
              </Campo>
            </div>

            <div className={styles.par}>
              <Campo id="lead-tipo-pessoa" rotulo="Tipo de pessoa">
                <Seletor
                  id="lead-tipo-pessoa"
                  valor={tipoPessoa}
                  aoMudar={(val) => {
                    const novoTipo = val as "pf" | "pj";
                    setTipoPessoa(novoTipo);
                    setDocumentoLead((atual) => mascaraDocumento(atual, novoTipo));
                  }}
                  icone={Users}
                  texto={tipoPessoa === "pj" ? "Pessoa Jurídica (PJ)" : "Pessoa Física (PF)"}
                  opcoes={[
                    { valor: "pj", rotulo: "Pessoa Jurídica (PJ)", icone: Building2 },
                    { valor: "pf", rotulo: "Pessoa Física (PF)", icone: User },
                  ]}
                  recipiente={containerModal}
                />
              </Campo>
              <Campo id="lead-documento" rotulo={tipoPessoa === "pf" ? "CPF" : "CNPJ"} erro={erroDocumento}>
                <CaixaDeTexto
                  id="lead-documento"
                  icone={FileText}
                  type="text"
                  inputMode="numeric"
                  maxLength={tipoPessoa === "pf" ? 14 : 18}
                  invalido={Boolean(erroDocumento)}
                  value={documentoLead}
                  placeholder={tipoPessoa === "pf" ? "000.000.000-00" : "12.345.678/0001-90"}
                  onChange={(ev) => setDocumentoLead(mascaraDocumento(ev.target.value, tipoPessoa))}
                />
              </Campo>
            </div>

            <Campo id="lead-responsavel" rotulo="Responsável da equipe" compacto erro={e.ownerId}>
              <SelectPrimitive.Root
                value={responsavelEfetivo}
                disabled={!podeAtribuir}
                onValueChange={(val) => {
                  setResponsavelId(val);
                  setErro((atual) => (atual ? { ...atual, porCampo: { ...atual.porCampo, ownerId: "" } } : null));
                }}
              >
                <SelectPrimitive.Trigger
                  ref={responsavelTriggerRef}
                  id="lead-responsavel"
                  className={`${styles.gatilho} ${styles.gatilhoPessoa}`}
                  aria-labelledby="lead-responsavel-rotulo"
                  aria-invalid={e.ownerId ? true : undefined}
                >
                  {responsavelAtual ? (
                    <PessoaDoSeletor nome={responsavelAtual.name} email={emailDoResponsavel(responsavelAtual)} />
                  ) : (
                    <span className={styles.vazio}>Selecione um responsável</span>
                  )}
                  <span className={styles.seta}><Icone icone={ChevronDown} /></span>
                </SelectPrimitive.Trigger>
                <SelectPrimitive.Portal container={containerModal}>
                  <SelectPrimitive.Content className={styles.menu} position="popper" align="start" sideOffset={6} collisionPadding={12}>
                    <SelectPrimitive.Viewport className={styles.menuLista}>
                      {equipe.length === 0 ? (
                        <p className={styles.menuVazio}>Nenhuma pessoa ativa com acesso ao CRM</p>
                      ) : (
                        equipe.map((m) => (
                          <SelectPrimitive.Item
                            key={m.userId}
                            value={m.userId}
                            textValue={m.name}
                            className={`${styles.opcao} ${styles.opcaoPessoa}`}
                          >
                            <SelectPrimitive.ItemText>
                              <PessoaDoSeletor nome={m.name} email={emailDoResponsavel(m)} />
                            </SelectPrimitive.ItemText>
                            <SelectPrimitive.ItemIndicator className={styles.opcaoMarca}><Icone icone={Check} tamanho={16} /></SelectPrimitive.ItemIndicator>
                          </SelectPrimitive.Item>
                        ))
                      )}
                    </SelectPrimitive.Viewport>
                  </SelectPrimitive.Content>
                </SelectPrimitive.Portal>
              </SelectPrimitive.Root>
            </Campo>

            {isEditar ? (
              <Campo id="lead-prioridade" rotulo="Prioridade">
                <Seletor
                  id="lead-prioridade"
                  valor={prioridade}
                  aoMudar={(valor) => setPrioridade(valor as DealPriority | "sem")}
                  icone={Flag}
                  texto={prioridade === "sem" ? "Sem prioridade" : <SeloDePrioridade valor={prioridade} />}
                  opcoes={[
                    { valor: "sem", rotulo: "Sem prioridade", icone: Flag },
                    ...PRIORIDADES.map((p) => ({ valor: p.valor, rotulo: p.rotulo, icone: Flag, conteudo: <SeloDePrioridade valor={p.valor} /> })),
                  ]}
                  recipiente={containerModal}
                />
              </Campo>
            ) : null}
          </div>
        </div>

        <footer className={styles.rodape}>
          <FecharModal>
            {(fechar) => <button type="button" className={styles.cancelar} onClick={fechar}>Cancelar</button>}
          </FecharModal>
          <button type="button" className={styles.salvar} disabled={enviando} aria-busy={enviando || undefined} onClick={() => void salvar()}>
            <IconeDoSalvar size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            <span>{rotuloDoSalvar}</span>
          </button>
        </footer>
      </div>
    </Modal>
    {pedindoMotivo && negocioInicial ? (
      <RetornarEtapaModal etapas={etapasAnteriores(pipeline, negocioInicial.stageId)} etapaDestinoId={etapaId}
        aoFechar={() => setPedindoMotivo(false)}
        aoConfirmar={async (destino, motivo) => {
          // O destino pode mudar no pop-up; o salvamento usa o que foi escolhido nele.
          setEtapaId(destino);
          return salvar(motivo, destino);
        }} />
    ) : null}
    {duplicidade ? (
      <PossivelDuplicidade coincidencia={duplicidade.coincidencia} valor={duplicidade.valor} negocios={duplicidade.negocios}
        aoAbrirExistente={aoAbrirExistente ? (negocio) => { setDuplicidade(null); aoFechar(); aoAbrirExistente(negocio); } : undefined}
        aoFechar={() => setDuplicidade(null)} />
    ) : null}
    </>
  );
}

/**
 * Modal CRM / 01E · Novo lead (Figma 201:43883).
 */
export function NovoNegocio({
  pipelines,
  pipelineInicial,
  etapaInicialId,
  usuarioId,
  podeAtribuir,
  responsaveis,
  aoCriar,
  aoFechar,
  aoAbrirExistente,
}: {
  pipelines: Pipeline[];
  pipelineInicial: Pipeline;
  etapaInicialId: string | null;
  usuarioId: string | null;
  podeAtribuir: boolean;
  responsaveis: PipelinePerson[];
  aoCriar: (negocio: Deal) => void;
  aoFechar: () => void;
  aoAbrirExistente?: (negocio: DuplicateLeadMatch) => void;
}) {
  return (
    <FormularioLeadModal
      modo="criar"
      pipelines={pipelines}
      pipelineInicial={pipelineInicial}
      etapaInicialId={etapaInicialId}
      usuarioId={usuarioId}
      podeAtribuir={podeAtribuir}
      responsaveis={responsaveis}
      aoSalvar={aoCriar}
      aoFechar={aoFechar}
      aoAbrirExistente={aoAbrirExistente}
    />
  );
}

/**
 * Modal CRM / 01F · Editar lead (Figma 318:257731).
 */
export function EditarLeadModal({
  negocio,
  pipelines,
  pipelineInicial,
  usuarioId,
  podeAtribuir,
  responsaveis,
  aoAtualizar,
  aoFechar,
  sobreFicha = false,
}: {
  negocio: Deal;
  pipelines: Pipeline[];
  pipelineInicial: Pipeline;
  usuarioId: string | null;
  podeAtribuir: boolean;
  responsaveis: PipelinePerson[];
  aoAtualizar: (negocio: Deal) => void;
  aoFechar: () => void;
  sobreFicha?: boolean;
}) {
  return (
    <FormularioLeadModal
      modo="editar"
      negocioInicial={negocio}
      pipelines={pipelines}
      pipelineInicial={pipelineInicial}
      etapaInicialId={negocio.stageId}
      usuarioId={usuarioId}
      podeAtribuir={podeAtribuir}
      responsaveis={responsaveis}
      aoSalvar={aoAtualizar}
      aoFechar={aoFechar}
      sobreFicha={sobreFicha}
    />
  );
}
