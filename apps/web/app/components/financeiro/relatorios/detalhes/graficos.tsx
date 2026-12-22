"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import {
  arcosDoMeioCirculo, distribuirPercentuais, geometriaDoFluxo, indiceDoMaior, percentualTexto, reaisComCentavos, reaisInteiros, valorCurto,
  type BlocoDoFluxo, type ColunaDaSerie, type FluxoDoDinheiro, type ParteDoGrafico, type PontoDaSerie, type TomDoNo,
} from "./dados-do-relatorio";
import estilos from "./graficos.module.css";

/** As cores dos gráficos (Figma 07D a 07F): verdes para o que entra, azul-acinzentados para o que sai. */
export const CORES_DAS_ENTRADAS = ["#007c5f", "#00af88", "#6fd0b4", "#b4e4d2", "#d9f2e8"] as const;
export const CORES_DAS_SAIDAS = ["#3f7f7f", "#6faead", "#91cac9", "#c3e2e1", "#ddf0ef"] as const;
export const COR_DA_SOBRA = "#007c5f";
export const COR_DA_FALTA = "#b42318";
const FITA_DA_SOBRA = "#94decd";
const COR_DO_RECEBER_VENCIDO = "#e58b82";

const corDoNo = (tom: TomDoNo, indice: number): string =>
  tom === "sobra" ? COR_DA_SOBRA : tom === "falta" ? COR_DA_FALTA : (tom === "entrada" ? CORES_DAS_ENTRADAS : CORES_DAS_SAIDAS)[Math.min(indice, CORES_DAS_ENTRADAS.length - 1)]!;
const corDaFita = (tom: TomDoNo, indice: number): { cor: string; opacidade: number } =>
  tom === "sobra" ? { cor: FITA_DA_SOBRA, opacidade: 1 } : { cor: corDoNo(tom, indice), opacidade: 0.3 };

/** A largura que o elemento tem agora e a cada redimensionamento (0 antes de medir). */
export function useLargura<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const elemento = ref.current;
    if (!elemento) return;
    setLargura(Math.round(elemento.offsetWidth));
    const observador = new ResizeObserver(([entrada]) => { if (entrada) setLargura(Math.round(entrada.contentRect.width)); });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);
  return { ref, largura };
}

// ---------------------------------------------------------------- o fluxo do dinheiro (Sankey)

type Rotulo = { chave: string; texto: string; apoio: string; y: number; bloco: BlocoDoFluxo };

/** A altura que o rótulo ocupa: o nome (19 px por linha) e o apoio (16 px por linha), estimando as quebras pela largura disponível. */
function alturaDoRotulo(texto: string, apoio: string, larguraMaxima: number): number {
  const linhas = (caracteres: number, larguraDoCaractere: number) => Math.max(1, Math.ceil((caracteres * larguraDoCaractere) / larguraMaxima));
  return linhas(texto.length, 7.8) * 19 + linhas(apoio.length, 6.2) * 16 + 2;
}

/** Dois rótulos nunca se sobrepõem: cada um desce o mínimo para ficar abaixo do anterior; se passar do quadro, o conjunto sobe. */
function acomodarRotulos(blocos: readonly BlocoDoFluxo[], apoio: (b: BlocoDoFluxo) => string, altura: number, larguraMaxima: number): Rotulo[] {
  let limite = -Infinity;
  const lista = blocos.map((bloco) => {
    const texto = apoio(bloco);
    const alturaDoTexto = alturaDoRotulo(bloco.no.rotulo, texto, larguraMaxima);
    const centro = bloco.y + bloco.altura / 2;
    const y = Math.max(centro - alturaDoTexto / 2, limite);
    limite = y + alturaDoTexto + 2;
    return { chave: bloco.no.chave, texto: bloco.no.rotulo, apoio: texto, y, bloco };
  });
  const excesso = limite - 2 - altura;
  return excesso > 0 ? lista.map((r) => ({ ...r, y: Math.max(0, r.y - excesso) })) : lista;
}

