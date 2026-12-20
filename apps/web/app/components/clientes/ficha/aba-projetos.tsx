"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { Activity, ArrowRight, FolderKanban, House, Plus, SolarPanel } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { formatarNumero } from "../../../lib/format";
import { ROTULO_INSTALACAO_SOLAR, ROTULO_TELHADO_SOLAR } from "../../../lib/projetos-solares-lead";
import { NovoProjetoModal } from "./novo-projeto-modal";
import estilos from "./projetos-comum.module.css";
import { hrefDoNegocio, useDadosComerciais, type NegocioDoCliente, type ProjetoDoCliente } from "./projetos-dados";
import type { PropsDaAba } from "./tipos";

const ICONE = { size: 14, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function seloDoNegocio(negocio: NegocioDoCliente): { texto: string; tom: "verde" | "neutro" } {
  if (negocio.status === "won") return { texto: "Negócio ganho", tom: "verde" };
  if (negocio.status === "lost") return { texto: "Negócio perdido", tom: "neutro" };
  return { texto: negocio.etapa || "Em negociação", tom: "verde" };
}

function tituloDoProjeto(projeto: LeadSolarProject): string {
  const potencia = projeto.estimatedPowerKwp ? ` · ${formatarNumero(projeto.estimatedPowerKwp)} kWp` : "";
  return `${ROTULO_INSTALACAO_SOLAR[projeto.installationType]}${potencia}`;
}

function CartaoDoProjeto({ item }: { item: ProjetoDoCliente }) {
  const { projeto, negocio } = item;
  const selo = seloDoNegocio(negocio);
  const telhado = projeto.roofType ? ROTULO_TELHADO_SOLAR[projeto.roofType] : "Telhado a definir";
  const area = projeto.availableAreaM2 ? ` · ${formatarNumero(projeto.availableAreaM2)} m²` : "";
  const titulo = tituloDoProjeto(projeto);
  return <li className={estilos.cartao} aria-label={titulo}>
    <div className={estilos.cartaoTopo}>
      <span className={estilos.cartaoIcone} aria-hidden="true"><SolarPanel size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <span className={estilos.selo} data-tom={selo.tom}><span>{selo.texto}</span></span>
    </div>
    <div className={estilos.cartaoTexto}>
      <h3 className={estilos.cartaoNome}>{titulo}</h3>
      <p className={estilos.cartaoSub}>UC {projeto.consumerUnit} · {negocio.titulo}</p>
    </div>
    <hr className={estilos.divisor} />
    <div className={estilos.informacoes}>
      <div className={estilos.info}><House {...ICONE} /><span>{telhado}{area}</span></div>
      <div className={estilos.info}><Activity {...ICONE} /><span>Consumo {formatarNumero(projeto.averageConsumptionKwh)} kWh/mês</span></div>
    </div>
    <Link href={hrefDoNegocio(negocio)} className={estilos.verMais} aria-label={`Ver projeto ${titulo} no negócio ${negocio.titulo}`}>
      Ver projeto <ArrowRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
    </Link>
  </li>;
}

export function AbaProjetos({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const { dados, recarregar } = useDadosComerciais(cliente.id);
  const [novoAberto, setNovoAberto] = useState(false);
  const negociosAbertos = dados.estado === "pronto" ? dados.negocios.filter((negocio) => negocio.status === "open" && negocio.solar) : [];

  useEffect(() => {
    const semNegocio = dados.estado === "pronto" && negociosAbertos.length === 0;
    definirAcaoDoCabecalho({
      rotulo: "Novo projeto",
      icone: Plus,
      aoClicar: () => setNovoAberto(true),
      desabilitado: dados.estado !== "pronto" || semNegocio,
      motivo: semNegocio ? "O projeto nasce dentro de um negócio em aberto do processo Solar. Este cliente não tem um." : undefined,
    });
    return () => definirAcaoDoCabecalho(null);
  }, [dados.estado, definirAcaoDoCabecalho, negociosAbertos.length]);

  if (dados.estado === "carregando") {
    return <div className={estilos.aba} role="status" aria-label="Carregando projetos">
      <div className={`${estilos.esqueleto} ${estilos.esqueletoResumo}`} />
      <div className={estilos.lista}><div className={estilos.esqueleto} /><div className={estilos.esqueleto} /><div className={estilos.esqueleto} /></div>
    </div>;
  }

  if (dados.estado === "erro") {
    return <div className={estilos.aba}>
      <div className={estilos.aviso} role="alert"><span>{dados.mensagem}</span><button type="button" className={estilos.avisoAcao} onClick={recarregar}>Tentar novamente</button></div>
    </div>;
  }

  return <div className={estilos.aba}>
    {dados.falhas > 0 ? <div className={`${estilos.aviso} ${estilos.avisoNeutro}`} role="status"><span>Não foi possível carregar os projetos de {dados.falhas === 1 ? "um dos negócios" : "alguns negócios"}.</span><button type="button" className={estilos.avisoAcao} onClick={recarregar}>Tentar novamente</button></div> : null}
    <section className={estilos.secao} aria-labelledby="projetos-do-cliente">
      <h2 id="projetos-do-cliente" className={estilos.secaoTitulo}>Projetos do cliente</h2>
      {dados.projetos.length === 0 ? <div className={estilos.vazio}>
        <FolderKanban size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <strong>Nenhum projeto ainda</strong>
        <span>{dados.negocios.length === 0 ? "Os projetos nascem dentro de um negócio, e este cliente ainda não tem negócio." : negociosAbertos.length === 0 ? "Os negócios deste cliente não estão em aberto no processo Solar, onde os projetos são cadastrados." : "Os negócios deste cliente ainda não têm projeto cadastrado. Use Novo projeto para criar o primeiro."}</span>
      </div> : <ul className={estilos.lista}>{dados.projetos.map((item) => <CartaoDoProjeto key={item.projeto.id} item={item} />)}</ul>}
    </section>
    {novoAberto ? <NovoProjetoModal negocios={negociosAbertos} aoFechar={() => setNovoAberto(false)} aoCriado={() => { setNovoAberto(false); recarregar(); }} /> : null}
  </div>;
}
