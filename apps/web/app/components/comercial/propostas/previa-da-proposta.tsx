"use client";

import { forwardRef } from "react";

import { COR_DA_EMPRESA, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { descricaoDaCondicao, diaLegivel, formatarReais, versaoVigente, type Proposta } from "../../../lib/propostas";
import { consumoDasContas, tarifaMediaDasContas } from "../../../lib/propostas-contas";
import { formatarDecimal, ROTULO_DO_MES, somarDias, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import styles from "./previa.module.css";
import { tempoDeRetorno } from "./resultado-para-o-cliente";

const kwh = (n: number) => `${formatarDecimal(Math.round(n), 0)} kWh`;

/**
 * A folha A4 da proposta no padrão Waze Energia, em HTML (protótipo): capa com o cliente e o
 * projeto, o sistema proposto, a geração mês a mês, a economia, o investimento, as condições e a
 * validade. Os tamanhos vão em `cqw` (largura da folha), então ela encolhe inteira no celular.
 * Mostrar a folha ou imprimi-la não envia nada ao cliente: o estado só muda em "Marcar como enviada".
 */
export const PreviaDaProposta = forwardRef<HTMLDivElement, { proposta: Proposta; resultado: ResultadoDaProposta }>(function PreviaDaProposta({ proposta: p, resultado: r }, ref) {
  const versao = versaoVigente(p);
  const e = versao.entradas;
  const validade = diaLegivel(somarDias(versao.criadaEm, versao.validadeDias));
  const consumoMensal = consumoDasContas(e.contas);
  const maximo = Math.max(1, ...r.geracaoMensalKwh, ...consumoMensal);
  const marca = COR_DA_EMPRESA[p.empresa];
  return <div className={styles.moldura} ref={ref}>
    <article className={styles.folha} aria-label={`Prévia da proposta ${p.codigo}, versão ${versao.numero}`}>
      <header className={styles.capa}>
        <div className={styles.marca}><span className={styles.ponto} style={{ background: marca }} aria-hidden="true" />{ROTULO_DA_EMPRESA[p.empresa]}</div>
        <div className={styles.numero}><span>Proposta comercial</span><strong>{p.codigo} · v{versao.numero}</strong><span>{diaLegivel(versao.criadaEm)}</span></div>
        <h2>Energia solar para {p.projeto}</h2>
        <p>{p.lead.nome} · {p.cidade}</p>
      </header>

      <section className={styles.bloco}>
        <h3>Sistema proposto</h3>
        <dl className={styles.numeros}>
          <div><dt>Potência</dt><dd>{formatarDecimal(r.potenciaKwp, 2)} kWp</dd></div>
          <div><dt>Módulos</dt><dd>{e.kit.modulos} × {e.premissas.potenciaDoModuloWp} Wp</dd></div>
          <div><dt>Inversor</dt><dd>{e.kit.inversores > 1 ? `${e.kit.inversores} × ` : ""}{e.kit.inversorKw} kW</dd></div>
          <div><dt>Instalação</dt><dd>{p.tipoDeTelhado || "—"}</dd></div>
        </dl>
      </section>

      <section className={styles.bloco}>
        <h3>Geração estimada</h3>
        <svg className={styles.grafico} viewBox="0 0 240 70" role="img" aria-label={`Geração e consumo por mês. Geração anual de ${kwh(r.geracaoAnualKwh)}, ${Math.round(r.cobertura * 100)}% do consumo.`}>
          {ROTULO_DO_MES.map((mes, i) => {
            const g = ((r.geracaoMensalKwh[i] ?? 0) / maximo) * 50, c = ((consumoMensal[i] ?? 0) / maximo) * 50, x = 4 + i * 19.5;
            return <g key={mes}>
              <rect x={x} y={58 - g} width="7" height={g} rx="1" className={styles.barraGeracao} />
              <rect x={x + 8} y={58 - c} width="7" height={c} rx="1" className={styles.barraConsumo} />
              <text x={x + 7.5} y="67" textAnchor="middle">{mes}</text>
            </g>;
          })}
        </svg>
        <p className={styles.legenda}><span className={styles.chaveGeracao} />Geração {kwh(r.geracaoAnualKwh)} por ano <span className={styles.chaveConsumo} />Consumo {kwh(r.consumoAnualKwh)} por ano</p>
      </section>

      <section className={styles.bloco}>
        <h3>Kit incluído</h3>
        <ul className={styles.kit}>
          {r.linhasDoKit.filter((l) => l.categoria !== "frete").map((l) => <li key={l.categoria}>{l.categoria === "modulos" ? `${l.quantidade} módulos fotovoltaicos de ${e.premissas.potenciaDoModuloWp} Wp` : l.categoria === "inversor" ? `${l.quantidade} ${l.quantidade === 1 ? "inversor" : "inversores"} de ${e.kit.inversorKw} kW` : l.categoria === "estrutura" ? `Estrutura de fixação para ${l.quantidade} módulos` : "Cabos, conectores e proteção (string box, DPS e disjuntores)"}</li>)}
        </ul>
      </section>

      <section className={styles.bloco}>
        <h3>Economia</h3>
        <dl className={styles.numeros}>
          <div><dt>Por mês</dt><dd>{formatarReais(r.economiaMensal, true)}</dd></div>
          <div><dt>Por ano</dt><dd>{formatarReais(r.economiaAnual, true)}</dd></div>
          <div><dt>Retorno</dt><dd>{tempoDeRetorno(r.paybackMeses)}</dd></div>
          <div><dt>Em 25 anos</dt><dd>{formatarReais(r.economia25Anos, true)}</dd></div>
        </dl>
      </section>

      <section className={`${styles.bloco} ${styles.investimento}`}>
        <div><h3>Investimento</h3><strong>{formatarReais(r.preco.valor)}</strong></div>
        <p>{descricaoDaCondicao(e.condicao, r.plano)}</p>
      </section>

      <footer className={styles.rodape}>
        <span>Proposta válida até {validade}.</span>
        <span>Valores e economia estimados com tarifa média de {formatarReais(Math.round(tarifaMediaDasContas(e.contas) * 100))} por kWh e inflação da energia de {formatarDecimal(e.premissas.inflacaoDaEnergia * 100, 1)}% ao ano.</span>
      </footer>
    </article>
  </div>;
});
