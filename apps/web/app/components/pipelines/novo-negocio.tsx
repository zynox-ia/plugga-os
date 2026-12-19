"use client";

import {
  cnpjValido,
  cpfValido,
  somenteDigitos,
  type Deal,
  type Pipeline,
  type PipelinePerson,
} from "@plugga/shared";
import {
  Building2,
  Contact,
  FileText,
  GitBranch,
  Kanban,
  Mail,
  Pencil,
  Plus,
  Save,
  Smartphone,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import { useRef, useState } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { Alert, Dialog } from "../ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "../ui/shadcn/select";
import styles from "./modal-lead-figma.module.css";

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

  const responsavelTriggerRef = useRef<HTMLButtonElement>(null);
  const [containerModal, setContainerModal] = useState<HTMLElement | null>(null);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);

  function trocarPipeline(id: string) {
    const proximo = pipelines.find((p) => p.id === id);
    if (!proximo) return;
    setPipelineId(id);
    setEtapaId(proximo.stages[0]?.id ?? "");
  }

  async function salvar() {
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
      return setErro({ mensagem: "Confira os campos destacados.", porCampo });
    }

    setEnviando(true);
    setErro(null);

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
        return setErro(resposta.erro);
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
          return setErro(respTransf.erro);
        }
        atualizado = respTransf.dados;
      } else if (etapaId !== atualizado.stageId) {
        const respEtapa = await enviar<Deal>(`/api/leads/${atualizado.id}/etapa`, "POST", {
          stageId: etapaId,
          version: atualizado.version,
          origin: "quadro",
        });
        if (!respEtapa.ok) {
          setEnviando(false);
          return setErro(respEtapa.erro);
        }
        atualizado = respEtapa.dados;
      }

      setEnviando(false);
      aoSalvar(atualizado);
      return;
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
  }

  const e = erro?.porCampo ?? {};
  const responsavelAtual = equipe.find((m) => m.userId === responsavelEfetivo);
  const emailDoResponsavel = (m: (typeof equipe)[number]) => m.email || "Equipe comercial";

  return (
    <Dialog
      className={styles.dialog}
      title={isEditar ? "Editar lead" : "Novo lead"}
      accessibleLabel={isEditar ? "Editar lead" : "Novo lead"}
      description={
        isEditar
          ? "Atualize os dados do contato e do negócio."
          : "Cadastre o contato e escolha onde ele entra no funil"
      }
      icon={isEditar ? <Pencil size={18} strokeWidth={1.8} /> : <UserPlus size={18} strokeWidth={1.8} />}
      onClose={aoFechar}
      size="media"
      footer={
        <button
          type="button"
          className={styles.submitBtn}
          disabled={enviando}
          onClick={() => void salvar()}
        >
          {isEditar ? <Save size={15} strokeWidth={1.9} aria-hidden="true" /> : <Plus size={16} strokeWidth={2.2} aria-hidden="true" />}
          <span>
            {enviando
              ? isEditar
                ? "Salvando…"
                : "Cadastrando…"
              : isEditar
                ? "Salvar alterações"
                : "Cadastrar lead"}
          </span>
        </button>
      }
    >
      <div
        className={styles.form}
        ref={(node) => {
          if (node && containerModal !== node) setContainerModal(node);
        }}
      >
        {erro ? (
          <Alert
            tone="danger"
            title={
              Object.values(erro.porCampo).filter(Boolean).join(" · ") ||
              erro.mensagem ||
              (isEditar ? "Não foi possível atualizar o lead." : "Não foi possível cadastrar o lead.")
            }
          />
        ) : null}

        <div className={styles.grid2}>
          <div className={styles.field}>
            <label id="lead-pipeline-label" htmlFor="lead-pipeline" className={styles.label}>Pipeline</label>
            <Select value={pipelineId} onValueChange={trocarPipeline}>
              <SelectTrigger
                id="lead-pipeline"
                aria-labelledby="lead-pipeline-label"
                className={`${styles.selectTrigger}${e.pipelineId ? ` ${styles.inputWrapError}` : ""}`}
              >
                <span className={styles.selectTriggerInner}>
                  <span className={styles.inputIcon} aria-hidden="true"><Kanban size={16} strokeWidth={1.7} /></span>
                  <span className={styles.selectValueText}>
                    {pipeline.name} · {EMPRESAS_POR_ID[pipeline.companyId]?.nome ?? pipeline.companyId}
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent
                container={containerModal}
                className={styles.ownerPopover}
                style={{ width: "var(--radix-select-trigger-width)", maxHeight: "260px" }}
              >
                {pipelines.map((p) => {
                  const label = `${p.name} · ${EMPRESAS_POR_ID[p.companyId]?.nome ?? p.companyId}`;
                  return (
                    <SelectItem key={p.id} value={p.id} textValue={label} className={styles.selectOption}>
                      <span className={styles.optionRow}>
                        <span className={styles.optionIcon} aria-hidden="true"><Kanban size={15} strokeWidth={1.7} /></span>
                        <span>{label}</span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {e.pipelineId ? <p className={styles.fieldError} role="alert">{e.pipelineId}</p> : null}
          </div>

          <div className={styles.field}>
            <label id="lead-etapa-label" htmlFor="lead-etapa" className={styles.label}>
              {isEditar ? "Etapa atual" : "Etapa inicial"}
            </label>
            <Select value={etapaId} onValueChange={setEtapaId}>
              <SelectTrigger
                id="lead-etapa"
                aria-labelledby="lead-etapa-label"
                className={`${styles.selectTrigger}${e.stageId ? ` ${styles.inputWrapError}` : ""}`}
              >
                <span className={styles.selectTriggerInner}>
                  <span className={styles.inputIcon} aria-hidden="true"><GitBranch size={16} strokeWidth={1.7} /></span>
                  <span className={styles.selectValueText}>
                    {pipeline.stages.find((s) => s.id === etapaId)?.name ?? "Selecione a etapa"}
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent
                container={containerModal}
                className={styles.ownerPopover}
                style={{ width: "var(--radix-select-trigger-width)", maxHeight: "260px" }}
              >
                {pipeline.stages.map((s) => (
                  <SelectItem key={s.id} value={s.id} textValue={s.name} className={styles.selectOption}>
                    <span className={styles.optionRow}>
                      <span className={styles.optionIcon} aria-hidden="true"><GitBranch size={15} strokeWidth={1.7} /></span>
                      <span>{s.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {e.stageId ? <p className={styles.fieldError} role="alert">{e.stageId}</p> : null}
          </div>
        </div>

        {!isEditar ? (
          <div className={styles.notice}>
            <Building2 size={15} strokeWidth={1.7} aria-hidden="true" />
            <span>
              A empresa vem do pipeline: este lead pertence à{" "}
              <strong className={styles.noticeStrong}>
                {EMPRESAS_POR_ID[pipeline.companyId]?.nome ?? pipeline.companyId}
              </strong>.
            </span>
          </div>
        ) : null}

        <div className={styles.divider} role="separator" />

        <div className={styles.field}>
          <label htmlFor="lead-nome" className={styles.label}>Nome do lead / Razão Social</label>
          <div className={`${styles.inputWrap}${(e.nomeLead ?? e["lead.name"] ?? e.title) ? ` ${styles.inputWrapError}` : ""}`}>
            <span className={styles.inputIcon} aria-hidden="true"><Contact size={16} strokeWidth={1.7} /></span>
            <input
              id="lead-nome"
              type="text"
              className={styles.input}
              value={nomeLead}
              placeholder="Ex.: Condomínio Solar Ponta Negra"
              onChange={(ev) => setNomeLead(ev.target.value)}
            />
          </div>
          {(e.nomeLead ?? e["lead.name"] ?? e.title) ? (
            <p className={styles.fieldError} role="alert">{e.nomeLead ?? e["lead.name"] ?? e.title}</p>
          ) : null}
        </div>

        <div className={styles.grid2}>
          <div className={styles.field}>
            <label htmlFor="lead-telefone" className={styles.label}>Telefone / WhatsApp</label>
            <div className={`${styles.inputWrap}${(e.telefoneLead ?? e["lead.phone"]) ? ` ${styles.inputWrapError}` : ""}`}>
              <span className={styles.inputIcon} aria-hidden="true"><Smartphone size={16} strokeWidth={1.7} /></span>
              <input
                id="lead-telefone"
                type="tel"
                inputMode="tel"
                maxLength={15}
                className={styles.input}
                value={telefoneLead}
                placeholder="(92) 98765-4321"
                onChange={(ev) => setTelefoneLead(mascaraTelefone(ev.target.value))}
              />
            </div>
            {(e.telefoneLead ?? e["lead.phone"]) ? (
              <p className={styles.fieldError} role="alert">{e.telefoneLead ?? e["lead.phone"]}</p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="lead-email" className={styles.label}>E-mail</label>
            <div className={`${styles.inputWrap}${(e.emailLead ?? e["lead.email"]) ? ` ${styles.inputWrapError}` : ""}`}>
              <span className={styles.inputIcon} aria-hidden="true"><Mail size={16} strokeWidth={1.7} /></span>
              <input
                id="lead-email"
                type="email"
                className={styles.input}
                value={emailLead}
                placeholder="contato@solarpn.com.br"
                onChange={(ev) => setEmailLead(ev.target.value)}
              />
            </div>
            {(e.emailLead ?? e["lead.email"]) ? (
              <p className={styles.fieldError} role="alert">{e.emailLead ?? e["lead.email"]}</p>
            ) : null}
          </div>
        </div>

        <div className={styles.grid2}>
          <div className={styles.field}>
            <label id="lead-tipo-pessoa-label" htmlFor="lead-tipo-pessoa" className={styles.label}>Tipo de pessoa</label>
            <Select
              value={tipoPessoa}
              onValueChange={(val) => {
                const novoTipo = val as "pf" | "pj";
                setTipoPessoa(novoTipo);
                setDocumentoLead((atual) => mascaraDocumento(atual, novoTipo));
              }}
            >
              <SelectTrigger
                id="lead-tipo-pessoa"
                aria-labelledby="lead-tipo-pessoa-label"
                className={styles.selectTrigger}
              >
                <span className={styles.selectTriggerInner}>
                  <span className={styles.inputIcon} aria-hidden="true"><Users size={16} strokeWidth={1.7} /></span>
                  <span className={styles.selectValueText}>
                    {tipoPessoa === "pj" ? "Pessoa Jurídica (PJ)" : "Pessoa Física (PF)"}
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent
                container={containerModal}
                className={styles.ownerPopover}
                style={{ width: "var(--radix-select-trigger-width)" }}
              >
                <SelectItem value="pj" textValue="Pessoa Jurídica (PJ)" className={styles.selectOption}>
                  <span className={styles.optionRow}>
                    <span className={styles.optionIcon} aria-hidden="true"><Building2 size={15} strokeWidth={1.7} /></span>
                    <span>Pessoa Jurídica (PJ)</span>
                  </span>
                </SelectItem>
                <SelectItem value="pf" textValue="Pessoa Física (PF)" className={styles.selectOption}>
                  <span className={styles.optionRow}>
                    <span className={styles.optionIcon} aria-hidden="true"><User size={15} strokeWidth={1.7} /></span>
                    <span>Pessoa Física (PF)</span>
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className={styles.field}>
            <label htmlFor="lead-documento" className={styles.label}>
              {tipoPessoa === "pf" ? "CPF" : "CNPJ"}
            </label>
            <div className={`${styles.inputWrap}${(e.documentoLead ?? e["lead.document"]) ? ` ${styles.inputWrapError}` : ""}`}>
              <span className={styles.inputIcon} aria-hidden="true"><FileText size={16} strokeWidth={1.7} /></span>
              <input
                id="lead-documento"
                type="text"
                inputMode="numeric"
                maxLength={tipoPessoa === "pf" ? 14 : 18}
                className={styles.input}
                value={documentoLead}
                placeholder={tipoPessoa === "pf" ? "000.000.000-00" : "12.345.678/0001-90"}
                onChange={(ev) => setDocumentoLead(mascaraDocumento(ev.target.value, tipoPessoa))}
              />
            </div>
            {(e.documentoLead ?? e["lead.document"]) ? (
              <p className={styles.fieldError} role="alert">{e.documentoLead ?? e["lead.document"]}</p>
            ) : null}
          </div>
        </div>

        <div className={styles.field}>
          <label id="negocio-responsavel-label" htmlFor="lead-responsavel" className={styles.label}>
            Responsável da equipe
          </label>
          <Select
            value={responsavelEfetivo}
            disabled={!podeAtribuir}
            onValueChange={(val) => {
              setResponsavelId(val);
              setErro((atual) => (atual ? { ...atual, porCampo: { ...atual.porCampo, ownerId: "" } } : null));
            }}
          >
            <SelectTrigger
              ref={responsavelTriggerRef}
              id="lead-responsavel"
              className={styles.ownerTrigger}
              aria-labelledby="negocio-responsavel-label"
              aria-invalid={Boolean(e.ownerId)}
            >
              {responsavelAtual ? (
                <div className={styles.ownerProfile}>
                  <span className={styles.ownerAvatar} aria-hidden="true">
                    <User size={15} strokeWidth={1.8} />
                  </span>
                  <div className={styles.ownerText}>
                    <span className={styles.ownerName}>{responsavelAtual.name}</span>
                    <span className={styles.ownerEmail}>{emailDoResponsavel(responsavelAtual)}</span>
                  </div>
                </div>
              ) : (
                <span style={{ color: "#596e6e", fontSize: "13px" }}>Selecione um responsável</span>
              )}
            </SelectTrigger>
            <SelectContent
              container={containerModal}
              className={styles.ownerPopover}
              style={{ width: "var(--radix-select-trigger-width)", maxHeight: "260px" }}
            >
              {equipe.length === 0 ? (
                <div style={{ padding: "12px", textAlign: "center", color: "#596e6e", fontSize: "12px" }}>
                  Nenhuma pessoa ativa com acesso ao CRM
                </div>
              ) : (
                equipe.map((m) => (
                  <SelectItem
                    key={m.userId}
                    value={m.userId}
                    textValue={m.name}
                    style={{ minHeight: "46px", padding: "6px 12px" }}
                  >
                    <div className={styles.ownerProfile}>
                      <span className={styles.ownerAvatar} aria-hidden="true">
                        <User size={15} strokeWidth={1.8} />
                      </span>
                      <div className={styles.ownerText}>
                        <span className={styles.ownerName}>{m.name}</span>
                        <span className={styles.ownerEmail}>{emailDoResponsavel(m)}</span>
                      </div>
                    </div>
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          {e.ownerId ? <p className={styles.fieldError} role="alert">{e.ownerId}</p> : null}
        </div>
      </div>
    </Dialog>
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
}: {
  pipelines: Pipeline[];
  pipelineInicial: Pipeline;
  etapaInicialId: string | null;
  usuarioId: string | null;
  podeAtribuir: boolean;
  responsaveis: PipelinePerson[];
  aoCriar: (negocio: Deal) => void;
  aoFechar: () => void;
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
}: {
  negocio: Deal;
  pipelines: Pipeline[];
  pipelineInicial: Pipeline;
  usuarioId: string | null;
  podeAtribuir: boolean;
  responsaveis: PipelinePerson[];
  aoAtualizar: (negocio: Deal) => void;
  aoFechar: () => void;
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
    />
  );
}