const apoioDoNo = (b: BlocoDoFluxo): string => {
  const { no } = b;
  const valor = reaisInteiros(no.valor);
  // Como no 07D: inteiro à esquerda (52%), uma casa à direita (31,8%).
  if (no.tom === "sobra") return `${valor} · ${percentualTexto(no.valor, no.base, 1)} das entradas`;
  if (no.tom === "falta") return `${valor} · ${percentualTexto(no.valor, no.base)} das saídas`;
  return `${valor} · ${percentualTexto(no.valor, no.base, no.tom === "saida" ? 1 : 0)}`;
};

/**
 * "De onde veio → Para onde foi" (Figma 07D): as entradas à esquerda, as saídas e a sobra à direita, ligadas pela barra do meio.
 * SVG feito à mão: barras e fitas em curva cúbica; os rótulos são texto HTML por cima. No celular os rótulos ficam sobre as fitas.
 */
export function FluxoDoDinheiroGrafico({ fluxo, altura: alturaPedida }: { fluxo: FluxoDoDinheiro; altura?: number }) {
  const { ref, largura } = useLargura<HTMLDivElement>();
  const compacto = largura > 0 && largura < 640;
  const medido = largura || 944;
  const altura = alturaPedida ?? (compacto ? 360 : 330);
  const geometria = geometriaDoFluxo(fluxo, compacto
    ? { largura: medido, altura, margemEsquerda: 0, margemDireita: 0, larguraDoNo: 8, larguraDoCentro: 10 }
    : { largura: medido, altura, margemEsquerda: Math.round(medido * 0.2225), margemDireita: Math.round(medido * 0.2436) });
  const larguraDoRotulo = compacto ? Math.max(80, medido / 2 - 30) : 210;
  const esquerda = acomodarRotulos(geometria.origens, apoioDoNo, altura, larguraDoRotulo);
  const direita = acomodarRotulos(geometria.destinos, apoioDoNo, altura, compacto ? larguraDoRotulo : 230);
  const { opcoes } = geometria;
  const descricao = `Fluxo do dinheiro. De onde veio: ${fluxo.origens.map((n) => `${n.rotulo} ${reaisInteiros(n.valor)}`).join(", ")}. Para onde foi: ${fluxo.destinos.map((n) => `${n.rotulo} ${reaisInteiros(n.valor)}`).join(", ")}.`;
  const indiceDe = (b: BlocoDoFluxo, lista: readonly BlocoDoFluxo[]) => lista.findIndex((x) => x.no.chave === b.no.chave);

  return <div ref={ref} className={estilos.fluxo} data-compacto={compacto ? "true" : undefined} style={{ height: altura }}>
    <svg width={medido} height={altura} viewBox={`0 0 ${medido} ${altura}`} role="img" aria-label={descricao}>
      {geometria.fitas.map((fita) => <path key={fita.chave} d={fita.d} fill={corDaFita(fita.tom, fita.indice).cor} fillOpacity={corDaFita(fita.tom, fita.indice).opacidade} />)}
      {[...geometria.origens, ...geometria.destinos].map((b) => {
        const lista = b.ladoDoTexto === "esquerda" ? geometria.origens : geometria.destinos;
        return <rect key={`${b.ladoDoTexto}-${b.no.chave}`} x={b.x} y={b.y} width={opcoes.larguraDoNo} height={Math.max(b.altura, 1)} rx={2}
          fill={corDoNo(b.no.tom, indiceDe(b, lista))} />;
      })}
      <rect x={geometria.centro.x} y={geometria.centro.y} width={geometria.centro.largura} height={geometria.centro.altura} rx={3} fill="#003333" />
    </svg>
    {esquerda.map((r) => <div key={`e-${r.chave}`} className={estilos.rotuloEsquerdo} data-tom={r.bloco.no.tom} aria-hidden="true"
      style={{ top: r.y, ...(compacto ? { left: r.bloco.x + opcoes.larguraDoNo + 8 } : { right: medido - r.bloco.x + 16 }) } as CSSProperties}>
      <strong>{r.texto}</strong><span>{r.apoio}</span>
    </div>)}
    {direita.map((r) => <div key={`d-${r.chave}`} className={estilos.rotuloDireito} data-tom={r.bloco.no.tom} aria-hidden="true"
      style={{ top: r.y, ...(compacto ? { right: medido - r.bloco.x + 8 } : { left: r.bloco.x + opcoes.larguraDoNo + 20 }) } as CSSProperties}>
      <strong>{r.texto}</strong><span>{r.apoio}</span>
    </div>)}
  </div>;
}

