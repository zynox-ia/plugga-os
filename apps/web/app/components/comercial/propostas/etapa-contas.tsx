"use client";

import { Home, MapPin, Plus, Split } from "lucide-react";

import { TIPOS_DE_TELHADO } from "../../../lib/propostas";
import { distribuirCreditos, ROTULO_DA_INSTALACAO, tiposDeInstalacao, validarContas } from "../../../lib/propostas-contas";
import { aoEscolherCidade, contaDaCidade, trocarTipoDeInstalacao } from "../../../lib/propostas-rascunho";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import { Button } from "../../ui";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { ContaDeEnergiaForm } from "./conta-de-energia";
import type { PropsDaEtapa } from "./etapa-lead";
import styles from "./contas.module.css";

/** 2. Contas de energia: a instalação (cidade, tipo, telhado) e uma ou várias contas, com o crédito dividido entre elas. */
export function EtapaContas({ r, trocar, mudar, cidades, tentou }: PropsDaEtapa) {
  const erro = validarContas(r.contas);
  const creditos = r.contas.reduce((s, c) => s + c.creditoPct, 0);
  const comCredito = (contas: typeof r.contas) => { const partes = distribuirCreditos(contas.length); return contas.map((c, i) => ({ ...c, creditoPct: partes[i] ?? 0 })); };
  const cidade = cidades.find((c) => c.id === r.cidadeId);
  function adicionar() {
    const nova = contaDaCidade(`conta-${r.contas.length + 1}-${Date.now().toString(36)}`, `Conta ${r.contas.length + 1}`, cidade);
    mudar({ contas: comCredito([...r.contas, nova]) });
  }
  return <div className={visao.resumo}>
    <section className={visao.secao} aria-labelledby="etapa-instalacao">
      <h3 id="etapa-instalacao">Instalação</h3>
      <div className={styles.instalacao}>
        <div data-campo="cidadeId"><CampoDeMenu label="Cidade" required options={cidades.map((c) => ({ value: c.id, label: `${c.nome}/${c.uf}`, icon: <MapPin /> }))} value={r.cidadeId || undefined} icon={<MapPin />}
          placeholder="Selecione a cidade" sempreComBusca dicaDaBusca="Buscar cidade…" {...(tentou && !r.cidadeId ? { error: "Escolha a cidade." } : {})}
          onChange={(id) => { const escolhida = cidades.find((c) => c.id === id); if (escolhida) trocar(aoEscolherCidade(r, escolhida)); }} /></div>
        <CampoDeMenu label="Tipo de instalação" options={tiposDeInstalacao.map((t) => ({ value: t, label: ROTULO_DA_INSTALACAO[t], icon: <Home /> }))} value={r.tipoDeInstalacao} icon={<Home />}
          onChange={(tipo) => trocar(trocarTipoDeInstalacao(r, tipo as typeof r.tipoDeInstalacao))} />
        <CampoDeMenu label="Telhado ou estrutura" options={TIPOS_DE_TELHADO.map((t) => ({ value: t, label: t, icon: <Home /> }))} value={r.tipoDeTelhado || undefined} icon={<Home />} placeholder="Selecione o tipo" onChange={(tipoDeTelhado) => mudar({ tipoDeTelhado })} />
      </div>
    </section>

    <section className={visao.secao} aria-labelledby="etapa-contas">
      <h3 id="etapa-contas">Contas de energia</h3>
      <div className={styles.lista}>
        {r.contas.map((c, i) => <ContaDeEnergiaForm key={c.id} conta={c} indice={i} podeRemover={r.contas.length > 1} tentou={tentou}
          aoMudar={(nova) => mudar({ contas: r.contas.map((x) => (x.id === c.id ? nova : x)) })} aoRemover={() => mudar({ contas: comCredito(r.contas.filter((x) => x.id !== c.id)) })} />)}
      </div>
      <div className={styles.rodape} data-campo="creditos">
        <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={adicionar}>Adicionar conta</Button>
        {r.contas.length > 1 ? <Button variant="secondary" size="sm" icon={<Split size={14} />} onClick={() => mudar({ contas: comCredito(r.contas) })}>Distribuir o crédito por igual</Button> : null}
        {r.contas.length > 1 ? <span className={`${styles.credito} ${erro?.campo === "creditos" ? styles.creditoErro : ""}`} role={erro?.campo === "creditos" ? "alert" : undefined}>Crédito distribuído: {creditos}%</span> : null}
      </div>
      {erro && (erro.campo === "contas" || (tentou && erro.campo === "creditos")) ? <p className="ui-field-error" role="alert">Erro: {erro.mensagem}</p> : null}
    </section>
  </div>;
}
