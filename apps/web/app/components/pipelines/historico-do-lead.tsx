"use client";

import { listDealHistoryResponseSchema, type DealHistoryEntry, type DealHistoryValue } from "@plugga/shared";
import { ArrowRight, Archive, CircleCheck, CircleX, Flag, History, MessageSquare, Paperclip, Pencil, RotateCcw, UserRoundPlus, Workflow, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { enviar } from "../../lib/clientes";
import { formatarBRL, formatarDataHora } from "../../lib/format";
import { agruparHistoricoPorDia, formatarHoraHistorico } from "../../lib/historico-lead";
import { displayDate } from "../ui/date-value";
import estilos from "./linha-do-tempo-do-lead.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** Rótulo do campo e se o substantivo é feminino ("Anotação atualizada", "Investimento atualizado"). */
const CAMPOS: Record<string, { rotulo: string; feminino?: boolean; plural?: boolean }> = {
  "solar:principalUc": { rotulo: "UC principal", feminino: true }, "solar:beneficiaryUcs": { rotulo: "UCs beneficiárias", feminino: true, plural: true }, "solar:primaryEnergyBillDocumentId": { rotulo: "Conta de energia principal", feminino: true },
  "lead.companyName": { rotulo: "Empresa", feminino: true }, "lead.landlinePhone": { rotulo: "Telefone fixo" }, "lead.website": { rotulo: "Site" }, "lead.mainInterest": { rotulo: "Segmento / interesse principal" },
  "lead.jobTitle": { rotulo: "Cargo / função do contato" }, title: { rotulo: "Título" }, value: { rotulo: "Investimento" }, expectedCloseDate: { rotulo: "Previsão de fechamento", feminino: true },
  ownerId: { rotulo: "Responsável" }, owner: { rotulo: "Responsável" }, tagIds: { rotulo: "Etiquetas", feminino: true, plural: true }, tags: { rotulo: "Etiquetas", feminino: true, plural: true }, contact: { rotulo: "Contato" },
  "lead.name": { rotulo: "Nome do lead" }, "lead.email": { rotulo: "E-mail" }, "lead.phone": { rotulo: "Telefone" }, "lead.origin": { rotulo: "Origem", feminino: true },
  "lead.notes": { rotulo: "Anotação", feminino: true }, "lead.document": { rotulo: "Documento" }, "lead.legalName": { rotulo: "Razão social", feminino: true }, "lead.personType": { rotulo: "Tipo de pessoa" },
  "lead.street": { rotulo: "Logradouro" }, "lead.city": { rotulo: "Cidade", feminino: true }, "lead.state": { rotulo: "UF", feminino: true }, "lead.postalCode": { rotulo: "CEP" },
  "lead.district": { rotulo: "Bairro" }, "lead.addressComplement": { rotulo: "Complemento" },
};
const ICONES: Record<DealHistoryEntry["kind"], LucideIcon> = {
  created: UserRoundPlus, stage_changed: Workflow, priority_changed: Flag, document_added: Paperclip, document_archived: Archive,
  client_converted: UserRoundPlus, won: CircleCheck, lost: CircleX, transferred: ArrowRight, field_changed: Pencil, archived: Archive, restored: RotateCcw, reopened: RotateCcw,
};
const TITULOS: Record<Exclude<DealHistoryEntry["kind"], "field_changed">, string> = {
  created: "Lead cadastrado", stage_changed: "Etapa alterada", priority_changed: "Prioridade alterada", document_added: "Documento adicionado", document_archived: "Documento arquivado",
  client_converted: "Lead convertido em cliente", won: "Negócio ganho", lost: "Negócio perdido", transferred: "Pipeline alterado",
  archived: "Negócio arquivado", restored: "Negócio restaurado", reopened: "Negócio reaberto",
};
const PRIORIDADES = { urgente: "Urgente", medio: "Médio", normal: "Normal" };

function valor(conteudo: DealHistoryValue): string {
  if (conteudo === null || conteudo === "") return "Não informado";
  if (typeof conteudo === "boolean") return conteudo ? "Sim" : "Não";
  if (typeof conteudo === "string") return conteudo;
  return Array.isArray(conteudo) ? conteudo.map((item) => item.name).join(", ") || "Nenhuma" : conteudo.name;
}

function tituloDoEvento(entrada: DealHistoryEntry): string {
  if (entrada.kind !== "field_changed") return TITULOS[entrada.kind];
  if (entrada.field?.startsWith("custom:")) return `${entrada.field.slice(7)} atualizado`;
  const campo = entrada.field ? CAMPOS[entrada.field] : undefined;
  if (!campo) return "Dados do lead atualizados";
  return `${campo.rotulo} ${campo.feminino ? "atualizada" : "atualizado"}${campo.plural ? "s" : ""}`;
}

function EventoDoHistorico({ entrada }: { entrada: DealHistoryEntry }) {
  const anotacao = entrada.kind === "field_changed" && entrada.field === "lead.notes";
  const Icone = anotacao ? MessageSquare : ICONES[entrada.kind];
  const nome = entrada.actor?.name ?? "Autor não informado";
  const valorDoCampo = (conteudo: DealHistoryValue) => {
    if (typeof conteudo === "string" && conteudo !== "") {
      if (entrada.field === "value") return formatarBRL(conteudo);
      if (entrada.field === "expectedCloseDate") return displayDate(conteudo) || conteudo;
    }
    return valor(conteudo);
  };
  const prioridade = entrada.kind === "priority_changed" ? (entrada.toPriority ? PRIORIDADES[entrada.toPriority] : "Sem prioridade") : null;
  /** Voltar de etapa exige motivo: a API grava no mesmo evento (field "note"). */
  const motivoDoRetorno = entrada.kind === "stage_changed" && entrada.field === "note" && typeof entrada.after === "string" ? entrada.after : null;
  let detalhe: React.ReactNode = null;
  if (anotacao) detalhe = <div className={`${estilos.detalhe} ${estilos.anotacao}`}>{valor(entrada.after)}</div>;
  else if (entrada.kind === "reopened" && typeof entrada.after === "string" && entrada.after) detalhe = <div className={`${estilos.detalhe} ${estilos.anotacao}`}>{entrada.after}</div>;
  else if (entrada.kind === "field_changed") detalhe = <div className={estilos.detalhe}><span className={estilos.antes}>{valorDoCampo(entrada.before)}</span><ArrowRight size={14} {...ICONE} className={estilos.seta} /><span className={estilos.depois}>{valorDoCampo(entrada.after)}</span></div>;
  else if (entrada.fromStageName || entrada.toStageName) detalhe = <div className={estilos.detalhe}><span className={estilos.etapa}>{entrada.fromStageName ?? "Sem etapa"}</span><ArrowRight size={14} {...ICONE} className={estilos.seta} /><span className={estilos.etapa}>{entrada.toStageName ?? "Sem etapa"}</span></div>;
  else if (entrada.fromPipelineName || entrada.toPipelineName) detalhe = <div className={estilos.detalhe}><span className={estilos.etapa}>{entrada.fromPipelineName ?? "Sem pipeline"}</span><ArrowRight size={14} {...ICONE} className={estilos.seta} /><span className={estilos.etapa}>{entrada.toPipelineName ?? "Sem pipeline"}</span></div>;
  else if ((entrada.kind === "document_added" || entrada.kind === "document_archived") && entrada.after) detalhe = <div className={`${estilos.detalhe} ${estilos.documento}`}><Paperclip size={14} {...ICONE} /><span>{valor(entrada.after)}</span></div>;
  else if (prioridade) detalhe = <div className={`${estilos.detalhe} ${prioridade === "Urgente" ? estilos.urgente : ""}`}>{prioridade}</div>;
  return <li className={estilos.evento}>
    <span className={estilos.marcador} aria-hidden="true"><Icone size={18} {...ICONE} /></span>
    <div className={estilos.conteudo} data-lateral={prioridade ? "" : undefined}>
      <div className={estilos.texto}>
        <h4 className={estilos.titulo}>{tituloDoEvento(entrada)}</h4>
        <p className={estilos.meta}>{nome} · <time dateTime={entrada.occurredAt} title={formatarDataHora(entrada.occurredAt)}>{formatarHoraHistorico(entrada.occurredAt)}</time></p>
        {motivoDoRetorno ? <p className={estilos.motivo}>{motivoDoRetorno}</p> : null}
      </div>
      {detalhe}
    </div>
  </li>;
}

export function HistoricoDoLead({ id, ativo, revisao }: { id: string; ativo: boolean; revisao: number }) {
  const [entradas, setEntradas] = useState<DealHistoryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async (proximo?: string) => {
    setCarregando(true); setErro(null);
    const resposta = await enviar<unknown>(`/api/leads/${id}/historico?limit=30${proximo ? `&cursor=${encodeURIComponent(proximo)}` : ""}`, "GET");
    setCarregando(false);
    if (!resposta.ok) { setErro(resposta.erro.mensagem); return; }
    const dados = listDealHistoryResponseSchema.safeParse(resposta.dados);
    if (!dados.success) { setErro("Não foi possível interpretar o histórico."); return; }
    setEntradas((atuais) => proximo ? [...atuais, ...dados.data.entries.filter((item) => !atuais.some((existente) => existente.id === item.id))] : dados.data.entries);
    setCursor(dados.data.nextCursor); setCarregado(true);
  }, [id]);
  useEffect(() => { if (ativo) void carregar(); }, [ativo, revisao, carregar]);
  const vazio = carregado && !carregando && !erro && !entradas.length;
  return <section className={estilos.historico} aria-label="Histórico do lead" aria-busy={carregando}>
    {erro ? <div role="alert" className={estilos.erro}>{erro} <button type="button" className={estilos.carregarMais} disabled={carregando} onClick={() => void carregar()}>Tentar novamente</button></div> : null}
    {vazio ? <div className={estilos.vazio}>
      <span className={estilos.vazioIcone} aria-hidden="true"><History size={20} {...ICONE} /></span>
      <div className={estilos.vazioTexto}><h3>Nenhuma alteração registrada</h3><p>As alterações neste lead aparecem aqui em ordem de data.</p></div>
    </div> : null}
    {entradas.length ? <>
      <header className={estilos.cabecalho}><h3>Histórico</h3><p>Tudo o que mudou neste lead, com data e autoria.</p></header>
      <div className={estilos.painel}>
        {agruparHistoricoPorDia(entradas).map((grupo) => <section key={grupo.data} className={estilos.dia} aria-label={grupo.rotulo}>
          <h3>{grupo.rotulo}</h3>
          <ol className={estilos.eventos}>{grupo.entradas.map((entrada) => <EventoDoHistorico key={entrada.id} entrada={entrada} />)}</ol>
        </section>)}
        {cursor ? <button type="button" className={estilos.carregarMais} disabled={carregando} onClick={() => void carregar(cursor)}>Carregar mais atividades</button> : null}
      </div>
    </> : null}
  </section>;
}
