import { formatarReais, descricaoDaCondicao, diaLegivel } from "../../../lib/propostas";
import { consumoDaConta, consumoDasContas, ROTULO_DAS_FASES, ROTULO_DA_INSTALACAO, type ContaDeEnergia } from "../../../lib/propostas-contas";
import type { LinhaDoAno } from "../../../lib/propostas-retorno";
import { avisoDoFioB } from "../../../lib/propostas-premissas";
import { areaDoSistemaM2, formatarDecimal, ROTULO_DO_MES, somarDias, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { tempoDeRetorno } from "./resultado-para-o-cliente";
import styles from "./previa.module.css";

const kwh = (n: number) => `${formatarDecimal(Math.round(n), 0)} kWh`;

export type DadosDaPrevia = { entradas: EntradasDaProposta; resultado: ResultadoDaProposta; cidade: string; tipoDeTelhado: string; validade: string; criadaEm: string };

/** Quantas linhas de contas cabem na primeira folha (com a capa e o "quem somos") e nas folhas de continuação. */
export const CONTAS_NA_PRIMEIRA = 6;
export const CONTAS_POR_FOLHA = 18;
/** Quantos anos cabem por folha na tabela anual. */
export const ANOS_POR_FOLHA = 28;

/** As contas de energia consideradas na proposta; as que não cabem seguem na folha de continuação. */
export function SecaoDasContas({ contas, continuacao = false }: { contas: readonly ContaDeEnergia[]; continuacao?: boolean }) {
  return <>
    <section className={styles.bloco}>
      <h3>Contas consideradas{continuacao ? " (continuação)" : ""}</h3>
      <table className={styles.tabela}>
        <thead><tr><th scope="col">Conta</th><th scope="col">Fases</th><th scope="col">Consumo médio</th><th scope="col">Mínimo</th><th scope="col">Tarifa</th><th scope="col">Crédito</th></tr></thead>
        <tbody>{contas.map((c: ContaDeEnergia) => <tr key={c.id}>
          <th scope="row">{c.nome}<small>Grupo {c.grupo} · {c.distribuidora}</small></th>
          <td>{ROTULO_DAS_FASES[c.fases]}</td>
          <td>{kwh(consumoDaConta(c).reduce((s, v) => s + v, 0) / 12)}</td>
          <td>{c.consumoMinimoKwh} kWh</td>
          <td>R$ {formatarDecimal(c.tarifa, 2)}</td>
          <td>{formatarDecimal(c.creditoPct, 0)}%</td>
        </tr>)}</tbody>
      </table>
    </section>
  </>;
}

/** Dimensionamento, consumo × geração e impacto ambiental. */
export function PaginaDoDimensionamento({ entradas: e, resultado: r, cidade, tipoDeTelhado }: DadosDaPrevia) {
  const consumo = consumoDasContas(e.contas);
  const maximo = Math.max(1, ...r.geracaoMensalKwh, ...consumo);
  return <>
    <section className={styles.bloco}>
      <h3>Dimensionamento</h3>
      <dl className={styles.numeros}>
        <div><dt>Local</dt><dd>{cidade}</dd></div>
        <div><dt>Instalação</dt><dd>{ROTULO_DA_INSTALACAO[e.tipoDeInstalacao]} · {tipoDeTelhado || "—"}</dd></div>
        <div><dt>Irradiação média</dt><dd>{formatarDecimal(e.premissas.irradiacao, 2)} kWh/m²/dia</dd></div>
        <div><dt>Potência</dt><dd>{formatarDecimal(r.potenciaKwp, 2)} kWp</dd></div>
        <div><dt>Módulos</dt><dd>{e.kit.modulos} × {e.premissas.potenciaDoModuloWp} Wp</dd></div>
        <div><dt>Inversor</dt><dd>{e.kit.inversores > 1 ? `${e.kit.inversores} × ` : ""}{e.kit.inversorKw} kW</dd></div>
        <div><dt>Área estimada</dt><dd>{formatarDecimal(areaDoSistemaM2(e.kit.modulos), 1)} m²</dd></div>
        <div><dt>Geração por ano</dt><dd>{kwh(r.geracaoAnualKwh)}</dd></div>
      </dl>
    </section>
    <section className={styles.bloco}>
      <h3>Consumo × geração</h3>
      <svg className={styles.grafico} viewBox="0 0 240 70" role="img" aria-label={`Geração e consumo por mês. Geração anual de ${kwh(r.geracaoAnualKwh)}, ${Math.round(r.cobertura * 100)}% do consumo.`}>
        {ROTULO_DO_MES.map((mes, i) => {
          const g = ((r.geracaoMensalKwh[i] ?? 0) / maximo) * 50, c = ((consumo[i] ?? 0) / maximo) * 50, x = 4 + i * 19.5;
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
      <h3>Impacto ambiental</h3>
      <dl className={styles.numeros}>
        <div><dt>CO₂ evitado</dt><dd>{formatarDecimal(r.co2Kg / 1000, 1)} t</dd></div>
        <div><dt>Árvores equivalentes</dt><dd>{formatarDecimal(r.arvores, 0)}</dd></div>
        <div><dt>Custo de plantá-las</dt><dd>{formatarReais(r.custoDeplantio, true)}</dd></div>
        <div><dt>Início da operação</dt><dd>{diaLegivel(`${e.premissas.inicioDaOperacao}-01`).slice(3)}</dd></div>
      </dl>
    </section>
  </>;
}

/** A tabela ano a ano, sem e com solar. */
export function PaginaDaTabelaAnual({ anos, continuacao = false }: { anos: readonly LinhaDoAno[]; continuacao?: boolean }) {
  return <section className={styles.bloco}>
    <h3>Fatura sem e com energia solar, ano a ano{continuacao ? " (continuação)" : ""}</h3>
    <table className={`${styles.tabela} ${styles.compacta}`}>
      <thead><tr><th scope="col">Ano</th><th scope="col">Produção</th><th scope="col">Sem solar</th><th scope="col">Com solar</th><th scope="col">Economia</th></tr></thead>
      <tbody>{anos.map((a) => <tr key={a.ano}><th scope="row">{a.ano}</th><td>{kwh(a.producaoKwh)}</td><td>{formatarReais(a.faturaSemSolar, true)}</td><td>{formatarReais(a.faturaComSolar, true)}</td><td>{formatarReais(a.economia, true)}</td></tr>)}</tbody>
    </table>
  </section>;
}

/** Produtos (o kit e a lista de materiais) e formas de pagamento. */
export function PaginaDosProdutos({ entradas: e, resultado: r, validade }: DadosDaPrevia) {
  const itens = r.linhasDoKit.filter((l) => l.categoria !== "frete");
  const cobranca = e.condicao.tipo;
  return <>
    <section className={styles.bloco}>
      <h3>Produtos</h3>
      <div className={styles.kitCard}><strong>Kit gerador fotovoltaico de {formatarDecimal(r.potenciaKwp, 2)} kWp</strong><span>1 kit · {formatarReais(r.preco.valor)}</span></div>
      <p className={styles.sub}>Lista de materiais</p>
      <ul className={styles.kit}>{itens.map((l) => <li key={l.categoria}>{l.categoria === "modulos" ? `${l.quantidade} módulos fotovoltaicos de ${e.premissas.potenciaDoModuloWp} Wp` : l.categoria === "inversor" ? `${l.quantidade} ${l.quantidade === 1 ? "inversor" : "inversores"} de ${e.kit.inversorKw} kW` : l.categoria === "estrutura" ? `Estrutura de fixação para ${l.quantidade} módulos` : "Cabos, conectores e proteção (string box, DPS e disjuntores)"}</li>)}</ul>
    </section>
    <section className={`${styles.bloco} ${styles.investimento}`}>
      <div><h3>Investimento</h3><strong>{formatarReais(r.preco.valor)}</strong></div>
      <p>{descricaoDaCondicao(e.condicao, r.plano)}</p>
    </section>
    <section className={styles.bloco}>
      <h3>Formas de pagamento</h3>
      <ul className={styles.kit}>
        <li>{cobranca === "avista" ? "À vista" : cobranca === "parcelado" ? "Parcelado, sem juros" : "Financiamento"}: {descricaoDaCondicao(e.condicao, r.plano)}</li>
        <li>Prazo de entrega: a combinar após a visita técnica</li>
        <li>Proposta válida até {validade}</li>
      </ul>
    </section>
  </>;
}

/** Retorno em 25 anos (payback, TIR, VPL, fluxo de caixa) e impacto ambiental. */
export function PaginaDoRetorno({ entradas: e, resultado: r }: DadosDaPrevia) {
  const pontos = [-r.preco.valor, ...r.anos.map((a) => a.fluxoAcumulado)];
  const minimo = Math.min(0, ...pontos), maximo = Math.max(1, ...pontos);
  const x = (i: number) => 6 + (228 * i) / Math.max(1, pontos.length - 1), y = (v: number) => 6 + 92 - ((v - minimo) / (maximo - minimo)) * 92;
  const linha = pontos.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  return <>
    <section className={styles.bloco}>
      <h3>Retorno do investimento em {r.anos.length} anos</h3>
      <dl className={styles.numeros}>
        <div><dt>Payback</dt><dd>{tempoDeRetorno(r.paybackMeses)}</dd></div>
        <div><dt>TIR</dt><dd>{r.tirIndefinida ? "Não definida" : r.tir === null ? "—" : `${formatarDecimal(r.tir * 100, 1)}% ao ano`}</dd></div>
        <div><dt>VPL (TMA {formatarDecimal(e.premissas.tma * 100, 1)}%)</dt><dd>{formatarReais(r.vpl, true)}</dd></div>
        <div><dt>Economia em {r.anos.length} anos</dt><dd>{formatarReais(r.economia25Anos, true)}</dd></div>
      </dl>
      <svg className={styles.grafico} viewBox="0 0 240 110" role="img" aria-label={`Fluxo de caixa acumulado, de ${formatarReais(-r.preco.valor, true)} a ${formatarReais(r.resultadoLiquido25Anos, true)} em ${r.anos.length} anos.`}>
        <line x1="6" x2="234" y1={y(0)} y2={y(0)} className={styles.zero} />
        <path d={`${linha}L${x(pontos.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} className={styles.area} />
        <path d={linha} className={styles.linha} />
        <text x="6" y="108">Hoje</text><text x="234" y="108" textAnchor="end">{r.anos[r.anos.length - 1]?.ano}</text>
      </svg>
      <p className={styles.legenda}>Resultado líquido acumulado de {formatarReais(r.resultadoLiquido25Anos, true)}, já descontados o investimento, o OPEX e a troca do inversor.</p>
      <p className={styles.hipotese}>{avisoDoFioB(e.premissas.fioBDe2029)}</p>
      <h4 className={styles.sub2}>Marcos do retorno</h4>
      <table className={styles.tabela}>
        <thead><tr><th scope="col">Ano</th><th scope="col">Economia acumulada</th><th scope="col">Resultado acumulado</th></tr></thead>
        <tbody>{[5, 10, 15, 20, 25].filter((n) => n <= r.anos.length).map((n) => { const a = r.anos[n - 1]!; return <tr key={n}><th scope="row">{a.ano}</th><td>{formatarReais(a.economiaAcumulada, true)}</td><td>{formatarReais(a.fluxoAcumulado, true)}</td></tr>; })}</tbody>
      </table>
    </section>
  </>;
}

export const validadeEm = (criadaEm: string, dias: number) => diaLegivel(somarDias(criadaEm, dias));
