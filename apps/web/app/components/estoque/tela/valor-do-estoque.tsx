import type { ValorDoEstoque as Valor } from "@plugga/shared";
import { ArrowDown, ArrowUp, PackagePlus } from "lucide-react";

import { diaCurto } from "../../../lib/compras";
import { qtd } from "../../../lib/estoque";
import { curvaDoValor } from "../../../lib/estoque-tela";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./valor-do-estoque.module.css";

const reais = (v: string | number) => dinheiro(Math.round(Number(v)));

/** "Valor em estoque" (Figma 03C): o número de hoje, o que entrou e saiu e a curva das 8 semanas. */
export function ValorDoEstoque({ valor }: { valor: Valor }) {
  const { pontos } = valor;
  const hoje = Number(pontos.at(-1)!.valor);
  const variacao = Math.round(hoje - Number(pontos[0]!.valor));
  const curva = curvaDoValor(pontos.map((p) => Number(p.valor)));
  const rotulo = (i: number) => (i === pontos.length - 1 ? "hoje" : diaCurto(pontos[i]!.dia));
  const marcado = valor.maiorEntrada ? pontos.findIndex((p) => p.dia >= valor.maiorEntrada!.dia) : -1;

  return <section className={estilos.cartao} aria-label="Valor em estoque">
    <div className={estilos.resumo}>
      <p><span>Valor em estoque</span><strong>{dinheiro(hoje)}</strong>
        {variacao === 0 ? null : <em data-sentido={variacao > 0 ? "mais" : "menos"}>{reais(Math.abs(variacao))} a {variacao > 0 ? "mais" : "menos"} em 8 semanas</em>}</p>
      <dl>
        <div><dt><ArrowDown size={14} {...ICONE} />Entrou</dt><dd>{reais(valor.entrou)}</dd></div>
        <div><dt><ArrowUp size={14} {...ICONE} />Saiu</dt><dd>{reais(valor.saiu)}</dd></div>
      </dl>
    </div>
    <div className={estilos.grafico} role="img" aria-label={`Valor em estoque nas últimas 8 semanas: ${pontos.map((p, i) => `${rotulo(i)} ${reais(p.valor)}`).join(", ")}`}>
      <div className={estilos.area}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="valor-do-estoque" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#00af88" stopOpacity="0.28" /><stop offset="1" stopColor="#00af88" stopOpacity="0" /></linearGradient></defs>
          {[25, 55, 85].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} className={estilos.grade} />)}
          <path d={`${curva.linha}L100 100L0 100Z`} fill="url(#valor-do-estoque)" />
          <path d={curva.linha} className={estilos.linha} />
        </svg>
        {curva.pontos.map((p, i) => <i key={i} data-hoje={i === curva.pontos.length - 1 ? "true" : undefined} style={{ left: `${p.x}%`, top: `${p.y}%` }} title={`${rotulo(i)}: ${reais(pontos[i]!.valor)}`} />)}
        {marcado > 0 ? <span className={estilos.marca} style={{ left: `clamp(0px, calc(${curva.pontos[marcado]!.x}% - 130px), calc(100% - 260px))` }}>
          <span><PackagePlus size={14} {...ICONE} /><span>Chegaram {qtd(valor.maiorEntrada!.quantidade, valor.maiorEntrada!.unidade)} · {valor.maiorEntrada!.nome}</span></span>
        </span> : null}
      </div>
      <ol aria-hidden="true">{pontos.map((p, i) => <li key={p.dia} style={{ left: `${curva.pontos[i]!.x}%` }} data-hoje={i === pontos.length - 1 ? "true" : undefined}>{rotulo(i)}</li>)}</ol>
    </div>
  </section>;
}
