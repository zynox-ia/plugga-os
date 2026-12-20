import { SOLAR_STAGE_ROLE_LABELS, type CompanyKey, type SolarStageRole } from "@plugga/shared";

import type { ContaDeEnergia, TipoDeInstalacao } from "./propostas-contas.ts";
import { calcularProposta, formatarDecimal, somarDias, type CondicaoDePagamento, type EntradasDaProposta, type PlanoDePagamento } from "./propostas-solar.ts";

/**
 * A proposta de energia solar (protótipo da tela de Propostas, PLU-315): o estado
 * comercial, as versões (uma vigente, as anteriores ficam), o histórico de estado
 * e a próxima ação. Gerar o PDF não é enviar: o estado só passa a "enviada" quando
 * alguém marca. Tudo puro e em memória; as contas vivem em propostas-solar.ts.
 */
export type EstadoDaProposta = "rascunho" | "enviada" | "negociacao" | "aceita" | "recusada";
export const estadosDaProposta: readonly EstadoDaProposta[] = ["rascunho", "enviada", "negociacao", "aceita", "recusada"];
export const ROTULO_DO_ESTADO: Record<EstadoDaProposta, string> = { rascunho: "Rascunho", enviada: "Enviada", negociacao: "Em negociação", aceita: "Aceita", recusada: "Recusada" };

/** Cada versão tem a própria validade (dias a partir da data dela): a nova versão pode dar outro prazo. */
/**
 * A proposta pertence a um lead (ou cliente), o mesmo item dos Pipelines do CRM; a etapa é a do lead no pipeline
 * do processo Solar (os nomes são os do CRM: Qualificação, Cotações/Proposta, O.S de Visita Técnica...).
 */
export type EtapaDoLead = SolarStageRole | "perdido";
export const ROTULO_DA_ETAPA_DO_LEAD: Record<EtapaDoLead, string> = { ...SOLAR_STAGE_ROLE_LABELS, perdido: "Perdido" };
export type LeadDaProposta = { id: string; nome: string; etapa: EtapaDoLead };

/** Onde o lead fica no pipeline conforme a proposta: em cotações até ser aceita; aceita, segue para a visita técnica; recusada, perdido. */
export const etapaPorEstado = (estado: EstadoDaProposta): EtapaDoLead => (estado === "aceita" ? "visita" : estado === "recusada" ? "perdido" : "proposta");

/** O lead (ou cliente) que se escolhe ao criar a proposta, com o que o CRM já sabe dele. */
export type LeadParaProposta = {
  id: string;
  nome: string;
  etapa: EtapaDoLead;
  empresa: CompanyKey;
  projeto: string;
  cidadeId: string;
  tipoDeInstalacao: TipoDeInstalacao;
  tipoDeTelhado: string;
  contas: readonly ContaDeEnergia[];
};

export type VersaoDaProposta = { numero: number; criadaEm: string; por: string; nota: string; validadeDias: number; entradas: EntradasDaProposta };
export type EventoDeEstado = { em: string; estado: EstadoDaProposta; por: string; nota?: string };
export type ProximaAcao = { descricao: string; em: string };

export type Proposta = {
  id: string;
  codigo: string;
  empresa: CompanyKey;
  lead: LeadDaProposta;
  projeto: string;
  tipoDeInstalacao: TipoDeInstalacao;
  /** A cidade do projeto (nome e UF para mostrar; o id liga ao catálogo com a irradiação). */
  cidade: string;
  cidadeId: string;
  distribuidora: string;
  tipoDeTelhado: string;
  responsavel: string;
  estado: EstadoDaProposta;
  proximaAcao: ProximaAcao | null;
  versoes: VersaoDaProposta[];
  /** O número da versão vigente. */
  vigente: number;
  historico: EventoDeEstado[];
};

export function versaoVigente(p: Proposta): VersaoDaProposta {
  return p.versoes.find((v) => v.numero === p.vigente) ?? p.versoes[p.versoes.length - 1]!;
}

export function resumoDaProposta(p: Proposta): { potenciaKwp: number; valor: number } {
  const r = calcularProposta(versaoVigente(p).entradas);
  return { potenciaKwp: r.potenciaKwp, valor: r.preco.valor };
}

/** Só o rascunho vira enviada; nos outros estados devolve a mesma proposta. */
export function marcarComoEnviada(p: Proposta, { em, por }: { em: string; por: string }): Proposta {
  if (p.estado !== "rascunho") return p;
  return { ...mudarEstado(p, "enviada", { em, por }), proximaAcao: { descricao: "Acompanhar a resposta do cliente", em: somarDias(em, 3) } };
}

/** Muda o estado, registra no histórico e leva o lead à etapa que o estado pede. */
export function mudarEstado(p: Proposta, estado: EstadoDaProposta, { em, por, nota }: { em: string; por: string; nota?: string }): Proposta {
  if (p.estado === estado) return p;
  return { ...p, estado, lead: { ...p.lead, etapa: etapaPorEstado(estado) }, historico: [...p.historico, { em, estado, por, ...(nota ? { nota } : {}) }] };
}

/** A nova versão vira a vigente; a proposta já enviada volta para negociação. */
export function novaVersao(p: Proposta, { entradas, validadeDias, em, por, nota }: { entradas: EntradasDaProposta; validadeDias: number; em: string; por: string; nota: string }): Proposta {
  const numero = Math.max(...p.versoes.map((v) => v.numero)) + 1;
  const renegocia = p.estado === "enviada";
  return {
    ...p,
    versoes: [...p.versoes, { numero, criadaEm: em, por, nota, validadeDias, entradas }],
    vigente: numero,
    ...(renegocia ? { estado: "negociacao" as const, lead: { ...p.lead, etapa: etapaPorEstado("negociacao") }, historico: [...p.historico, { em, estado: "negociacao" as const, por, nota: `Nova versão (v${numero})` }] } : {}),
  };
}