// ---------------------------------------------------------------- colunas por semana (aba Entradas)

/**
 * As colunas "Por semana" (ou por mês, ou por dia): cada janela uma coluna de fila clara, preenchida de baixo para cima pela
 * proporção do valor sobre o maior; a maior fica cheia em verde-escuro. O valor curto vai em cima e a janela embaixo.
 */
export function ColunasPorJanela({ colunas, rotulo }: { colunas: readonly ColunaDaSerie[]; rotulo: string }) {
  const valores = colunas.map((c) => c.valor);
  const maior = Math.max(0, ...valores);
  const destaque = indiceDoMaior(valores);
  const muitas = colunas.length > 12;
  return <div className={estilos.colunas} data-muitas={muitas ? "true" : undefined} role="img"
    aria-label={`${rotulo}: ${colunas.map((c) => `${c.rotulo} ${reaisInteiros(c.valor)}`).join(", ")}`}
    style={{ gridTemplateColumns: `repeat(${Math.max(1, colunas.length)}, minmax(0, 1fr))` }}>
    {colunas.map((c, i) => {
      const parte = maior > 0 ? c.valor / maior : 0;
      return <div key={c.chave} className={estilos.coluna} title={`${c.rotulo}: ${reaisComCentavos(c.valor)}`}>
        <span className={estilos.valorDaColuna}>{muitas ? "" : valorCurto(c.valor)}</span>
        <span className={estilos.fila} aria-hidden="true">
          <span className={estilos.preenchimento} data-destaque={i === destaque ? "true" : undefined} style={{ height: `${Math.max(parte * 100, c.valor > 0 ? 4 : 0)}%` }} />
        </span>
        <span className={estilos.rotuloDaColuna}>{c.rotulo}</span>
      </div>;
    })}
  </div>;
}

// ---------------------------------------------------------------- meio círculo (aba Saídas, impostos)

const RAIO_EXTERNO = 120;
const RAIO_INTERNO = 84;

/** O meio círculo: o arco com o total no vão (as folhas do relatório completo usam só ele). */
export function MeioCirculo({ partes, total, legendaDoTotal, cores = CORES_DAS_SAIDAS }: { partes: readonly ParteDoGrafico[]; total: number; legendaDoTotal: string; cores?: readonly string[] }) {
  const percentuais = distribuirPercentuais(partes.map((p) => p.valor));
  const arcos = arcosDoMeioCirculo(partes.map((p) => p.valor), RAIO_EXTERNO, RAIO_INTERNO);
  const descricao = `${legendaDoTotal} ${reaisInteiros(total)}: ${partes.map((p, i) => `${p.rotulo} ${percentuais[i]}%`).join(", ")}.`;
  // Valor longo (milhões) diminui a letra para caber no vão do anel.
  const longo = reaisInteiros(total).length > 11;
  return <div className={estilos.arco} role="img" aria-label={descricao} {...(longo ? { style: { "--total-do-arco": "14px" } as CSSProperties } : {})}>
    <svg viewBox={`0 0 ${RAIO_EXTERNO * 2} ${RAIO_EXTERNO + 4}`} aria-hidden="true">
      {arcos.map((a) => <path key={a.indice} d={a.d} fill={cores[Math.min(a.indice, cores.length - 1)]} />)}
    </svg>
    <div className={estilos.totalDoArco} aria-hidden="true"><strong>{reaisInteiros(total)}</strong><span>{legendaDoTotal}</span></div>
  </div>;
}

/** O meio círculo com o total no vão e a legenda ao lado, com os percentuais que somam 100. */
export function MeioCirculoComLegenda({ partes, total, legendaDoTotal, cores = CORES_DAS_SAIDAS }: { partes: readonly ParteDoGrafico[]; total: number; legendaDoTotal: string; cores?: readonly string[] }) {
  const percentuais = distribuirPercentuais(partes.map((p) => p.valor));
  const cor = (i: number) => cores[Math.min(i, cores.length - 1)]!;
  return <div className={estilos.meioCirculo}>
    <MeioCirculo partes={partes} total={total} legendaDoTotal={legendaDoTotal} cores={cores} />
    <ul className={estilos.legenda}>
      {partes.map((p, i) => <li key={p.chave}>
        <i style={{ background: cor(i) }} aria-hidden="true" />
        <span title={`${p.rotulo}: ${reaisComCentavos(p.valor)}`}>{p.rotulo}</span>
        <b>{percentuais[i]}%</b>
      </li>)}
    </ul>
  </div>;
}

