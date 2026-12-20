"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { aplicarFiltros, FILTROS_INICIAIS, hojeNoFuso, valorCurto } from "../../lib/negocios";
import { ShellCard } from "../plugga-shell";
import { calcularPrevisao, calcularProjecaoSelecionada, idsSelecionadosDaPipeline, META_TRIMESTRAL_EXEMPLO, valorDoNegocioNoCenario, type CenárioPrevisao, type PontoPrevisao, type SelecaoDaPrevisao } from "../../lib/previsao";
import styles from "./previsao-do-pipeline.module.css";
import { entradaDePainel, useEntrada } from "../../lib/movimento";

const CENARIOS: Array<{ id: CenárioPrevisao; nome: string; legenda: string }> = [
  { id: "comprometido", nome: "Comprometido", legenda: "Ganhos + etapas finais" },
  { id: "provavel", nome: "Mais provável", legenda: "Estimativa ponderada por etapa" },
  { id: "melhor", nome: "Melhor cenário", legenda: "Ganhos + todos os negócios" },
];

const DIA_MS = 86_400_000;
const numeroUmaCasa = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function moeda(valor: number) { return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
function dataCurta(data: string) {
  if (!data) return "";
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${data}T12:00:00Z`))
    .replace(/\s+de\s+/gi, " ")
    .replace(/\.$/, "");
}
function eixoYCurto(valor: number) {
  if (valor <= 0.5) return "0";
  if (valor >= 1_000_000) return `${numeroUmaCasa.format(valor / 1_000_000)} mi`;
  return `${Math.round(valor / 1_000)} mil`;
}

/** Topo "redondo" do eixo: quatro degraus de 1, 1,2, 1,5, 2, 2,5, 3, 4, 5, 6 ou 8 na casa certa. */
function topoDoEixo(maximo: number) {
  const alvo = Math.max(maximo, 1) / 4;
  const casa = 10 ** Math.floor(Math.log10(alvo));
  const degrau = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((fator) => fator * casa).find((candidato) => candidato >= alvo) ?? 10 * casa;
  return degrau * 4;
}

function adicionarDiasIso(dataIso: string, dias: number): string {
  const base = new Date(`${dataIso}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function diasEntre(inicio: string, fim: string) {
  return (new Date(`${fim}T12:00:00Z`).getTime() - new Date(`${inicio}T12:00:00Z`).getTime()) / DIA_MS;
}

type PropsDoGrafico = {
  periodo: { inicio: string; fim: string };
  serie: PontoPrevisao[];
  meta: number;
  realizadoHoje: number;
  selecionado: number;
  comprometido: number;
  melhor: number;
  cenario: string;
};

/** Trimestre inteiro, com a série real: ganhos acumulados até hoje e, daí em diante, reta até o cenário escolhido. */
function GraficoPrevisao({ periodo, serie, meta, realizadoHoje, selecionado, comprometido, melhor, cenario }: PropsDoGrafico) {
  const [hover, setHover] = useState<number | null>(null);
  const graficoRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [dimensoes, setDimensoes] = useState({ largura: 660, altura: 290 });
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);

  useEffect(() => {
    const elemento = graficoRef.current;
    if (!elemento) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setDimensoes({ largura: Math.max(200, Math.round(entry.contentRect.width)), altura: Math.max(160, Math.round(entry.contentRect.height)) });
    });
    observer.observe(elemento);
    return () => observer.disconnect();
  }, []);

  const { largura, altura } = dimensoes;
  const mobile = altura <= 230;
  const margem = mobile ? { topo: 12, direita: 8, baixo: 32, esquerda: 40 } : { topo: 12, direita: 12, baixo: 40, esquerda: 52 };
  const plotLargura = largura - margem.esquerda - margem.direita;
  const plotAltura = altura - margem.topo - margem.baixo;
  const baseY = margem.topo + plotAltura;
  const direitaX = margem.esquerda + plotLargura;

  const hojeIso = hojeNoFuso();
  const duracao = Math.max(1, diasEntre(periodo.inicio, periodo.fim));
  const xDaData = (data: string) => margem.esquerda + Math.min(1, Math.max(0, diasEntre(periodo.inicio, data) / duracao)) * plotLargura;
  const maximo = topoDoEixo(Math.max(selecionado, melhor, meta, realizadoHoje));
  const yDoValor = (valor: number) => baseY - (Math.min(valor, maximo) / maximo) * plotAltura;

  const pontos = serie.map((item) => {
    const passado = item.data <= hojeIso;
    const fracao = passado ? 0 : Math.min(1, diasEntre(hojeIso, item.data) / Math.max(1, diasEntre(hojeIso, periodo.fim)));
    const projetado = passado ? item.realizado : realizadoHoje + (selecionado - realizadoHoje) * fracao;
    return { ...item, passado, projetado };
  });
  const realizados = pontos.filter((item) => item.passado);
  const caminhoRealizado = realizados.map((item, indice) => `${indice ? "L" : "M"}${xDaData(item.data)} ${yDoValor(item.realizado)}`).join(" ");
  const hojeX = xDaData(hojeIso);
  const hojeY = yDoValor(realizadoHoje);
  const fimY = yDoValor(selecionado);
  const areaRealizado = realizados.length ? `${caminhoRealizado} L${hojeX} ${baseY} L${xDaData(realizados[0]!.data)} ${baseY} Z` : "";
  const faixa = `M${hojeX} ${hojeY} L${direitaX} ${yDoValor(melhor)} L${direitaX} ${yDoValor(comprometido)} Z`;

  // Rótulos de data: início, de 14 em 14 dias e fim (no celular, início, hoje e fim).
  const datasDosRotulos = useMemo(() => {
    if (mobile) return diasEntre(hojeIso, periodo.fim) < 20 || diasEntre(periodo.inicio, hojeIso) < 20 ? [periodo.inicio, periodo.fim] : [periodo.inicio, hojeIso, periodo.fim];
    const datas = [periodo.inicio];
    for (let dias = 14; dias <= duracao - 10; dias += 14) datas.push(adicionarDiasIso(periodo.inicio, dias));
    datas.push(periodo.fim);
    return datas;
  }, [mobile, periodo.inicio, periodo.fim, hojeIso, duracao]);

  const tooltip = hover === null ? null : pontos[hover];
  const xyTooltip = tooltip ? { x: xDaData(tooltip.data), y: yDoValor(tooltip.projetado) } : null;

  useLayoutEffect(() => {
    const elementoGrafico = graficoRef.current;
    const elementoTooltip = tooltipRef.current;
    if (hover === null || !xyTooltip || !elementoGrafico || !elementoTooltip) return;
    const metadeTooltip = elementoTooltip.offsetWidth / 2;
    setTooltipLeft(Math.max(metadeTooltip + 4, Math.min(elementoGrafico.clientWidth - metadeTooltip - 4, xyTooltip.x)));
  }, [hover, largura, xyTooltip?.x, cenario]);

  function moverPonteiro(evento: ReactPointerEvent<SVGSVGElement>) {
    const rect = evento.currentTarget.getBoundingClientRect();
    const x = ((evento.clientX - rect.left) / rect.width) * largura;
    let maisProximo = 0;
    pontos.forEach((item, indice) => { if (Math.abs(xDaData(item.data) - x) < Math.abs(xDaData(pontos[maisProximo]!.data) - x)) maisProximo = indice; });
    setHover(maisProximo);
  }

  const hojeIndice = Math.max(0, pontos.findIndex((item) => item.data === hojeIso));

  return (
    <div className={styles.grafico} ref={graficoRef}>
      <svg viewBox={`0 0 ${largura} ${altura}`} role="img" tabIndex={0} aria-label="Gráfico semanal de ganhos, projeção e ritmo da meta" onPointerMove={moverPonteiro} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={(evento) => {
        if (evento.key === "ArrowRight" || evento.key === "ArrowLeft") {
          evento.preventDefault();
          setHover((atual) => Math.min(pontos.length - 1, Math.max(0, (atual ?? hojeIndice) + (evento.key === "ArrowRight" ? 1 : -1))));
        }
      }}>
        <defs><linearGradient id="previsao-area-ganho" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#00af88" stopOpacity=".28" /><stop offset="100%" stopColor="#00af88" stopOpacity="0" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((degrau) => {
          const y = baseY - (plotAltura * degrau) / 4;
          return (
            <g key={degrau}>
              <line x1={margem.esquerda} x2={direitaX} y1={y} y2={y} className={degrau === 0 ? styles.eixoBase : styles.grade} />
              <text x={margem.esquerda - (mobile ? 6 : 8)} y={y} textAnchor="end" dominantBaseline="central" className={styles.rotuloEixo}>{eixoYCurto((maximo * degrau) / 4)}</text>
            </g>
          );
        })}
        <path d={faixa} className={styles.faixaProjecao} />
        {areaRealizado ? <path d={areaRealizado} fill="url(#previsao-area-ganho)" /> : null}
        <line x1={margem.esquerda} y1={baseY} x2={direitaX} y2={yDoValor(meta)} className={styles.linhaMeta} />
        <line x1={hojeX} x2={hojeX} y1={margem.topo} y2={baseY} className={styles.marcadorHoje} />
        <text x={hojeX + (hojeX > direitaX - 44 ? -6 : 6)} textAnchor={hojeX > direitaX - 44 ? "end" : "start"} y={margem.topo + (mobile ? 8 : 9)} dominantBaseline="central" className={styles.rotuloHoje}>Hoje</text>
        {caminhoRealizado ? <path d={caminhoRealizado} className={styles.linhaRealizada} /> : null}
        <line x1={hojeX} y1={hojeY} x2={direitaX} y2={fimY} className={styles.linhaProjecao} />
        <circle cx={hojeX} cy={hojeY} r={mobile ? 3 : 3.5} className={styles.pontoRealizado} />
        <circle cx={direitaX} cy={fimY} r={mobile ? 3.5 : 4} className={styles.pontoProjecao} />
        {datasDosRotulos.map((data, indice) => (
          <text
            key={data}
            x={indice === 0 ? margem.esquerda : indice === datasDosRotulos.length - 1 ? direitaX : xDaData(data)}
            y={baseY + (mobile ? 20 : 23.5)}
            dominantBaseline="central"
            textAnchor={indice === 0 ? "start" : indice === datasDosRotulos.length - 1 ? "end" : "middle"}
            className={styles.rotuloEixo}
          >{dataCurta(data)}</text>
        ))}
        {tooltip && xyTooltip ? <g><line x1={xyTooltip.x} x2={xyTooltip.x} y1={margem.topo} y2={baseY} className={styles.linhaHover} /><circle cx={xyTooltip.x} cy={xyTooltip.y} r="4" className={styles.pontoHover} /></g> : null}
      </svg>
      {tooltip && xyTooltip ? (
        <div ref={tooltipRef} className={styles.tooltip} role="status" style={{ left: tooltipLeft === null ? "50%" : `${tooltipLeft}px`, top: `${Math.max(4, xyTooltip.y - 12)}px` }}>
          <strong>{dataCurta(tooltip.data)}</strong>
          <span><i className={styles.chaveProjecao} /> {cenario}: {moeda(tooltip.projetado)}</span>
          <span><i className={styles.chaveRealizada} /> Ganho: {moeda(tooltip.passado ? tooltip.realizado : realizadoHoje)}</span>
          <span><i className={styles.chaveMeta} /> Meta: {moeda(tooltip.ritmoMeta)}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Cenários são os indicadores da aba; os demais cartões, o gráfico, a projeção e os negócios. */
const ALVOS_DA_PREVISAO = {
  kpis: "[role=radiogroup] > .shell-card",
  cartoes: ":scope > :not([role=radiogroup]) > .shell-card, :scope > .shell-card",
  itens: "li, tbody > tr",
};

export function PrevisaoDoPipeline({ pipeline, negocios, busca }: { pipeline: Pipeline; negocios: Deal[]; busca: string }) {
  const hoje = hojeNoFuso();
  const dados = useMemo(() => calcularPrevisao(negocios, pipeline, hoje), [negocios, pipeline, hoje]);
  const filtrados = useMemo(() => aplicarFiltros(negocios, { ...FILTROS_INICIAIS, busca, status: "open" }, hoje, pipeline), [negocios, busca, hoje, pipeline]);
  const negociosDoTrimestre = dados.negociosAbertos.filter((deal) => filtrados.some((item) => item.id === deal.id));
  const [cenario, setCenario] = useState<CenárioPrevisao>("provavel");
  const [selecao, setSelecao] = useState<SelecaoDaPrevisao>(null);
  const idsIncluidos = idsSelecionadosDaPipeline(pipeline.id, selecao, dados.negociosAbertos);
  const quantidadeIncluida = dados.negociosAbertos.filter((deal) => idsIncluidos.has(deal.id)).length;
  // Entrada (PLU-325), como painel da aba: cenários saltam como KPIs, cartões sobem,
  // negócios em cascata e barras crescem. Trocar cenário ou marcar negócio não re-anima.
  const raiz = useRef<HTMLElement>(null);
  useEntrada(raiz, (passos) => entradaDePainel(passos, ALVOS_DA_PREVISAO));
  const projecaoSelecionada = calcularProjecaoSelecionada(dados.negociosAbertos, idsIncluidos, cenario, pipeline.stages);
  const meta = META_TRIMESTRAL_EXEMPLO;
  const cenarios = CENARIOS.map((item) => ({ ...item, ...dados.cenarios[item.id] }));

  const tomDaBarra: Record<CenárioPrevisao, string | undefined> = { comprometido: styles.barraEscura, provavel: styles.barraEscura, melhor: styles.barraClara };
  const nomeDoCenario = CENARIOS.find((item) => item.id === cenario)?.nome ?? "Projeção";
  const totalSelecionado = dados.realizado + projecaoSelecionada.valor;

  function alternarNegocio(id: string, incluir: boolean) {
    setSelecao((atual) => {
      const disponiveis = new Set(dados.negociosAbertos.map((item) => item.id));
      const novos = atual?.pipelineId === pipeline.id
        ? new Set([...atual.ids].filter((item) => disponiveis.has(item)))
        : disponiveis;
      if (incluir) novos.add(id);
      else novos.delete(id);
      return { pipelineId: pipeline.id, ids: novos };
    });
  }

  return (
    <section ref={raiz} className={styles.pagina} data-plg-raiz="" aria-label="Previsão do pipeline">
      <div className={styles.cenarios} role="radiogroup" aria-label="Cenário de previsão">
        {cenarios.map((item) => (
          <ShellCard key={item.id} className={`${styles.cartao} ${styles.cenario} ${cenario === item.id ? styles.cenarioAtivo : ""}`}>
            <button type="button" role="radio" aria-checked={cenario === item.id} className={styles.cenarioBotao} onClick={() => setCenario(item.id)}>
              <span className={styles.cenarioTopo}><span className={styles.cenarioRotulo}>{item.nome}</span><i className={styles.opcao} aria-hidden="true" /></span>
              <span className={styles.cenarioLinha}>
                <b className={styles.cenarioValor}>{moeda(item.valor)}</b>
                <small className={styles.cenarioPercentual}>{Math.round(item.percentualMeta)}% da meta</small>
              </span>
              <small className={styles.cenarioNota}>{item.legenda}<span className={styles.cenarioNotaMeta}> · {Math.round(item.percentualMeta)}% da meta</span></small>
              <span className={styles.barraMargem} aria-hidden="true"><span className={`${styles.barra} ${tomDaBarra[item.id]}`}><span className="plg-barra" style={{ inlineSize: `${Math.min(100, Math.max(0, item.percentualMeta))}%` }} /></span></span>
            </button>
          </ShellCard>
        ))}
      </div>

      <div className={styles.gradePrincipal}>
        <ShellCard className={`${styles.cartao} ${styles.cartaoGrafico}`}>
          <header className={styles.cabecalho}>
            <div>
              <h2 className={styles.titulo}>O trimestre, semana a semana</h2>
              <p className={styles.subtitulo}>Ganhos até aqui {moeda(dados.realizado)}<span className={styles.subtituloExtra}> · {nomeDoCenario.toLowerCase()} projeta {moeda(dados.cenarios[cenario].valor)}</span></p>
            </div>
            <div className={styles.legenda} aria-label="Séries do gráfico">
              <span><i className={styles.chaveGanho} />Ganho</span>
              <span><i className={styles.chaveProjecao} />Projeção</span>
              <span><i className={styles.chaveMeta} />Ritmo da meta</span>
            </div>
          </header>
          <GraficoPrevisao
            periodo={dados.periodo}
            serie={dados.serie}
            meta={meta}
            realizadoHoje={dados.realizado}
            selecionado={dados.cenarios[cenario].valor}
            comprometido={dados.cenarios.comprometido.valor}
            melhor={dados.cenarios.melhor.valor}
            cenario={nomeDoCenario}
          />
        </ShellCard>

        <ShellCard className={`${styles.cartao} ${styles.cartaoProjecao}`}>
          <header className={styles.cabecalho}>
            <div>
              <h2 className={styles.titulo}>Sua projeção</h2>
              <p className={styles.subtitulo}>Marque ou desmarque negócios</p>
            </div>
          </header>
          <p className={styles.minhaProjecao}>
            <b>{moeda(totalSelecionado)}</b>
            <small>{Math.round((totalSelecionado / meta) * 100)}% de {moeda(meta)} · {quantidadeIncluida} {quantidadeIncluida === 1 ? "negócio" : "negócios"}</small>
          </p>
          {negociosDoTrimestre.length ? (
            <ul className={styles.negocios}>
              {negociosDoTrimestre.map((deal) => {
                const incluido = idsIncluidos.has(deal.id);
                return (
                  <li key={deal.id}>
                    <label className={styles.negocio}>
                      <input type="checkbox" checked={incluido} onChange={(evento) => alternarNegocio(deal.id, evento.target.checked)} />
                      <span className={styles.caixa} aria-hidden="true"><Check size={10} strokeWidth={1.3} absoluteStrokeWidth /></span>
                      <span className={styles.negocioCorpo}>
                        <b>{deal.title}</b>
                        <small>{pipeline.stages.find((etapa) => etapa.id === deal.stageId)?.name ?? "Sem etapa"} · {deal.expectedCloseDate ? dataCurta(deal.expectedCloseDate) : "Sem previsão"}</small>
                      </span>
                      <span className={styles.negocioValor}>{valorCurto(valorDoNegocioNoCenario(deal, cenario, pipeline.stages))}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : <p className={styles.vazio}>Nenhum negócio aberto com fechamento previsto neste trimestre.</p>}
        </ShellCard>
      </div>
    </section>
  );
}
