"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { ArrowRight, Calendar, FolderKanban, MapPin, Plus, SolarPanel, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { formatarNumero } from "../../../lib/format";
import { ROTULO_INSTALACAO_SOLAR, ROTULO_TELHADO_SOLAR } from "../../../lib/projetos-solares-lead";
import { NovoProjetoModal } from "./novo-projeto-modal";
import { GraficoDeGeracao } from "./projetos-grafico";
import estilos from "./projetos-comum.module.css";
import { hrefDoNegocio, useDadosComerciais, type ProjetoDoCliente } from "./projetos-dados";
import type { PropsDaAba } from "./tipos";
import { permissoesNoCrm } from "../../../lib/negocios";
import { useSessionUser } from "../../../lib/use-session-user";

const ICONE = { size: 14, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const RAIO_DO_ANEL = 25.5;
const VOLTA = 2 * Math.PI * RAIO_DO_ANEL;

/**
 * Anel de progresso do projeto (Figma "Anel · 60%", 56×56, traço de 5). A API ainda não traz o andamento do projeto:
 * sem `percentual` o anel mostra só o trilho e "—".
 */
function AnelDeProgresso({ percentual }: { percentual?: number }) {
  return <span className={estilos.anel} role="img" aria-label={percentual === undefined ? "Andamento não informado" : `${percentual}% concluído`}>
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r={RAIO_DO_ANEL} fill="none" stroke="#e3eceb" strokeWidth="5" />
      {percentual ? <circle cx="28" cy="28" r={RAIO_DO_ANEL} fill="none" stroke="#007c5f" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(VOLTA * percentual) / 100} ${VOLTA}`} transform="rotate(-90 28 28)" /> : null}
    </svg>
    <span>{percentual === undefined ? "—" : `${percentual}%`}</span>
  </span>;
}

function tituloDoProjeto(projeto: LeadSolarProject): string {
  const potencia = projeto.estimatedPowerKwp ? ` · ${formatarNumero(projeto.estimatedPowerKwp)} kWp` : "";
  return `${ROTULO_INSTALACAO_SOLAR[projeto.installationType]}${potencia}`;
}

/** Cartão "Projeto · …" (Figma 330:328341). Código, fase, situação, andamento e início ainda não existem na API: aparecem como "—". */
function CartaoDoProjeto({ item }: { item: ProjetoDoCliente }) {
  const { projeto, negocio } = item;
  const titulo = tituloDoProjeto(projeto);
  const local = projeto.roofType ? ROTULO_TELHADO_SOLAR[projeto.roofType] : "—";
  return <li className={estilos.cartao} aria-label={titulo}>
    <div className={estilos.cartaoTopo}>
      <AnelDeProgresso />
      <span className={estilos.selo} data-tom="neutro"><span>—</span></span>
    </div>
    <div className={estilos.cartaoTexto}>
      <h3 className={estilos.cartaoNome}>{titulo}</h3>
      <p className={estilos.cartaoSub}>PRJ-— · —</p>
    </div>
    <hr className={estilos.divisor} />
    <div className={estilos.informacoes}>
      <div className={estilos.info}><MapPin {...ICONE} /><span>{local}</span></div>
      <div className={estilos.info}><Calendar {...ICONE} /><span>Início —</span></div>
    </div>
    <Link href={hrefDoNegocio(negocio)} className={estilos.verMais} aria-label={`Ver projeto ${titulo} no negócio ${negocio.titulo}`}>
      Ver projeto <ArrowRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
    </Link>
  </li>;
}

/** Cartão "Geração estimada" (Figma 330:328274). Geração, kWp instalados e kWp em proposta não vêm da API ainda: "—". */
function ResumoDeGeracao({ projetos }: { projetos: ProjetoDoCliente[] }) {
  return <section className={estilos.resumo} aria-label="Geração estimada">
    <div className={estilos.resumoTexto}>
      <div className={estilos.titulo}>
        <span className={estilos.tituloIcone} aria-hidden="true"><Zap size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <h2 className={estilos.tituloTexto}>Geração estimada</h2>
      </div>
      <div className={estilos.valor}><span className={estilos.numero}>—</span><span className={estilos.unidade}>kWh/mês</span></div>
      <div className={estilos.dados}>
        <div className={estilos.info}><SolarPanel {...ICONE} /><span>— kWp instalados · {projetos.length} {projetos.length === 1 ? "projeto" : "projetos"}</span></div>
        <span className={estilos.selo} data-tom="aviso"><span>— kWp em proposta</span></span>
      </div>
    </div>
    <div className={estilos.grafico}>
      <div className={estilos.graficoCabecalho}>
        <h3 className={estilos.graficoTitulo}>Geração mensal estimada · {new Date().getFullYear()}</h3>
        <span className={estilos.legendaMes}>Mês atual</span>
      </div>
      <GraficoDeGeracao />
    </div>
  </section>;
}

export function AbaProjetos({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const { dados, recarregar } = useDadosComerciais(cliente.id);
  const [novoAberto, setNovoAberto] = useState(false);
  const { usuario } = useSessionUser();
  const podeGravar = permissoesNoCrm(usuario?.acesso, "crm.pipelines").editar;
  const negociosAbertos = dados.estado === "pronto" ? dados.negocios.filter((negocio) => negocio.status === "open") : [];

  // Sempre habilitado, como no Figma: sem negócio em aberto o modal explica o motivo ao criar.
  useEffect(() => {
    if (!podeGravar) return;
    definirAcaoDoCabecalho({ rotulo: "Novo projeto", icone: Plus, aoClicar: () => setNovoAberto(true) });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho, podeGravar]);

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
    <ResumoDeGeracao projetos={dados.projetos} />
    <section className={estilos.secao} aria-labelledby="projetos-do-cliente">
      <h2 id="projetos-do-cliente" className={estilos.secaoTitulo}>Projetos do cliente</h2>
      {dados.projetos.length === 0 ? <div className={estilos.vazio}>
        <FolderKanban size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <strong>Nenhum projeto ainda</strong>
        <span>Os projetos nascem dentro de um negócio.</span>
      </div> : <ul className={estilos.lista}>{dados.projetos.map((item) => <CartaoDoProjeto key={item.projeto.id} item={item} />)}</ul>}
    </section>
    {novoAberto ? <NovoProjetoModal negocios={negociosAbertos} aoFechar={() => setNovoAberto(false)} aoCriado={() => { setNovoAberto(false); recarregar(); }} /> : null}
  </div>;
}
