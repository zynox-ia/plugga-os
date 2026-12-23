import { ChartNoAxesColumn } from "lucide-react";

import {
  alturasDasSemanas, arcoDoAnel, caminhoSuave, indicesDosRotulos, larguraDosLados, percentuaisDoAnel, pontosDaLinha, preenchimentoDasFaixas, ROTULO_DA_FAIXA, rotuloDoPonto, segmentosDoAnel,
  valorCompacto, type Miniatura, type ParteDaMiniatura,
} from "../../../lib/relatorios-miniaturas";
import { valorDoCentro } from "../../../lib/relatorios-tela";
import estilos from "./miniaturas.module.css";

const CORES_DAS_ENTRADAS = ["#007c5f", "#00af88", "#6fd0b4", "#b4e4d2"] as const;
const CORES_DAS_SAIDAS = ["#3f7f7f", "#6faead", "#91cac9", "#c3e2e1"] as const;
const CORES_DO_ANEL = ["#007c5f", "#00af88", "#91cac9", "#b4e4d2"] as const;
const CORES_DO_RANKING = ["#007c5f", "#00af88", "#91cac9"] as const;

function LadoDasBarras({ rotulo, total, partes, largura, cores }: { rotulo: string; total: number; partes: readonly ParteDaMiniatura[]; largura: number; cores: readonly string[] }) {
  return <div className={estilos.lado}>
    <div className={estilos.ladoTitulo}><span>{rotulo}</span><strong>{valorDoCentro(total)}</strong></div>
    <div className={estilos.barras} style={{ width: `${Math.max(2, largura * 100)}%` }}>
      {partes.filter((p) => p.valor > 0).map((p, i) => <i key={`${p.nome}-${i}`} title={`${p.nome}: ${valorDoCentro(p.valor)}`} style={{ flex: `${p.valor} 1 0`, background: cores[i % cores.length] ?? cores[0]! }} />)}
    </div>
  </div>;
}

function Barras({ m }: { m: Extract<Miniatura, { tipo: "barras" }> }) {
  const larguras = larguraDosLados(m.entradas, m.saidas);
  return <div className={estilos.quadro} data-grafico="barras" role="img" aria-label={resumoDeAcessibilidade(m)}>
    {m.entradas?.length ? <LadoDasBarras rotulo="Entradas" total={m.totalDasEntradas} partes={m.entradas} largura={larguras.entradas} cores={CORES_DAS_ENTRADAS} /> : null}
    {m.saidas?.length ? <LadoDasBarras rotulo="Saídas" total={m.totalDasSaidas} partes={m.saidas} largura={larguras.saidas} cores={CORES_DAS_SAIDAS} /> : null}
  </div>;
}

const LARGURA_DO_ANEL = 164;
const RAIO_DO_ANEL = 70.5;
const ESPESSURA_DO_ANEL = 23;

function Anel({ m }: { m: Extract<Miniatura, { tipo: "anel" }> }) {
  const percentuais = percentuaisDoAnel(m.partes);
  const segmentos = segmentosDoAnel(m.partes.map((p) => p.valor), 2.6);
  const maior = m.partes[0];
  return <div className={`${estilos.quadro} ${estilos.anel}`} data-grafico="anel" role="img" aria-label={resumoDeAcessibilidade(m)}>
    <div className={estilos.arco}>
      <svg width={LARGURA_DO_ANEL} height={82} viewBox={`0 0 ${LARGURA_DO_ANEL} 82`} fill="none" aria-hidden="true">
        {segmentos.map((s, i) => <path key={i} d={arcoDoAnel(82, 82, RAIO_DO_ANEL, s.de, s.ate)} stroke={CORES_DO_ANEL[i % CORES_DO_ANEL.length]} strokeWidth={ESPESSURA_DO_ANEL} />)}
      </svg>
      <div className={estilos.centroDoAnel}><strong>{percentuais[0] ?? 0}%</strong><span>{maior?.nome}</span></div>
    </div>
    <ul className={estilos.legenda}>
      {m.partes.map((p, i) => <li key={`${p.nome}-${i}`}>
        <i style={{ background: CORES_DO_ANEL[i % CORES_DO_ANEL.length] }} aria-hidden="true" /><span title={p.nome}>{p.nome}</span><strong>{percentuais[i]}%</strong>
      </li>)}
    </ul>
  </div>;
}

function Ranking({ m }: { m: Extract<Miniatura, { tipo: "ranking" }> }) {
  return <div className={`${estilos.quadro} ${estilos.ranking}`} data-grafico="ranking" role="img" aria-label={resumoDeAcessibilidade(m)}>
    {m.itens.map((item, i) => <div key={`${item.nome}-${i}`} className={estilos.itemDoRanking}>
      <div className={estilos.ladoTitulo}><span title={item.nome}>{item.nome}</span><strong>{Math.round(item.parte * 100)}%</strong></div>
      <span className={estilos.trilhoDoRanking}><i style={{ width: `${Math.max(1, item.parte * 100)}%`, background: CORES_DO_RANKING[i % CORES_DO_RANKING.length]! }} /></span>
    </div>)}
  </div>;
}

const TOPO_DAS_ENTRADAS = 53;
const TOPO_DAS_SAIDAS = 59;

function Semanas({ m }: { m: Extract<Miniatura, { tipo: "semanas" }> }) {
  const alturas = alturasDasSemanas(m.semanas, 50);
  return <div className={`${estilos.quadro} ${estilos.semanas}`} data-grafico="semanas" role="img" aria-label={resumoDeAcessibilidade(m)}>
    <span className={estilos.linhaBase} aria-hidden="true" />
    {m.semanas.map((s, i) => <span key={s.inicio} className={estilos.semana}>
      <i className={estilos.entrada} style={{ top: TOPO_DAS_ENTRADAS - alturas[i]!.entradas, height: alturas[i]!.entradas }} />
      <i className={estilos.saida} style={{ top: TOPO_DAS_SAIDAS, height: alturas[i]!.saidas }} />
    </span>)}
  </div>;
}

