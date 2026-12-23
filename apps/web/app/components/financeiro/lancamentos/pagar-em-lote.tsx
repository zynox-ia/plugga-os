"use client";

import type { LancamentoResumo, ResultadoDoLote } from "@plugga/shared";
import { Check, CircleCheck, FileText, Paperclip, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { valorEmReais } from "../../../lib/compras";
import { tituloEApoio } from "../../../lib/lancamentos-tela";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { enviarAnexo } from "../anexos-do-lancamento";
import estilos from "./pagar-em-lote.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

const somarDias = (dia: string, n: number): string => {
  const x = new Date(`${dia}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const dataLegivel = (dia: string) => dia.split("-").reverse().join("/");
const DEZ_MB = 25 * 1024 * 1024;

/** O que impede a conta de entrar no lote: a API usa a forma e a conta corrente do próprio lançamento. */
export const faltaParaPagar = (l: Pick<LancamentoResumo, "forma" | "contaCorrente">): string | null =>
  !l.forma || !l.contaCorrente ? "Complete a forma e a conta do pagamento no lançamento." : null;

/**
 * Marcar como pagas em lote (Figma 02Q): o total, e o comprovante de cada conta (o que já está anexado ou o botão Anexar). O botão só vale com
 * o comprovante de todas, porque pagar uma despesa exige comprovante. Cada conta é paga com a forma e a conta corrente dela.
 */
export function PagarEmLote({ itens, dia, hoje, aoFechar, aoConcluir, aoAbrirLancamento }: {
  itens: readonly LancamentoResumo[];
  dia: "hoje" | "ontem";
  hoje: string;
  aoFechar: () => void;
  aoConcluir: (texto: string) => void;
  aoAbrirLancamento: (id: string) => void;
}) {
  const pagoEm = dia === "hoje" ? hoje : somarDias(hoje, -1);
  const [restantes, setRestantes] = useState<readonly LancamentoResumo[]>(itens);
  const [comprovantes, setComprovantes] = useState<Record<string, string>>(() => Object.fromEntries(itens.filter((l) => l.comprovante).map((l) => [l.id, l.comprovante!.nome])));
  const [enviando, setEnviando] = useState<string | null>(null);
  const [errosDaLinha, setErrosDaLinha] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const entradas = useRef(new Map<string, HTMLInputElement>());
  const total = restantes.reduce((s, l) => s + Math.round(Number(l.valor) * 100), 0) / 100;
  const semComprovante = restantes.filter((l) => !comprovantes[l.id]);
  const incompletas = restantes.filter((l) => faltaParaPagar(l));
  const pronto = restantes.length > 0 && semComprovante.length === 0 && incompletas.length === 0 && !enviando && !salvando;

  async function anexar(l: LancamentoResumo, arquivo: File | undefined) {
    if (!arquivo) return;
    if (!["application/pdf", "image/jpeg", "image/png"].includes(arquivo.type)) { setErrosDaLinha((e) => ({ ...e, [l.id]: "Envie PDF, JPG ou PNG." })); return; }
    if (arquivo.size > DEZ_MB) { setErrosDaLinha((e) => ({ ...e, [l.id]: "O arquivo passa de 25 MB." })); return; }
    setEnviando(l.id); setErrosDaLinha((e) => { const r = { ...e }; delete r[l.id]; return r; });
    const r = await enviarAnexo(l.id, "comprovante", arquivo, { paraBaixa: "pagamento" });
    setEnviando(null);
    if (!r.ok) { setErrosDaLinha((e) => ({ ...e, [l.id]: fraseDaRecusa(r.erro) })); return; }
    setComprovantes((c) => ({ ...c, [l.id]: r.dados.comprovanteAtual?.nome ?? arquivo.name }));
  }

  async function pagar(evento: FormEvent) {
    evento.preventDefault();
    if (!pronto) return;
    setSalvando(true); setFalha(null);
    const r = await enviar<ResultadoDoLote>("/api/financeiro/lancamentos/lote", "POST", { acao: "registrar_pagamento", ids: restantes.map((l) => l.id), pagoEm });
    setSalvando(false);
    if (!r.ok) { setFalha(fraseDaRecusa(r.erro)); return; }
    const falhas = r.dados.resultados.filter((x): x is Extract<typeof x, { ok: false }> => !x.ok);
    if (falhas.length === 0) { aoConcluir(`${r.dados.passaram} ${r.dados.passaram === 1 ? "conta marcada como paga" : "contas marcadas como pagas"}.`); return; }
    // As que passaram saem da lista; as que falharam ficam, cada uma com o motivo, para tentar de novo.
    const idsComFalha = new Set(falhas.map((x) => x.id));
    setRestantes((l) => l.filter((x) => idsComFalha.has(x.id)));
    setErrosDaLinha(Object.fromEntries(falhas.map((x) => [x.id, x.erro])));
    setFalha(`${r.dados.passaram} ${r.dados.passaram === 1 ? "conta foi paga" : "contas foram pagas"}; ${falhas.length} ${falhas.length === 1 ? "não foi" : "não foram"}. Veja o motivo em cada linha.`);
  }

  // Figma 02Q: no celular o título não leva a quantidade (ela está na faixa do total) e o botão diz "Confirmar".
  const [celular] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  const titulo = celular ? (restantes.length === 1 ? "Marcar como paga" : "Marcar como pagas")
    : restantes.length === 1 ? "Marcar 1 conta como paga" : `Marcar ${restantes.length} contas como pagas`;
  const acao = celular ? "Confirmar" : restantes.length === 1 ? "Marcar como paga" : "Marcar como pagas";
  return <ModalPadrao titulo={titulo} subtitulo={`Pago ${dia === "hoje" ? "hoje" : "ontem"}, ${dataLegivel(pagoEm)}`} icone={CircleCheck} larguraDoModal={608} aoFechar={aoFechar} onSubmit={pagar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar} disabled={salvando}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={!pronto}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{salvando ? "Marcando…" : acao}</button>
    </>}>
    <div className={estilos.faixa}><div><strong>Total</strong><small>{restantes.length} {restantes.length === 1 ? "conta" : "contas"}</small></div><b>{valorEmReais(String(total))}</b></div>
    <h3 className={estilos.subtitulo}>Comprovante de cada conta</h3>
    <ul className={estilos.lista}>
      {restantes.map((l) => {
        const nome = comprovantes[l.id];
        const falta = faltaParaPagar(l);
        const erro = errosDaLinha[l.id];
        return <li key={l.id} className={estilos.linha}>
          <span className={estilos.icone} aria-hidden="true">{nome ? <FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /> : <Paperclip size={16} strokeWidth={1.3} absoluteStrokeWidth />}</span>
          <span className={estilos.textos}>
            <strong title={tituloEApoio(l).titulo}>{tituloEApoio(l).titulo}</strong>
            <small>{valorEmReais(l.valor)}{nome ? ` · ${nome}` : <span className={estilos.semComprovante}> · sem comprovante</span>}</small>
            {falta ? <small className={estilos.erro} role="alert">{falta}</small> : null}
            {erro ? <small className={estilos.erro} role="alert">{erro}</small> : null}
          </span>
          {falta ? <button type="button" className={estilos.anexar} onClick={() => aoAbrirLancamento(l.id)}>Abrir</button>
            : nome ? <span className={estilos.ok} role="img" aria-label="Com comprovante"><CircleCheck size={18} strokeWidth={1.4} absoluteStrokeWidth /></span>
              : <>
                <input ref={(el) => { if (el) entradas.current.set(l.id, el); }} type="file" className={estilos.arquivo} accept="application/pdf,image/jpeg,image/png" tabIndex={-1} aria-label={`Comprovante de ${tituloEApoio(l).titulo}`}
                  onChange={(e) => { void anexar(l, e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className={estilos.anexar} disabled={enviando !== null || salvando} onClick={() => entradas.current.get(l.id)?.click()}>
                  <Upload size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{enviando === l.id ? "Enviando…" : "Anexar"}
                </button>
              </>}
        </li>;
      })}
    </ul>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </ModalPadrao>;
}