// ---------------------------------------------------------------- os gráficos próprios de cada modelo (Visão geral)

/** Barras horizontais por grupo (fornecedor, cliente…): o nome, o percentual e uma barra fina; os maiores primeiro. */
export function BarrasDosGrupos({ partes, total, cores, titulo }: { partes: readonly ParteDoGrafico[]; total: number; cores: readonly string[]; titulo: string }) {
  if (!partes.length) return <p className={estilos.vazio}>Sem movimento neste período.</p>;
  return <ul className={estilos.barras} aria-label={titulo}>
    {partes.map((p, i) => <li key={p.chave}>
      <div className={estilos.linhaDaBarra}><span title={p.rotulo}>{p.rotulo}</span><em>{reaisInteiros(p.valor)}</em><b>{percentualTexto(p.valor, total)}</b></div>
      <span className={estilos.trilho}><span style={{ width: `${total > 0 ? (p.valor / total) * 100 : 0}%`, background: cores[Math.min(i, cores.length - 1)] }} /></span>
    </li>)}
  </ul>;
}

/** Fluxo de caixa: para cada janela, a coluna das entradas para cima e a das saídas para baixo, com o eixo no meio. */
export function ColunasDeFluxo({ pontos }: { pontos: readonly PontoDaSerie[] }) {
  const maior = Math.max(1, ...pontos.flatMap((p) => [p.entradas, p.saidas]));
  return <div className={estilos.fluxoDeCaixa} role="img" aria-label={`Fluxo por período: ${pontos.map((p) => `${p.rotulo}, entradas ${reaisInteiros(p.entradas)}, saídas ${reaisInteiros(p.saidas)}`).join("; ")}`}
    style={{ gridTemplateColumns: `repeat(${Math.max(1, pontos.length)}, minmax(0, 1fr))` }}>
    {pontos.map((p) => <div key={p.chave} className={estilos.parDoFluxo} title={`${p.rotulo}: entradas ${reaisComCentavos(p.entradas)}, saídas ${reaisComCentavos(p.saidas)}`}>
      <span className={estilos.metadeDeCima}><i style={{ height: `${(p.entradas / maior) * 100}%`, background: CORES_DAS_ENTRADAS[0] }} /></span>
      <span className={estilos.metadeDeBaixo}><i style={{ height: `${(p.saidas / maior) * 100}%`, background: CORES_DAS_SAIDAS[2] }} /></span>
      <span className={estilos.rotuloDaColuna}>{p.rotulo}</span>
    </div>)}
  </div>;
}

/** A legenda de duas cores sob um gráfico. */
function ChaveDoGrafico({ itens }: { itens: readonly { cor: string; rotulo: string }[] }) {
  return <ul className={estilos.chave} aria-hidden="true">{itens.map((i) => <li key={i.rotulo}><i style={{ background: i.cor }} />{i.rotulo}</li>)}</ul>;
}

/** Contas em aberto por faixa: duas colunas por faixa (a receber e a pagar), com o valor curto em cima; o que já venceu fica em vermelho. */
export function ColunasPorFaixa({ pontos }: { pontos: readonly PontoDaSerie[] }) {
  const maior = Math.max(1, ...pontos.flatMap((p) => [p.entradas, p.saidas]));
  return <div className={estilos.comChave}><div className={estilos.faixas} role="img" aria-label={`Contas em aberto por faixa: ${pontos.map((p) => `${p.rotulo}, a receber ${reaisInteiros(p.entradas)}, a pagar ${reaisInteiros(p.saidas)}`).join("; ")}`}>
    {pontos.map((p, i) => <div key={p.chave} className={estilos.faixa}>
      <div className={estilos.paresDaFaixa}>
        {([["entradas", p.entradas, i === 0 ? CORES_DAS_ENTRADAS[1] : COR_DO_RECEBER_VENCIDO], ["saidas", p.saidas, i === 0 ? CORES_DAS_SAIDAS[1] : COR_DA_FALTA]] as const).map(([chave, valor, cor]) => <div key={chave} className={estilos.colunaDaFaixa}>
          <span className={estilos.valorDaColuna}>{valorCurto(valor)}</span>
          <span className={estilos.fila}><span className={estilos.preenchimento} style={{ height: `${(valor / maior) * 100}%`, background: cor }} /></span>
        </div>)}
      </div>
      <span className={estilos.rotuloDaColuna}>{p.rotulo}</span>
    </div>)}
  </div><ChaveDoGrafico itens={[{ cor: CORES_DAS_ENTRADAS[1], rotulo: "A receber" }, { cor: CORES_DAS_SAIDAS[1], rotulo: "A pagar" }, { cor: COR_DA_FALTA, rotulo: "Vencido" }]} /></div>;
}