function Faixas({ m }: { m: Extract<Miniatura, { tipo: "faixas" }> }) {
  const preenchimento = preenchimentoDasFaixas(m.faixas);
  return <div className={`${estilos.quadro} ${estilos.faixas}`} data-grafico="faixas" role="img" aria-label={resumoDeAcessibilidade(m)}>
    {m.faixas.map((f, i) => {
      const total = f.aReceber + f.aPagar;
      const vencida = f.faixa !== "a_vencer";
      return <div key={f.faixa} className={estilos.faixa} data-vazia={total === 0 ? "true" : undefined} data-vencida={vencida ? "true" : undefined}>
        <strong>{valorCompacto(total)}</strong>
        <span className={estilos.coluna}><i style={{ height: `${(preenchimento[i] ?? 0) * 100}%` }} /></span>
        <small>{ROTULO_DA_FAIXA[f.faixa]}</small>
      </div>;
    })}
  </div>;
}

function Meses({ m, relatorioId }: { m: Extract<Miniatura, { tipo: "meses" }>; relatorioId: string }) {
  const pontos = pontosDaLinha(m.pontos);
  const rotulados = new Set(indicesDosRotulos(pontos.length));
  const entradas = pontos.map((p) => ({ x: p.x, y: p.entradas }));
  const saidas = pontos.map((p) => ({ x: p.x, y: p.saidas }));
  const caminhoDasEntradas = caminhoSuave(entradas);
  const ultimo = entradas[entradas.length - 1]!;
  return <div className={`${estilos.quadro} ${estilos.meses}`} data-grafico="meses" role="img" aria-label={resumoDeAcessibilidade(m)}>
    <svg viewBox="0 0 314 104" width="100%" height="104" fill="none" aria-hidden="true">
      <defs><linearGradient id={`${relatorioId}-area`} x1="0" y1="12" x2="0" y2="84" gradientUnits="userSpaceOnUse"><stop stopColor="#00af88" stopOpacity="0.3" /><stop offset="1" stopColor="#00af88" stopOpacity="0" /></linearGradient></defs>
      <path d={`${caminhoDasEntradas}L${ultimo.x} 84L${entradas[0]!.x} 84Z`} fill={`url(#${relatorioId}-area)`} />
      <path d={caminhoSuave(saidas)} stroke="#5e9f9e" strokeWidth={2} strokeLinecap="round" strokeDasharray="3 5" />
      <path d={caminhoDasEntradas} stroke="#007c5f" strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={ultimo.x} cy={ultimo.y} r={3.75} fill="#ffffff" stroke="#007c5f" strokeWidth={2.5} />
      {pontos.map((p, i) => rotulados.has(i) ? <text key={m.pontos[i]!.inicio} x={p.x} y={101} textAnchor="middle" fontSize={11} fill="#596e6e">{rotuloDoPonto(m.pontos[i]!.inicio, m.janela)}</text> : null)}
    </svg>
  </div>;
}

function Vazia() {
  return <div className={estilos.vazia} role="status" data-grafico="vazia"><ChartNoAxesColumn size={20} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>Sem movimento no período</span></div>;
}

/** O texto que um leitor de tela ouve no lugar do gráfico. */
function resumoDeAcessibilidade(m: Miniatura): string {
  switch (m.tipo) {
    case "barras": return `Entradas ${m.entradas ? valorDoCentro(m.totalDasEntradas) : "—"} e saídas ${m.saidas ? valorDoCentro(m.totalDasSaidas) : "—"}, por parte.`;
    case "anel": return `Divisão por modalidade: ${m.partes.map((p, i) => `${p.nome} ${percentuaisDoAnel(m.partes)[i]}%`).join(", ")}.`;
    case "ranking": return `Maiores: ${m.itens.map((i) => `${i.nome} ${Math.round(i.parte * 100)}%`).join(", ")}.`;
    case "semanas": return `Entradas e saídas das últimas ${m.semanas.length} semanas.`;
    case "faixas": return `Contas em aberto por faixa: ${m.faixas.map((f) => `${ROTULO_DA_FAIXA[f.faixa]} ${valorCompacto(f.aReceber + f.aPagar)}`).join(", ")}.`;
    case "meses": return `Entradas e saídas em ${m.pontos.length} ${m.pontos.length === 1 ? "janela" : "janelas"}, comparadas.`;
    case "vazia": return "Sem movimento no período.";
  }
}

/**
 * O gráfico da capa do card (Figma 07A), pela forma que a API mandou. Sem dados, o estado vazio.
 * O id do gradiente vem do relatório, e não do `useId`: este depende da posição na árvore do React e, ao recarregar, saía diferente
 * no servidor e no navegador (erro de hidratação).
 */
export function MiniaturaDoCard({ miniatura, relatorioId }: { miniatura: Miniatura; relatorioId: string }) {
  switch (miniatura.tipo) {
    case "barras": return <Barras m={miniatura} />;
    case "anel": return <Anel m={miniatura} />;
    case "ranking": return <Ranking m={miniatura} />;
    case "semanas": return <Semanas m={miniatura} />;
    case "faixas": return <Faixas m={miniatura} />;
    case "meses": return <Meses m={miniatura} relatorioId={relatorioId} />;
    case "vazia": return <Vazia />;
  }
}
