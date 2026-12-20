import { CONTRACT_STATUS_SEQUENCE, type ContractStatus, type ContractSummary } from "@plugga/shared";

/** Tom do selo (Plugga/Selo 191:25458): verde = em vigor, âmbar = em andamento, cinza = parado/encerrado. */
export type TomDoSelo = "verde" | "ambar" | "cinza";

export const SITUACOES: Record<ContractStatus, { rotulo: string; rotuloCompleto: string; tom: TomDoSelo }> = {
  rascunho: { rotulo: "Rascunho", rotuloCompleto: "Rascunho", tom: "cinza" },
  revisao_interna: { rotulo: "Em revisão", rotuloCompleto: "Em revisão interna", tom: "ambar" },
  aguardando_assinatura: { rotulo: "Aguardando", rotuloCompleto: "Aguardando assinatura", tom: "ambar" },
  ativo: { rotulo: "Vigente", rotuloCompleto: "Vigente", tom: "verde" },
  vencendo: { rotulo: "Vencendo", rotuloCompleto: "Vencendo", tom: "ambar" },
  encerrado: { rotulo: "Encerrado", rotuloCompleto: "Encerrado", tom: "cinza" },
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

/** A API só deixa o contrato andar para o passo seguinte da sequência. */
export function podeEncerrar(status: ContractStatus): boolean {
  const indice = CONTRACT_STATUS_SEQUENCE.indexOf(status);
  return CONTRACT_STATUS_SEQUENCE[indice + 1] === "encerrado";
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
