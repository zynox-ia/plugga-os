import type { ContractStatus, ContractSummary } from "@plugga/shared";

/** Tom do selo (Plugga/Selo 191:25458): verde = em vigor, âmbar = em andamento, cinza = parado/encerrado. */
export type TomDoSelo = "verde" | "ambar" | "cinza";

export const SITUACAO_DO_CONTRATO: Record<ContractStatus, { rotulo: string; tom: TomDoSelo }> = {
  rascunho: { rotulo: "Rascunho", tom: "cinza" },
  revisao_interna: { rotulo: "Em revisão interna", tom: "ambar" },
  aguardando_assinatura: { rotulo: "Aguardando assinatura", tom: "ambar" },
  ativo: { rotulo: "Vigente", tom: "verde" },
  vencendo: { rotulo: "Vencendo", tom: "ambar" },
  encerrado: { rotulo: "Encerrado", tom: "cinza" },
};

const EM_VIGOR: readonly ContractStatus[] = ["ativo", "vencendo"];

const FUSO = "America/Manaus";
const formatoDeData = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: FUSO });

/** `03/12/2026`; vazio ou inválido vira `null`. */
export function dataDoContrato(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : formatoDeData.format(data);
}

/** `03/12/2026 – 03/12/2027`; só uma ponta vira `a partir de` / `até`; sem datas, `Vigência a definir`. */
export function vigenciaDoContrato(contrato: Pick<ContractSummary, "startsAt" | "endsAt">): string {
  const inicio = dataDoContrato(contrato.startsAt);
  const fim = dataDoContrato(contrato.endsAt);
  if (inicio && fim) return `${inicio} – ${fim}`;
  if (inicio) return `A partir de ${inicio}`;
  if (fim) return `Até ${fim}`;
  return "Vigência a definir";
}

/** Última linha do card: o que o contrato tem de mais útil e real (assinatura, nota da próxima ação ou criação). */
export function linhaDeSituacao(contrato: ContractSummary): string {
  const assinado = dataDoContrato(contrato.signedAt);
  if (assinado) return `Assinado em ${assinado}`;
  if (contrato.nextActionNote) return contrato.nextActionNote;
  return `Atualizado em ${dataDoContrato(contrato.updatedAt) ?? "—"}`;
}

export function resumoDosContratos(contratos: readonly ContractSummary[]): string {
  const total = contratos.length;
  const vigentes = contratos.filter((contrato) => EM_VIGOR.includes(contrato.status)).length;
  const lista = [`${total} ${total === 1 ? "contrato" : "contratos"}`];
  if (vigentes > 0) lista.push(`${vigentes} ${vigentes === 1 ? "vigente" : "vigentes"}`);
  return lista.join(" · ");
}
