"use client";

import { useState } from "react";

import { formatarReais } from "../../../lib/propostas";
import { consumoDaConta, distribuirCreditos, ROTULO_DAS_FASES, tarifaMediaDasContas, type ContaDeEnergia } from "../../../lib/propostas-contas";
import { contaDaCidade } from "../../../lib/propostas-rascunho";
import { consumoDosMeses, formatarDecimal } from "../../../lib/propostas-solar";
import { CartoesDeNumeros } from "./cartoes-de-numeros";
import { ModalConta } from "./modal-conta";
import styles from "./passo-contas.module.css";
import type { PropsDoPasso } from "./tipos-do-assistente";

const kwhPorMes = (c: ContaDeEnergia) => Math.round(consumoDosMeses(consumoDaConta(c)).media);

/** O rótulo da conta na lista: "UC 9999415 · Principal" (o nome só com números vira "UC 9999415"). */
function rotuloDaConta(c: ContaDeEnergia, indice: number) {
  const nome = /^\d+$/.test(c.nome) ? `UC ${c.nome}` : c.nome || `Conta ${indice + 1}`;
  return `${nome} · ${(c.vinculo ?? (indice === 0 ? "principal" : "beneficiaria")) === "principal" ? "Principal" : "Beneficiária"}`;
}

/** 2. Contas de energia (Figma 07B): os três números, a lista das unidades consumidoras e "Adicionar conta de energia" (07C). */
export function PassoContas({ r, mudar, leads, cidades, entradas, resultado, tentou }: PropsDoPasso) {
  const [editando, setEditando] = useState<{ conta: ContaDeEnergia; existente: boolean } | null>(null);
  const cidade = cidades.find((c) => c.id === r.cidadeId);
  const comCredito = (contas: ContaDeEnergia[]) => { const partes = distribuirCreditos(contas.length); return contas.map((c, i) => ({ ...c, creditoPct: partes[i] ?? 0 })); };
  const consumoTotal = Math.round(resultado.consumoMedioKwh);
  const tarifa = tarifaMediaDasContas(entradas.contas);
  const projeto = leads.find((l) => l.id === r.leadId)?.projeto ?? "";

  function abrirNova() {
    const numero = r.contas.length + 1;
    setEditando({ conta: { ...contaDaCidade(`conta-${numero}-${Date.now().toString(36)}`, "", cidade), vinculo: r.contas.length === 0 ? "principal" : "beneficiaria" }, existente: false });
  }
  function salvar(conta: ContaDeEnergia) {
    if (!editando) return;
    mudar({ contas: editando.existente ? r.contas.map((c) => (c.id === conta.id ? conta : c)) : comCredito([...r.contas, conta]) });
    setEditando(null);
  }

  return <div className={styles.passo}>
    <CartoesDeNumeros rotulo="Resumo das contas" itens={[{ rotulo: "Unidades", valor: String(r.contas.length).padStart(2, "0") }, { rotulo: "Consumo total", valor: `${formatarDecimal(consumoTotal, 0)} kWh` }, { rotulo: "Tarifa", valor: formatarReais(Math.round(tarifa * 100)) }]} />
    <h4 className={styles.titulo}>Unidades consumidoras</h4>
    {r.contas.length ? <ul className={styles.lista} data-campo="contas">
      {r.contas.map((c, i) => <li key={c.id}>
        <button type="button" className={styles.linha} aria-label={`Editar a conta ${rotuloDaConta(c, i)}`} onClick={() => setEditando({ conta: c, existente: true })}>
          <span className={styles.linhaTexto}>
            <strong>{rotuloDaConta(c, i)}</strong>
            <small>{c.distribuidora || "Sem distribuidora"} · {ROTULO_DAS_FASES[c.fases]}</small>
          </span>
          <span className={styles.consumo}>{formatarDecimal(kwhPorMes(c), 0)} kWh</span>
        </button>
      </li>)}
    </ul> : null}
    <button type="button" className={styles.adicionar} data-campo="creditos" onClick={abrirNova}>
      <strong>+ Adicionar conta de energia</strong>
      <span>Informe o consumo ou anexe uma fatura em PDF.</span>
    </button>
    {tentou && !r.contas.length ? <p className={styles.erro} role="alert">Adicione ao menos uma conta de energia.</p> : null}
    {editando ? <ModalConta conta={editando.conta} projeto={projeto} aoSalvar={salvar} aoFechar={() => setEditando(null)}
      aoRemover={editando.existente && r.contas.length > 1 ? () => { mudar({ contas: comCredito(r.contas.filter((c) => c.id !== editando.conta.id)) }); setEditando(null); } : undefined} /> : null}
  </div>;
}
