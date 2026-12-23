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
const ASSINADOS: readonly ContractStatus[] = ["ativo", "vencendo", "encerrado"];

/** Texto de um dado que ainda não existe na API (nunca inventado). */
export const SEM_DADO = "—";

/** Campos da API com o nome e o tipo que a tela usa. */
type CamposDoContrato = {
  /** "CT-0018" */
  codigo: string | null;
  /** "Usina solar · 75 kWp" */
  titulo: string | null;
  /** Valor em reais (o período fica em `valuePeriod`). */
  valor: number | null;
};

/**
 * Campos que o Figma mostra e a API de contratos (`ContractSummary`) ainda não devolve.
 * Quando a API ganhar cada um, basta lê-lo aqui: a tela já o exibe (hoje chegam `null` e saem como "—").
 */
export type CamposPendentesDaApi = {
  /** "PROP-034" */
  proposta: string | null;
  /** "PRJ-0042" */
  projeto: string | null;
  /** Quando o contrato foi enviado para assinatura (ISO). */
  enviadoEm: string | null;
  /** Nome do PDF anexado ("CT-0018 · assinado.pdf"). */
  arquivo: string | null;
  /** Data (ISO) de cada etapa da Autentique. */
  etapas: { enviado: string | null; cliente: string | null; plugga: string | null };
};

export type ContratoDaTela = ContractSummary & CamposDoContrato & CamposPendentesDaApi;

export function paraTela(contrato: ContractSummary): ContratoDaTela {
  const extra = contrato as ContractSummary & Partial<CamposPendentesDaApi>;
  return {
    ...contrato,
    codigo: contrato.code || null,
    titulo: contrato.title,
    valor: contrato.value === null ? null : Number(contrato.value),
    proposta: extra.proposta ?? null,
    projeto: extra.projeto ?? null,
    enviadoEm: extra.enviadoEm ?? null,
    arquivo: extra.arquivo ?? null,
    etapas: extra.etapas ?? { enviado: null, cliente: null, plugga: null },
  };
}

const FUSO = "America/Manaus";
const formatoDeData = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: FUSO });
const formatoDeMoeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** `03/12/2026`; vazio ou inválido vira `null`. */
export function dataDoContrato(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : formatoDeData.format(data);
}

export const dataOuTraco = (valor: string | null | undefined): string => dataDoContrato(valor) ?? SEM_DADO;

/** `R$ 186.400,00`; sem valor, "—". */
export function valorEmReais(valor: number | null): string {
  return valor === null ? SEM_DADO : formatoDeMoeda.format(valor).replace(/\s/g, " ");
}

/** `R$ 4.800,00/ano`; pagamento único sai só com o valor. */
export function valorDoContrato(contrato: Pick<ContratoDaTela, "valor" | "valuePeriod">): string {
  const base = valorEmReais(contrato.valor);
  if (contrato.valor === null) return base;
  return contrato.valuePeriod === "anual" ? `${base}/ano` : contrato.valuePeriod === "mensal" ? `${base}/mês` : base;
}

/** Soma dos valores; `null` sem contratos ou quando algum não tem valor (soma parcial enganaria). */
export function somaDosContratos(contratos: readonly ContratoDaTela[]): number | null {
  if (contratos.length === 0 || contratos.some((contrato) => contrato.valor === null)) return null;
  return contratos.reduce((total, contrato) => total + (contrato.valor ?? 0), 0);
}

export const estaAssinado = (status: ContractStatus): boolean => ASSINADOS.includes(status);

/** "3 contratos · 2 vigentes · R$ 191.200,00" (o total só aparece quando todos os contratos têm valor). */
export function resumoDosContratos(contratos: readonly ContratoDaTela[]): string {
  const total = contratos.length;
  const vigentes = contratos.filter((contrato) => EM_VIGOR.includes(contrato.status)).length;
  return `${total} ${total === 1 ? "contrato" : "contratos"} · ${vigentes} ${vigentes === 1 ? "vigente" : "vigentes"} · ${valorEmReais(somaDosContratos(contratos))}`;
}

/** Última linha do card: "Assinado em …" nos contratos assinados, "Enviado em …" nos demais. */
export function linhaDeSituacao(contrato: ContratoDaTela): string {
  if (estaAssinado(contrato.status)) return `Assinado em ${dataOuTraco(contrato.signedAt)}`;
  return `Enviado em ${dataOuTraco(contrato.enviadoEm)}`;
}

export type EstadoDaEtapa = "feita" | "aguardando" | "pendente";
export type EtapaDaAssinatura = { id: "enviado" | "cliente" | "plugga"; rotulo: string; estado: EstadoDaEtapa; legenda: string };

/**
 * Etapas da assinatura (bloco "Assinatura Autentic"). O ESTADO sai da situação real do contrato
 * (assinado = as três feitas; aguardando = enviado feito, cliente aguardando, Plugga pendente);
 * a DATA de cada etapa só aparece quando a API a trouxer.
 */
export function etapasDaAssinatura(contrato: ContratoDaTela): { etapas: EtapaDaAssinatura[]; resumo: string } {
  const estados: [EstadoDaEtapa, EstadoDaEtapa, EstadoDaEtapa] = estaAssinado(contrato.status)
    ? ["feita", "feita", "feita"]
    : contrato.status === "aguardando_assinatura"
      ? ["feita", "aguardando", "pendente"]
      : ["pendente", "pendente", "pendente"];
  const datas = [contrato.etapas.enviado, contrato.etapas.cliente, contrato.etapas.plugga];
  const rotulos = ["Enviado", "Cliente assinou", "Plugga assinou"] as const;
  const ids = ["enviado", "cliente", "plugga"] as const;
  const etapas = estados.map((estado, indice) => ({
    id: ids[indice]!,
    rotulo: rotulos[indice]!,
    estado,
    legenda: estado === "feita" ? dataOuTraco(datas[indice]) : estado === "aguardando" ? "Aguardando" : "Pendente",
  }));
  const feitas = estados.filter((estado) => estado === "feita").length;
  const resumo = estaAssinado(contrato.status) ? `Concluída em ${dataOuTraco(contrato.signedAt)}` : `${feitas} de 3 etapas`;
  return { etapas, resumo };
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

/** A API só exclui rascunho: o que já foi enviado para assinatura fica. */
export function podeExcluirContrato(contrato: { status: ContractStatus }, pode: { excluir: boolean }): boolean {
  return pode.excluir && contrato.status === "rascunho";
}
