"use client";

import type { NaturezaDeCategoria } from "@plugga/shared";
import {
  ArrowDownToLine, Building2, CalendarRange, CircleAlert, CircleCheck, Clock, CreditCard, FileText, FolderKanban, Landmark, Package, Tag, Truck, UserRound, Users, Wifi, type LucideIcon,
} from "lucide-react";

import { naturezaOuOutros, type Grupo, type LancamentoDaLinhaNaTela, type Resultado } from "../../../../lib/relatorios";
import { diaEMesCurto, reaisInteiros, reaisComCentavos } from "./dados-do-relatorio";
import estilos from "./pecas-dos-detalhes.module.css";

/** O nome curto da empresa, como o Figma mostra nas linhas. */
export const EMPRESA_CURTA = { plugga: "Plugga", waze: "Waze" } as const;

/** Ícones de 1,3 px de traço, como no resto do Financeiro. */
export const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const ICONE_DA_NATUREZA: Record<NaturezaDeCategoria, LucideIcon> = {
  receita: ArrowDownToLine, material: Package, servico: FileText, telecom: Wifi, aluguel: Building2,
  locacao: Truck, imposto: Landmark, pessoal: Users, tarifa: CreditCard, outros: Tag,
};

const ICONE_DO_AGRUPAMENTO: Partial<Record<Resultado["agrupamento"], LucideIcon>> = {
  fornecedor: Truck, cliente: UserRound, projeto: FolderKanban, periodo: CalendarRange, atraso: Clock,
};

/** O ícone da linha do grupo: pela natureza da maior categoria dele, ou pelo tipo do agrupamento (cliente, fornecedor…). */
export function iconeDoGrupo(grupo: Pick<Grupo, "linhas">, agrupamento: Resultado["agrupamento"]): LucideIcon {
  const doAgrupamento = ICONE_DO_AGRUPAMENTO[agrupamento];
  if (doAgrupamento) return doAgrupamento;
  const maior = [...grupo.linhas].sort((a, b) => b.total - a.total)[0];
  return ICONE_DA_NATUREZA[naturezaOuOutros(maior?.natureza ?? null)];
}

const SITUACAO: Record<LancamentoDaLinhaNaTela["tipo"], Record<LancamentoDaLinhaNaTela["situacao"], string>> = {
  entrada: { realizada: "Recebido", aberta: "A receber", vencida: "Vencida" },
  saida: { realizada: "Pago", aberta: "A pagar", vencida: "Vencida" },
};
export const textoDaSituacao = (tipo: LancamentoDaLinhaNaTela["tipo"], situacao: LancamentoDaLinhaNaTela["situacao"]) => SITUACAO[tipo][situacao];

/** A situação do lançamento: ícone e texto (Recebido/Pago em check, aberta em relógio, vencida em vermelho). */
export function SituacaoDoLancamento({ tipo, situacao }: Pick<LancamentoDaLinhaNaTela, "tipo" | "situacao">) {
  const Icone = situacao === "realizada" ? CircleCheck : situacao === "vencida" ? CircleAlert : Clock;
  return <span className={estilos.situacao} data-situacao={situacao}><Icone size={14} {...ICONE} />{textoDaSituacao(tipo, situacao)}</span>;
}

/** "CR-0015 · Waze": o código e o favorecido (ou a empresa, sem favorecido). */
export const apoioDoLancamento = (item: LancamentoDaLinhaNaTela): string => `${item.codigo} · ${item.favorecido ?? EMPRESA_CURTA[item.empresa]}`;

/** A linha de um lançamento dentro de um grupo expandido (Figma 07E): dia, descrição, código, situação e valor. */
export function LinhaDeLancamento({ item }: { item: LancamentoDaLinhaNaTela }) {
  return <li className={estilos.lancamento}>
    <span className={estilos.dia}>{diaEMesCurto(item.dia)}</span>
    <span className={estilos.textoDoLancamento}><strong title={item.descricao}>{item.descricao}</strong><small><span className={estilos.diaNoCelular}>{diaEMesCurto(item.dia)} · </span>{apoioDoLancamento(item)}</small></span>
    <SituacaoDoLancamento tipo={item.tipo} situacao={item.situacao} />
    <b title={reaisComCentavos(item.valor)}>{reaisInteiros(item.valor)}</b>
  </li>;
}
