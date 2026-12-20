import { type ContractStatus, type ContractSummary } from "@plugga/shared";

/** Tom do selo (Plugga/Selo 191:25458): verde = em vigor, âmbar = em andamento, cinza = parado/encerrado. */
export type TomDoSelo = "verde" | "ambar" | "cinza";

/** Os 4 selos do Figma (Plugga/Selo 191:25458) e os estados da API que cada um agrupa. */
export type ChaveDoSelo = "vigente" | "aguardando" | "revisao" | "encerrado";

export const SELOS: Record<ChaveDoSelo, { rotulo: string; rotuloCompleto: string; tom: TomDoSelo; estados: readonly ContractStatus[] }> = {
  vigente: { rotulo: "Vigente", rotuloCompleto: "Vigente", tom: "verde", estados: ["ativo", "vencendo"] },
  aguardando: { rotulo: "Aguardando", rotuloCompleto: "Aguardando assinatura", tom: "ambar", estados: ["aguardando_assinatura"] },
  revisao: { rotulo: "Em revisão", rotuloCompleto: "Em revisão", tom: "ambar", estados: ["revisao_interna", "rascunho"] },
  encerrado: { rotulo: "Encerrado", rotuloCompleto: "Encerrado", tom: "cinza", estados: ["encerrado"] },
};

export function chaveDoSelo(status: ContractStatus): ChaveDoSelo {
  return (Object.keys(SELOS) as ChaveDoSelo[]).find((chave) => SELOS[chave].estados.includes(status))!;
}

export const SITUACOES: Record<ContractStatus, { rotulo: string; rotuloCompleto: string; tom: TomDoSelo }> = {
  rascunho: SELOS.revisao,
  revisao_interna: SELOS.revisao,
  aguardando_assinatura: SELOS.aguardando,
  ativo: SELOS.vigente,
  vencendo: SELOS.vigente,
  encerrado: SELOS.encerrado,
};

export type SegmentoDeContratos = "todas" | "vigentes" | "pendentes";

const VIGENTES: readonly ContractStatus[] = ["ativo", "vencendo"];
const PENDENTES: readonly ContractStatus[] = ["rascunho", "revisao_interna", "aguardando_assinatura"];

export function noSegmento(contrato: ContractSummary, segmento: SegmentoDeContratos): boolean {
  if (segmento === "vigentes") return VIGENTES.includes(contrato.status);
  if (segmento === "pendentes") return PENDENTES.includes(contrato.status);
  return true;
}

export function contarSegmentos(contratos: readonly ContractSummary[]) {
  return {
    total: contratos.length,
    vigentes: contratos.filter((c) => noSegmento(c, "vigentes")).length,
    pendentes: contratos.filter((c) => noSegmento(c, "pendentes")).length,
  };
}

/** A API encerra direto só de `ativo` ou `vencendo`; os demais estados respondem 409. */
export function podeEncerrar(status: ContractStatus): boolean {
  return status === "ativo" || status === "vencendo";
}

const FUSO = "America/Manaus";
const formatoCurto = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: FUSO });

/** `03 dez 2026`; vazio vira "—". */
export function dataCurta(valor: string | null): string {
  if (!valor) return "—";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return formatoCurto.format(data).replace(/\./g, "").replace(/ de /g, " ");
}

export function vigenciaDoContrato(contrato: Pick<ContractSummary, "startsAt" | "endsAt">): string {
  if (!contrato.startsAt && !contrato.endsAt) return "Vigência a definir";
  return `${dataCurta(contrato.startsAt)} – ${dataCurta(contrato.endsAt)}`;
}

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Campos que o Figma mostra e a API ainda não entrega (pedidos ao agente de API); sem dado, a tela mostra "—". */
export type ContratoDaLista = ContractSummary & {
  title?: string | null;
  code?: string | null;
  value?: string | null;
  valuePeriod?: string | null;
  companyId?: "plugga" | "waze" | null;
};

export function valorDoContrato(contrato: ContratoDaLista): string {
  if (!contrato.value) return "—";
  const numero = Number(contrato.value);
  if (Number.isNaN(numero)) return "—";
  const base = `R$ ${numero.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(numero) ? 0 : 2 })}`;
  return contrato.valuePeriod === "anual" ? `${base}/ano` : contrato.valuePeriod === "mensal" ? `${base}/mês` : base;
}

/** Linha de destaque dos pop-ups 09H/09I: `CT-0021 · Manutenção preventiva` (sem título/código na API, cai no cliente). */
export function itemDoContrato(contrato: ContratoDaLista): string {
  const partes = [contrato.code, contrato.title].filter(Boolean);
  return partes.length ? partes.join(" · ") : contrato.clientName;
}

/** Linha de apoio: `R$ 4.800/ano · Vigente`. */
export function detalheDoContrato(contrato: ContratoDaLista): string {
  return `${valorDoContrato(contrato)} · ${SITUACOES[contrato.status].rotulo}`;
}

/** Título dos pop-ups: `Encerrar CT-0021?`; sem código, `Encerrar contrato?`. */
export function tituloDoPopup(acao: "Encerrar" | "Excluir", contrato: ContratoDaLista): string {
  return `${acao} ${contrato.code ?? "contrato"}?`;
}