export function proximoCodigo(propostas: readonly Pick<Proposta, "codigo">[]): string {
  const maior = Math.max(0, ...propostas.map((p) => Number(/(\d+)$/.exec(p.codigo)?.[1] ?? 0)));
  return `PR-${String(maior + 1).padStart(3, "0")}`;
}

export function criarProposta({ entradas, validadeDias, em, por, responsavel, ...dados }: Pick<Proposta, "id" | "codigo" | "empresa" | "lead" | "projeto" | "tipoDeInstalacao" | "cidade" | "cidadeId" | "distribuidora" | "tipoDeTelhado"> & { validadeDias: number; entradas: EntradasDaProposta; em: string; por: string; /** Quem cuida da proposta; sem ele, quem a criou. */ responsavel?: string }): Proposta {
  return {
    ...dados, responsavel: responsavel ?? por, estado: "rascunho",
    proximaAcao: { descricao: "Revisar a proposta e enviar ao cliente", em: somarDias(em, 1) },
    versoes: [{ numero: 1, criadaEm: em, por, nota: "Primeira versão", validadeDias, entradas }],
    vigente: 1,
    historico: [{ em, estado: "rascunho", por }],
  };
}

/** O período do filtro: as propostas atualizadas nos últimos N dias (a atualização é a data da última versão ou do último evento de estado). */
export type PeriodoDasPropostas = "7" | "30" | "90";
export const ROTULO_DO_PERIODO: Record<PeriodoDasPropostas, string> = { "7": "Últimos 7 dias", "30": "Últimos 30 dias", "90": "Últimos 90 dias" };
export type FiltrosDasPropostas = { empresa?: CompanyKey; estado?: EstadoDaProposta; busca?: string; responsavel?: string; periodo?: PeriodoDasPropostas };

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** O dia (AAAA-MM-DD) da última mudança da proposta: a versão mais recente ou o último evento de estado. */
export function atualizadaEm(p: Proposta): string {
  return [...p.versoes.map((v) => v.criadaEm), ...p.historico.map((h) => h.em)].reduce((a, b) => (b > a ? b : a));
}

/** "16 dez 2026", como no card. */
export function diaCurto(dia: string): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${d} ${meses[(mes ?? 1) - 1]} ${ano}`;
}

/** O primeiro nome, para o rodapé do card. */
export const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? nome;

export function filtrarPropostas(propostas: readonly Proposta[], { empresa, estado, busca, responsavel, periodo }: FiltrosDasPropostas, hoje?: string): Proposta[] {
  const termo = busca ? semAcento(busca.trim()) : "";
  const desde = periodo && hoje ? somarDias(hoje, -Number(periodo)) : null;
  return propostas.filter((p) => (!empresa || p.empresa === empresa) && (!estado || p.estado === estado) && (!responsavel || p.responsavel === responsavel)
    && (!desde || atualizadaEm(p) >= desde)
    && (!termo || semAcento(`${p.codigo} ${p.lead.nome} ${p.projeto}`).includes(termo)));
}

export const temFiltroNasPropostas = (f: FiltrosDasPropostas) => Boolean(f.empresa || f.estado || f.busca || f.responsavel || f.periodo);
export const quantasPropostas = (n: number) => (n === 0 ? "Nenhuma proposta" : n === 1 ? "1 proposta" : `${n} propostas`);

/** Centavos em reais ("R$ 1.234,56"); `inteiro` tira os centavos. */
export function formatarReais(centavos: number, inteiro = false): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: inteiro ? 0 : 2, maximumFractionDigits: inteiro ? 0 : 2 }).format(centavos / 100);
}

export const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

// ---------------------------------------------------------------- catálogos que a tela de Nova proposta usa

/** Cidade com a irradiação mensal no plano dos módulos (kWh/m²/dia), a distribuidora e a tarifa de referência (R$/kWh). */
export type CidadeDaProposta = { id: string; nome: string; uf: string; distribuidora: string; tarifa: number; /** Fio B em R$/kWh. */ fioB: number; irradiacaoMensal: readonly number[] };
export const TIPOS_DE_TELHADO = ["Telha cerâmica", "Telha metálica", "Fibrocimento", "Laje", "Solo"] as const;

/** A condição de pagamento em uma frase, para a ficha e a folha da proposta. */
export function descricaoDaCondicao(condicao: CondicaoDePagamento, plano: PlanoDePagamento): string {
  if (condicao.tipo === "avista") {
    return condicao.descontoBp > 0 ? `À vista, com ${formatarDecimal(condicao.descontoBp / 100, 1)}% de desconto: ${formatarReais(plano.totalAPagar)}` : `À vista: ${formatarReais(plano.totalAPagar)}`;
  }
  if (plano.parcelas === 0) return `À vista: ${formatarReais(plano.totalAPagar)}`;
  const base = `Entrada de ${formatarReais(plano.entrada)} e ${plano.parcelas} parcelas de ${formatarReais(plano.valorDaParcela)}`;
  return condicao.tipo === "financiamento" ? `${base}, financiadas a ${formatarDecimal(condicao.taxaMensalBp / 100, 2)}% ao mês` : `${base}, sem juros`;
}
