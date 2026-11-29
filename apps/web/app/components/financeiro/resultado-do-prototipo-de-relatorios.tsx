"use client";

import { ArrowDownLeft, ArrowUpRight, ChevronRight, List, Scale } from "lucide-react";
import { useId, useState } from "react";

import { diaLegivel, quantosLancamentos, rotuloDoPeriodo } from "../../lib/relatorios-do-financeiro";
import {
  diaNaBase, gerarRelatorio, reais, rotulosDasSituacoes, situacaoDoLancamento,
  type Lancamento, type Linha, type RelatorioSalvo,
} from "../../lib/prototipo-relatorios";
import { Dialog } from "../ui";
import styles from "./prototipo-relatorios.module.css";

type Secao = ReturnType<typeof gerarRelatorio>["entradas"];
const percentual = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export function VazioDosRelatorios({ titulo, texto }: { titulo: string; texto: string }) {
  return <div className={styles.vazio}><span className={styles.icone}><List size={18} aria-hidden="true" /></span><h3>{titulo}</h3><p>{texto}</p></div>;
}

function SecaoDoResultado({ titulo, secao, aoDetalhar }: { titulo: string; secao: Secao; aoDetalhar: (linha: Linha) => void }) {
  const id = useId();
  return <section className={styles.painel} aria-labelledby={id}>
    <header className={styles.topoDoPainel}><h2 id={id}>{titulo}</h2><span className={styles.valor}>{reais(secao.total)}</span></header>
    {secao.grupos.length ? secao.grupos.map((grupo) => <details key={grupo.nome} className={styles.grupo}>
      <summary className={styles.resumoDoGrupo}>
        <ChevronRight size={16} className={styles.seta} aria-hidden="true" />
        <span>{grupo.nome}</span>
        <span className={styles.valor}>{reais(grupo.total)}</span>
      </summary>
      <ul className={styles.linhas}>
        {grupo.linhas.map((linha) => {
          const parte = grupo.total ? linha.total / grupo.total : 0;
          return <li key={linha.nome}><button type="button" className={styles.categoria} onClick={() => aoDetalhar(linha)}>
            <span className={styles.nomeDaCategoria}><span>{linha.nome}</span><small>{quantosLancamentos(linha.lancamentos.length)}</small></span>
            <span className={styles.parte}>
              <progress max={1} value={parte} aria-label="Proporção do grupo" /><small>{percentual.format(parte)}</small>
            </span>
            <span className={styles.valor}>{reais(linha.total)}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button></li>;
        })}
      </ul>
    </details>) : <VazioDosRelatorios titulo={`Sem ${titulo.toLowerCase()} no período`} texto="Você pode ampliar o período ou revisar os filtros." />}
  </section>;
}

export function ResultadoDoPrototipoDeRelatorios({ relatorio, lancamentos, hoje }: {
  relatorio: RelatorioSalvo; lancamentos: readonly Lancamento[]; hoje: string;
}) {
  const [linha, setLinha] = useState<Linha | null>(null);
  const { modelo, filtros } = relatorio;
  const { entradas, saidas, saldo } = gerarRelatorio(modelo, filtros, lancamentos, hoje);
  const metricas = [
    { nome: "Entradas", valor: entradas.total, icone: ArrowDownLeft },
    { nome: "Saídas", valor: saidas.total, icone: ArrowUpRight },
    { nome: "Resultado do período", valor: saldo, icone: Scale },
  ];
  const apenasSaidas = modelo === "impostos" || modelo === "fornecedor";
  const apenasEntradas = modelo === "cliente";
  const mensal = modelo === "comparativo";
  const meses = mensal ? [...new Set([...entradas.grupos, ...saidas.grupos]
    .sort((a, b) => a.primeiroDia.localeCompare(b.primeiroDia)).map(({ nome }) => nome))] : [];

  return <>
    <dl className={styles.metricas}>
      {metricas.map(({ nome, valor, icone: Icone }) => <div key={nome} className={styles.metrica}>
        <span className={styles.icone}><Icone size={17} aria-hidden="true" /></span>
        <div><dt>{nome}</dt><dd className={styles.valor}>{reais(valor)}</dd></div>
      </div>)}
    </dl>
    {meses.length > 0 && <section className={styles.painel} aria-label="Resultado por mês">
      <header className={styles.topoDoPainel}><h2>Resultado por mês</h2></header>
      <dl className={styles.meses}>{meses.map((mes) => {
        const entrou = entradas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
        const saiu = saidas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
        return <div className={styles.registro} key={mes}><dt>{mes}</dt><dd className={styles.valor}>{reais(entrou - saiu)}</dd></div>;
      })}</dl>
    </section>}
    <div className={apenasEntradas || apenasSaidas ? styles.secoesSimples : styles.secoes}>
      {!apenasSaidas && <SecaoDoResultado titulo="Entradas" secao={entradas} aoDetalhar={setLinha} />}
      {!apenasEntradas && <SecaoDoResultado titulo="Saídas" secao={saidas} aoDetalhar={setLinha} />}
    </div>
    {linha && <Dialog title={linha.nome} icon={<List />} description={rotuloDoPeriodo(filtros.de, filtros.ate)}
      size="larga" onClose={() => setLinha(null)} cancelText="Fechar" className={styles.dialogo}>
      <div className={styles.totalDoDetalhe}><span>{quantosLancamentos(linha.lancamentos.length)}</span><strong className={styles.valor}>{reais(linha.total)}</strong></div>
      <ul className={styles.registros}>
        {linha.lancamentos.map((item) => <li key={item.id} className={styles.registro}>
          <div><h3>{item.descricao}</h3><small>{[item.fornecedor ?? item.cliente, item.empresa, item.id].filter(Boolean).join(" · ")}</small></div>
          <div className={styles.dadosDoRegistro}><span className={styles.valor}>{reais(item.valor)}</span><small>{diaLegivel(diaNaBase(item, modelo, filtros)!)} · {rotulosDasSituacoes[situacaoDoLancamento(item, hoje)]}</small></div>
        </li>)}
      </ul>
    </Dialog>}
  </>;
}
