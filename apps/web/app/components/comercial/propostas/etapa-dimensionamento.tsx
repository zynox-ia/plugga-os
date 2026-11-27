"use client";

import { RotateCcw, Zap } from "lucide-react";

import { formatarDecimal, INVERSORES_KW, type EntradasDaProposta, type ResultadoDaProposta } from "../../../lib/propostas-solar";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import { Button } from "../../ui";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { BlocoDePremissas } from "./bloco-premissas";
import { CampoNumerico } from "./campo-numerico";
import type { PropsDaEtapa } from "./etapa-lead";
import styles from "./nova-proposta.module.css";

/** 3. Dimensionamento: as premissas, editáveis, e o sistema que elas sugerem, também editável. */
export function EtapaDimensionamento({ r, mudar, entradas, resultado, erroDoKit }: PropsDaEtapa & { entradas: EntradasDaProposta; resultado: ResultadoDaProposta }) {
  const p = r.premissas;
  const { sugerido } = resultado;
  const sistemaEditado = r.modulos !== null || r.inversorKw !== null;
  const tamanhos = [...new Set([...INVERSORES_KW, entradas.kit.inversorKw].filter((kw) => kw > 0))].sort((a, b) => a - b);
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-premissas">
      <h3 id="etapa-premissas">Premissas</h3>
      <BlocoDePremissas premissas={p} aoMudar={(parcial) => mudar({ premissas: { ...p, ...parcial } })} {...(!(p.potenciaDoModuloWp > 0) ? { erroDoModulo: "Informe a potência do módulo (Wp)." } : erroDoKit?.campo === "potenciaDoModulo" ? { erroDoModulo: erroDoKit.mensagem } : {})} />
    </section>

    <section className={visao.secao} aria-labelledby="etapa-sistema">
      <h3 id="etapa-sistema">Sistema sugerido</h3>
      <dl className={`${visao.grade} ${styles.sugestao}`}>
        <div><dt>Potência sugerida</dt><dd>{formatarDecimal(sugerido.potenciaSugeridaKwp, 2)} kWp</dd></div>
        <div><dt>Módulos sugeridos</dt><dd>{sugerido.modulos} × {p.potenciaDoModuloWp} Wp</dd></div>
        <div><dt>Potência instalada</dt><dd>{formatarDecimal(sugerido.potenciaKwp, 2)} kWp</dd></div>
        <div><dt>Inversor sugerido</dt><dd>{sugerido.inversorKw} kW</dd></div>
      </dl>
      <p className={styles.conta}><Zap size={13} aria-hidden="true" />
        {formatarDecimal(resultado.consumoMedioKwh, 0)} kWh ÷ ({formatarDecimal(p.irradiacao, 2)} × 30 × {formatarDecimal(1 - p.perdas, 2)}) = {formatarDecimal(sugerido.potenciaSugeridaKwp, 2)} kWp
      </p>
    </section>

    <section className={visao.secao} aria-labelledby="etapa-ajuste">
      <h3 id="etapa-ajuste">Sistema da proposta</h3>
      <div className={styles.campos}>
        <div data-campo="modulos"><CampoNumerico label="Módulos" sufixo="un" max={100_000} valor={entradas.kit.modulos} aoMudar={(modulos) => mudar({ modulos: Math.round(modulos) })}
          {...(erroDoKit?.campo === "modulos" ? { erro: erroDoKit.mensagem } : {})} /></div>
        <div data-campo="inversorKw"><CampoDeMenu label="Inversor" icon={<Zap />} options={tamanhos.map((kw) => ({ value: String(kw), label: `${kw} kW`, icon: <Zap /> }))} value={String(entradas.kit.inversorKw)} onChange={(kw) => mudar({ inversorKw: Number(kw) })}
          {...(erroDoKit && erroDoKit.campo !== "modulos" ? { error: erroDoKit.mensagem } : {})} /></div>
      </div>
      <div className={styles.resumoDoSistema}>
        <span>Potência instalada <strong>{formatarDecimal(resultado.potenciaKwp, 2)} kWp</strong></span>
        <span>Geração por ano <strong>{formatarDecimal(resultado.geracaoAnualKwh, 0)} kWh</strong></span>
        {sistemaEditado ? <Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={() => mudar({ modulos: null, inversorKw: null, ajustes: {} })}>Voltar à sugestão</Button> : null}
      </div>
    </section>
  </div>;
}
