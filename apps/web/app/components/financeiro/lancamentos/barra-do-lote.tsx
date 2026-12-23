"use client";

import type { LancamentoResumo } from "@plugga/shared";
import { Trigger as TriggerDoSelect } from "@radix-ui/react-select";
import { Check, ChevronDown, CircleCheck, Download, ShieldCheck, SquareCheckBig, User, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { acoesDoLote, somaDaSelecao, textoDaSelecao, type AcaoDoLote } from "../../../lib/lancamentos-tela";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem, SelectValue } from "../../ui/shadcn/select";
import estilos from "./barra-do-lote.module.css";

const ICONE_DA_ACAO: Record<AcaoDoLote, LucideIcon> = { pagar: CircleCheck, responsavel: User, comprovantes: Download, aprovar: ShieldCheck };
export const DESTINOS_DO_PAGAMENTO = [{ valor: "hoje", rotulo: "Pago hoje" }, { valor: "ontem", rotulo: "Pago ontem" }] as const;
export type DestinoDoPagamento = (typeof DESTINOS_DO_PAGAMENTO)[number]["valor"];

function Gatilho({ rotulo, icone, children, ponto = false }: { rotulo: string; icone?: ReactNode; children: ReactNode; ponto?: boolean }) {
  return <TriggerDoSelect aria-label={rotulo} className={estilos.gatilho}>
    {ponto ? <i className={estilos.ponto} aria-hidden="true" /> : icone}{children}<ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
  </TriggerDoSelect>;
}

/**
 * A barra das ações em lote (Figma 02B e 02P): quantos itens e quanto somam, a ação (com as que não valem para esta seleção em cinza e o motivo),
 * o destino da ação (quando o dia do pagamento, quem passa a responder) e Aplicar. Quem aplica é a tela: pagar abre o "Pagar em lote".
 */
export function BarraDoLote({ selecionadas, gerente, pessoas, aplicando, aoLimpar, aoAplicar }: {
  selecionadas: readonly LancamentoResumo[];
  gerente: boolean;
  pessoas: readonly { id: string; nome: string }[];
  aplicando: boolean;
  aoLimpar: () => void;
  aoAplicar: (acao: AcaoDoLote, destino: string) => void;
}) {
  const acoes = acoesDoLote(selecionadas, gerente);
  const primeiraQueVale = acoes.find((a) => a.habilitada)?.acao ?? "";
  const [acao, setAcao] = useState<AcaoDoLote | "">(primeiraQueVale);
  const [destino, setDestino] = useState<string>("hoje");
  // Mudou a seleção e a ação escolhida deixou de valer: volta para a primeira que vale.
  useEffect(() => { if (acao && !acoes.find((a) => a.acao === acao)?.habilitada) setAcao(primeiraQueVale); }, [acao, acoes, primeiraQueVale]);
  useEffect(() => { setDestino(acao === "responsavel" ? "" : "hoje"); }, [acao]);
  const precisaDeDestino = acao === "pagar" || acao === "responsavel";
  const pode = Boolean(acao) && selecionadas.length > 0 && !aplicando && (acao !== "responsavel" || destino !== "");
  return <div className={estilos.barra} role="region" aria-label="Ações em lote">
    <span className={estilos.conta}><SquareCheckBig size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{textoDaSelecao(selecionadas.length, somaDaSelecao(selecionadas))}</span>
    <div className={estilos.escolhas}>
      <Select value={acao} onValueChange={(v) => setAcao(v as AcaoDoLote)}>
        <Gatilho rotulo="Ação em lote"><SelectValue placeholder="Escolher ação" /></Gatilho>
        <SelectContent align="start" side="top" className={`${m.menu} ${estilos.menu}`}>
          {acoes.map((a) => { const Icone = ICONE_DA_ACAO[a.acao]; return <SelectItem key={a.acao} value={a.acao} disabled={!a.habilitada} title={a.motivo} className={m.opcao}
            icone={<span className={m.opcaoIcone}><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></span>}>{a.rotulo}</SelectItem>; })}
        </SelectContent>
      </Select>
      {acao === "pagar" ? <Select value={destino} onValueChange={setDestino}>
        <Gatilho rotulo="Dia do pagamento" ponto><SelectValue /></Gatilho>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>{DESTINOS_DO_PAGAMENTO.map((d) => <SelectItem key={d.valor} value={d.valor} className={m.opcao}>{d.rotulo}</SelectItem>)}</SelectContent>
      </Select> : null}
      {acao === "responsavel" ? <Select value={destino} onValueChange={setDestino}>
        <Gatilho rotulo="Novo responsável" icone={<User size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}><SelectValue placeholder="Escolher pessoa" /></Gatilho>
        <SelectContent align="start" className={`${m.menu} ${estilos.menu}`}>{pessoas.map((p) => <SelectItem key={p.id} value={p.id} className={m.opcao}>{p.nome}</SelectItem>)}</SelectContent>
      </Select> : null}
      <button type="button" className={estilos.aplicar} disabled={!pode} onClick={() => acao && aoAplicar(acao, precisaDeDestino ? destino : "")}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{aplicando ? "Aplicando…" : "Aplicar"}
      </button>
    </div>
    <button type="button" className={estilos.limpar} onClick={aoLimpar}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>Limpar<span className={estilos.resto}> seleção</span></span></button>
  </div>;
}
