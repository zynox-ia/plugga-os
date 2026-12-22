"use client";

import type { ProjetoDoCentro } from "@plugga/shared";
import { ArrowDown, ArrowUp, Calendar } from "lucide-react";

import estilos from "./aba-visao-geral.module.css";
import { anelDoOrcamento, diaLegivel, paraCentavos, partesDoResultado, proximosVencimentos, reais, type AnelDoOrcamento, type Vencimento } from "./detalhes-do-projeto";
import { RiscosEmBarras } from "./riscos-em-barras";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const COR_DO_GASTO = "#91cac9";
const COR_DA_SOBRA = "#00af88";
const COR_DA_FALTA = "#b42318";

/**
 * Visão geral (Figma 06E): o resultado de hoje com o previsto no fim e a balança do gasto contra o recebido em riscos, o anel do
 * orçamento ("Já saiu", "A pagar" e "Livre" ou "Acima") e, embaixo, os próximos vencimentos a receber e a pagar.
 */
export function AbaVisaoGeral({ projeto: p, hoje, aoVerTodos }: { projeto: ProjetoDoCentro; hoje: string; aoVerTodos: (aba: "entradas" | "saidas") => void }) {
  const r = p.resumo;
  const resultado = paraCentavos(r.resultado);
  const gasto = paraCentavos(r.gasto);
  const recebido = paraCentavos(r.recebido);
  const partes = partesDoResultado(gasto, recebido);
  const anel = anelDoOrcamento(p);
  const aReceber = proximosVencimentos(p.entradas, 4);
  const aPagar = proximosVencimentos(p.saidas, 4);

  return <div className={estilos.aba}>
    <div className={estilos.resumo}>
      <section className={estilos.resultado} aria-label="Resultado do projeto">
        <div className={estilos.topo}>
          <div className={estilos.hoje}>
            <span>Resultado hoje</span>
            <strong data-negativo={resultado < 0 ? "true" : undefined}>{reais(resultado)}</strong>
          </div>
          <div className={estilos.previsto}>
            <span>Previsto no fim</span>
            <strong>{reais(paraCentavos(r.resultadoPrevisto))}</strong>
          </div>
        </div>
        <div className={estilos.balanca}>
          <div className={estilos.valores}>
            <span><span>Gasto</span> <b>{reais(gasto)}</b></span>
            <span><span>Recebido</span> <b>{reais(recebido)}</b></span>
          </div>
          <RiscosEmBarras rotulo={`Gasto ${reais(gasto)} e recebido ${reais(recebido)}`}
            partes={[{ valor: partes.gasto, cor: COR_DO_GASTO }, { valor: partes.sobra, cor: COR_DA_SOBRA }, { valor: partes.falta, cor: COR_DA_FALTA }]} />
        </div>
      </section>
      <Orcamento anel={anel} gasto={gasto} aPagar={paraCentavos(r.aPagar)} />
    </div>
    <div className={estilos.abertas}>
      <ListaEmAberto lado="entrada" total={paraCentavos(r.aReceber)} itens={aReceber.itens} quantos={aReceber.total} hoje={hoje} aoVerTodos={() => aoVerTodos("entradas")} />
      <ListaEmAberto lado="saida" total={paraCentavos(r.aPagar)} itens={aPagar.itens} quantos={aPagar.total} hoje={hoje} aoVerTodos={() => aoVerTodos("saidas")} />
    </div>
  </div>;
}

function Orcamento({ anel, gasto, aPagar }: { anel: AnelDoOrcamento | null; gasto: number; aPagar: number }) {
  const linhas = <>
    <p><span>Já saiu</span><b>{reais(gasto)}</b></p>
    <p><span>A pagar</span><b>{reais(aPagar)}</b></p>
  </>;
  if (!anel) {
    return <section className={`${estilos.orcamento} ${estilos.semOrcamento}`} aria-label="Orçamento do projeto">
      <div className={estilos.texto}><strong>Sem orçamento definido</strong>{linhas}</div>
    </section>;
  }
  const r = 49;
  return <section className={estilos.orcamento} data-estourou={anel.estourou ? "true" : undefined} aria-label="Orçamento do projeto">
    <div className={estilos.anel} role="img" aria-label={`Orçamento ${anel.percentual}% consumido`}>
      <svg viewBox="0 0 112 112" aria-hidden="true">
        <circle className={estilos.trilho} cx="56" cy="56" r={r} pathLength="100" />
        {anel.saiu + anel.aPagar > 0 ? <circle className={estilos.fatiaAPagar} cx="56" cy="56" r={r} pathLength="100" strokeDasharray={`${anel.saiu + anel.aPagar} 100`} /> : null}
        {anel.saiu > 0 ? <circle className={estilos.fatiaSaiu} cx="56" cy="56" r={r} pathLength="100" strokeDasharray={`${anel.saiu} 100`} /> : null}
      </svg>
      <strong aria-hidden="true">{anel.percentual}%</strong>
    </div>
    <div className={estilos.texto}>
      <strong>Orçamento de {reais(anel.orcamento)}</strong>
      {linhas}
      {anel.estourou
        ? <p className={estilos.acima}><span>Acima</span><b>{reais(anel.acima)}</b></p>
        : <p><span>Livre</span><b>{reais(anel.livre)}</b></p>}
    </div>
  </section>;
}

function ListaEmAberto({ lado, total, itens, quantos, hoje, aoVerTodos }: { lado: "entrada" | "saida"; total: number; itens: Vencimento[]; quantos: number; hoje: string; aoVerTodos: () => void }) {
  const entrada = lado === "entrada";
  const Icone = entrada ? ArrowDown : ArrowUp;
  const titulo = entrada ? "A receber" : "A pagar";
  return <section className={estilos.lista} aria-label={titulo}>
    <div className={estilos.tituloDaLista}>
      <span className={estilos.marca} data-lado={lado} aria-hidden="true"><Icone size={16} {...ICONE} /></span>
      <h3>{titulo}</h3>
      <strong>{reais(total)}</strong>
    </div>
    {itens.length === 0
      ? <p className={estilos.nada}>{entrada ? "Nada a receber." : "Nada a pagar."}</p>
      : <ul>{itens.map((v) => <li key={v.id}>
        <span className={estilos.nome}>
          <strong title={v.descricao}>{v.descricao}</strong>
          <small data-atrasada={v.vencimento < hoje ? "true" : undefined}><Calendar size={12} {...ICONE} />{diaLegivel(v.vencimento)}</small>
        </span>
        <b>{reais(v.valor)}</b>
      </li>)}</ul>}
    {quantos > itens.length ? <button type="button" className={estilos.verTodas} onClick={aoVerTodos}>Ver todas ({quantos})</button> : null}
  </section>;
}