/** Entradas e saídas por projeto: uma linha por projeto, duas barras finas (o que entrou e o que saiu) e o resultado. */
export function BarrasDosProjetos({ pontos }: { pontos: readonly PontoDaSerie[] }) {
  const maior = Math.max(1, ...pontos.flatMap((p) => [p.entradas, p.saidas]));
  return <div className={estilos.comChave}><ChaveDoGrafico itens={[{ cor: CORES_DAS_ENTRADAS[1], rotulo: "Entradas" }, { cor: CORES_DAS_SAIDAS[1], rotulo: "Saídas" }]} />
    <ul className={estilos.projetos} aria-label="Entradas e saídas por projeto">
    {pontos.map((p) => <li key={p.chave}>
      <div className={estilos.linhaDaBarra}><span title={p.rotulo}>{p.rotulo}</span><b data-negativo={p.entradas < p.saidas ? "true" : undefined}>{reaisInteiros(p.entradas - p.saidas)}</b></div>
      <span className={estilos.trilho}><span style={{ width: `${(p.entradas / maior) * 100}%`, background: CORES_DAS_ENTRADAS[1] }} /></span>
      <span className={estilos.trilho}><span style={{ width: `${(p.saidas / maior) * 100}%`, background: CORES_DAS_SAIDAS[1] }} /></span>
    </li>)}
  </ul></div>;
}

/** O comparativo mês a mês: duas linhas (entradas e saídas) com a área das entradas e os meses embaixo. */
export function LinhasDoComparativo({ pontos }: { pontos: readonly PontoDaSerie[] }) {
  const LARGURA = 600;
  const ALTURA = 150;
  const maior = Math.max(1, ...pontos.flatMap((p) => [p.entradas, p.saidas]));
  const x = (i: number) => (pontos.length > 1 ? 8 + (i * (LARGURA - 16)) / (pontos.length - 1) : LARGURA / 2);
  const y = (v: number) => ALTURA - 8 - (v / maior) * (ALTURA - 24);
  const linha = (campo: "entradas" | "saidas") => pontos.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p[campo]).toFixed(1)}`).join(" ");
  const passo = Math.max(1, Math.ceil(pontos.length / 8));
  const area = pontos.length > 1 ? `${linha("entradas")} L ${x(pontos.length - 1).toFixed(1)} ${ALTURA - 8} L ${x(0).toFixed(1)} ${ALTURA - 8} Z` : "";
  return <div className={estilos.linhas}>
    <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} preserveAspectRatio="none" role="img" aria-label={`Comparativo: ${pontos.map((p) => `${p.rotulo}, entradas ${reaisInteiros(p.entradas)}, saídas ${reaisInteiros(p.saidas)}`).join("; ")}`}>
      {area ? <path d={area} fill={CORES_DAS_ENTRADAS[1]} fillOpacity={0.12} /> : null}
      <path d={linha("saidas")} fill="none" stroke={CORES_DAS_SAIDAS[1]} strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
      <path d={linha("entradas")} fill="none" stroke={CORES_DAS_ENTRADAS[0]} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </svg>
    <div className={estilos.mesesDaLinha}>{pontos.map((p, i) => <span key={p.chave}>{i % passo === 0 ? p.rotulo : ""}</span>)}</div>
    <ul className={estilos.chave}><li><i style={{ background: CORES_DAS_ENTRADAS[0] }} />Entradas</li><li><i style={{ background: CORES_DAS_SAIDAS[1] }} />Saídas</li></ul>
  </div>;
}
