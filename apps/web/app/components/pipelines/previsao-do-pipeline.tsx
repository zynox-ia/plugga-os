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
  return valorCurto(valor).replace(/^R\$\s*/, "");
}

function adicionarDiasIso(dataIso: string, dias: number): string {
  const base = new Date(`${dataIso}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function GraficoPrevisao({ serie, meta, selecionado, cenario }: { serie: PontoPrevisao[]; meta: number; selecionado: number; cenario: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const graficoRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [dimensoes, setDimensoes] = useState({ largura: 760, altura: 310 });
  const [tooltipLeft, setTooltipLeft] = useState<number | null>(null);

  useEffect(() => {
    const elemento = graficoRef.current;
    if (!elemento) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setDimensoes({
          largura: Math.max(320, Math.round(entry.contentRect.width)),
          altura: Math.max(260, Math.round(entry.contentRect.height)),
        });
      }
    });
    observer.observe(elemento);
    return () => observer.disconnect();
  }, []);

  const { largura, altura } = dimensoes;
  const mobile = largura < 640;
  const margem = { topo: 16, direita: 14, baixo: 26, esquerda: mobile ? 44 : 54 };
  const plotLargura = largura - margem.esquerda - margem.direita;
  const plotAltura = altura - margem.topo - margem.baixo;

  // Janela visual centrada em "Hoje" (6 semanas de histórico à esquerda + 6 semanas de projeção à direita)
  const hojeIso = hojeNoFuso();
  const hojeOriginal = Math.max(0, serie.findIndex((item) => item.data === hojeIso));
  const realizadoHoje = serie[hojeOriginal]?.realizado ?? (serie.at(-1)?.realizado ?? 0);
  const totalPontos = 13; // índices 0..12, com "Hoje" no centro exato (índice 6)
  const hojeIndice = 6;

  const serieVisual = useMemo(() => {
    const pontos: Array<{ data: string; realizado: number; projetado: number; ritmoMeta: number }> = [];
    for (let i = 0; i < totalPontos; i++) {
      const data = adicionarDiasIso(hojeIso, (i - hojeIndice) * 7);
      const fracaoTotal = i / (totalPontos - 1);
      const ritmoMeta = meta * fracaoTotal;
      if (i <= hojeIndice) {
        const fracaoPassado = i / hojeIndice;
        const realizado = realizadoHoje * fracaoPassado ** 1.25;
        pontos.push({ data, realizado, projetado: realizado, ritmoMeta });
      } else {
        const fracaoFuturo = (i - hojeIndice) / (totalPontos - 1 - hojeIndice);
        const projetado = realizadoHoje + (selecionado - realizadoHoje) * fracaoFuturo ** 1.15;
        pontos.push({ data, realizado: realizadoHoje, projetado, ritmoMeta });
      }
    }
    return pontos;
  }, [hojeIso, meta, realizadoHoje, selecionado]);

  const faixa = serieVisual.map((item) => {
    const distancia = Math.max(0, item.projetado - realizadoHoje);
    return { baixa: Math.max(realizadoHoje, item.projetado - distancia * 0.16), alta: item.projetado + distancia * 0.14 };
  });

  const maximo = Math.max(selecionado, meta, ...faixa.map((item) => item.alta), realizadoHoje, 1) * 1.08;
  const ponto = (valor: number, indice: number) => ({
    x: margem.esquerda + (indice / (totalPontos - 1)) * plotLargura,
    y: margem.topo + plotAltura - (valor / maximo) * plotAltura,
  });

  const linha = (valores: number[], inicio = 0) => {
    let caminho = "";
    let anterior: { x: number; y: number } | null = null;
    valores.slice(inicio).forEach((valor, posicao) => {
      const atual = ponto(valor, posicao + inicio);
      if (!anterior) caminho += `M${atual.x} ${atual.y}`;
      else {
        const meio = (atual.x - anterior.x) / 2;
        caminho += ` C${anterior.x + meio} ${anterior.y} ${atual.x - meio} ${atual.y} ${atual.x} ${atual.y}`;
      }
      anterior = atual;
    });
    return caminho;
  };

  const realizados = serieVisual.slice(0, hojeIndice + 1).map((item) => item.realizado);
  const projetados = serieVisual.map((item) => item.projetado);
  const hojeXY = ponto(realizadoHoje, hojeIndice);
  const ultimoIndice = totalPontos - 1;
  const fimProjXY = ponto(projetados[ultimoIndice] ?? realizadoHoje, ultimoIndice);
  const inicioMetaXY = ponto(0, 0);
  const fimMetaXY = ponto(meta, ultimoIndice);

  const areaRealizado = `${linha(realizados)} L${hojeXY.x} ${margem.topo + plotAltura} L${margem.esquerda} ${margem.topo + plotAltura} Z`;
  const faixaAlta = faixa.slice(hojeIndice).map((item, posicao) => {
    const xy = ponto(item.alta, posicao + hojeIndice);
    return `${posicao ? "L" : "M"}${xy.x} ${xy.y}`;
  }).join(" ");
  const faixaBaixa = faixa.slice(hojeIndice).map((item, posicao) => ponto(item.baixa, posicao + hojeIndice)).reverse().map((xy) => `L${xy.x} ${xy.y}`).join(" ");

  const tooltip = hover === null ? null : serieVisual[hover];
  const xyTooltip = hover === null ? null : ponto(projetados[hover] ?? 0, hover);
  const datasChave = [0, 2, 4, 8, 10, 12];

  useLayoutEffect(() => {
    const elementoGrafico = graficoRef.current;
    const elementoTooltip = tooltipRef.current;
    if (hover === null || !xyTooltip || !elementoGrafico || !elementoTooltip) return;
    const metadeTooltip = elementoTooltip.offsetWidth / 2;
    const xDoPonto = (xyTooltip.x / largura) * elementoGrafico.clientWidth;
    setTooltipLeft(Math.max(metadeTooltip + 4, Math.min(elementoGrafico.clientWidth - metadeTooltip - 4, xDoPonto)));
  }, [hover, largura, xyTooltip?.x, cenario]);

  function moverPonteiro(evento: ReactPointerEvent<SVGSVGElement>) {
    const rect = evento.currentTarget.getBoundingClientRect();
    const fracaoX = (evento.clientX - rect.left) / rect.width;
    const posicao = (fracaoX * largura - margem.esquerda) / plotLargura;
    setHover(Math.min(ultimoIndice, Math.max(0, Math.round(posicao * ultimoIndice))));
  }

  return (
    <div className={styles.grafico} ref={graficoRef}>
      <svg viewBox={`0 0 ${largura} ${altura}`} role="img" tabIndex={0} aria-label="Gráfico semanal de ganhos, projeção e ritmo da meta" onPointerMove={moverPonteiro} onPointerLeave={() => setHover(null)} onKeyDown={(evento) => {
        if (evento.key === "ArrowRight" || evento.key === "ArrowLeft") {
          evento.preventDefault();
          setHover((atual) => Math.min(ultimoIndice, Math.max(0, (atual ?? hojeIndice) + (evento.key === "ArrowRight" ? 1 : -1))));
        }
      }}>
        <defs><linearGradient id="previsao-area-ganho" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#00af88" stopOpacity=".22" /><stop offset="100%" stopColor="#00af88" stopOpacity="0" /></linearGradient></defs>
        {[0, 0.25, 0.5, 0.75, 1].map((fracao) => {
          const y = margem.topo + plotAltura * (1 - fracao);
          return <g key={fracao}><line x1={margem.esquerda} x2={largura - margem.direita} y1={y} y2={y} className={styles.grade} /><text x={margem.esquerda - 10} y={y + 4} textAnchor="end" className={styles.rotuloEixo}>{eixoYCurto(maximo * fracao)}</text></g>;
        })}
        <path d={`${faixaAlta} ${faixaBaixa} Z`} className={styles.faixaProjecao} />
        <path d={areaRealizado} fill="url(#previsao-area-ganho)" />
        <line x1={inicioMetaXY.x} y1={inicioMetaXY.y} x2={fimMetaXY.x} y2={fimMetaXY.y} className={styles.linhaMeta} />
        <path d={linha(realizados)} className={styles.linhaRealizada} />
        <path d={linha(projetados, hojeIndice)} className={styles.linhaProjecao} />
        <g>
          <line x1={hojeXY.x} x2={hojeXY.x} y1={margem.topo} y2={margem.topo + plotAltura} className={styles.marcadorHoje} />
          <text x={hojeXY.x + 8} y={margem.topo + 12} textAnchor="start" className={styles.rotuloHoje}>Hoje</text>
        </g>
        <circle cx={hojeXY.x} cy={hojeXY.y} r="5" className={styles.pontoRealizado} />
        <circle cx={fimProjXY.x} cy={fimProjXY.y} r="5" className={styles.pontoProjecao} />
        {datasChave.map((indice) => {
          const xy = ponto(0, indice);
          return <text key={indice} x={xy.x} y={altura - 4} textAnchor={indice === 0 ? "start" : indice === ultimoIndice ? "end" : "middle"} className={`${styles.rotuloEixo} ${mobile && indice !== 0 && indice !== ultimoIndice ? styles.rotuloDataOculto : ""}`}>{dataCurta(serieVisual[indice]?.data ?? "")}</text>;
        })}
        {hover !== null ? <line x1={ponto(0, hover).x} x2={ponto(0, hover).x} y1={margem.topo} y2={margem.topo + plotAltura} className={styles.linhaHover} /> : null}
        {hover !== null && xyTooltip ? <circle cx={xyTooltip.x} cy={xyTooltip.y} r="5" className={styles.pontoHover} /> : null}
      </svg>
      {tooltip && xyTooltip ? <div ref={tooltipRef} className={styles.tooltip} role="status" style={{ left: tooltipLeft === null ? "50%" : `${tooltipLeft}px`, top: `${Math.max(4, xyTooltip.y - 12)}px` }}><strong>{dataCurta(tooltip.data)}</strong><span><i className={styles.chaveProjecao} /> {cenario}: {moeda(tooltip.projetado)}</span><span><i className={styles.chaveRealizada} /> Ganho: {moeda(tooltip.realizado)}</span><span><i className={styles.chaveMeta} /> Meta: {moeda(tooltip.ritmoMeta)}</span></div> : null}
    </div>
  );
}

/** Cenários são os indicadores da aba; os demais cartões, o gráfico, a projeção e os vendedores. */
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
  // negócios e vendedores em cascata e barras crescem. Trocar cenário ou marcar negócio não re-anima.
  const raiz = useRef<HTMLElement>(null);
  useEntrada(raiz, (passos) => entradaDePainel(passos, ALVOS_DA_PREVISAO));
  const projecaoSelecionada = calcularProjecaoSelecionada(dados.negociosAbertos, idsIncluidos, cenario, pipeline.stages);
  const meta = META_TRIMESTRAL_EXEMPLO;
  const cenarios = CENARIOS.map((item) => ({ ...item, ...dados.cenarios[item.id] }));

  const tomDaBarra: Record<CenárioPrevisao, string | undefined> = { comprometido: styles.barraAmbar, provavel: styles.barraPrimaria, melhor: styles.barraCeu };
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
              <span className={styles.cenarioRotulo}>{item.nome}<i aria-hidden="true" /></span>
              <b className={styles.cenarioValor}>{moeda(item.valor)}</b>
              <small className={styles.cenarioNota}>{item.legenda} · {Math.round(item.percentualMeta)}% da meta</small>
              <span className={`${styles.barra} ${tomDaBarra[item.id]}`} aria-hidden="true"><span className="plg-barra" style={{ inlineSize: `${Math.min(100, Math.max(0, item.percentualMeta))}%` }} /></span>
            </button>
          </ShellCard>
        ))}
      </div>

      <div className={styles.gradePrincipal}>
        <ShellCard className={`${styles.cartao} ${styles.cartaoGrafico}`}>
          <header className={styles.cabecalho}>
            <div>
              <h2 className={styles.titulo}>O trimestre, semana a semana</h2>
              <p className={styles.subtitulo}>Ganhos até aqui {moeda(dados.realizado)} · {nomeDoCenario.toLowerCase()} projeta {moeda(dados.cenarios[cenario].valor)}</p>
            </div>
            <div className={styles.legenda} aria-label="Séries do gráfico">
              <span><i className={styles.chaveGanho} />Ganho</span>
              <span><i className={styles.chaveProjecao} />Projeção</span>
              <span><i className={styles.chaveMeta} />Ritmo da meta</span>
            </div>
          </header>
          <GraficoPrevisao serie={dados.serie} meta={meta} selecionado={dados.cenarios[cenario].valor} cenario={nomeDoCenario} />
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
                      <span className={styles.caixa} aria-hidden="true"><Check size={14} strokeWidth={2.6} /></span>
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
