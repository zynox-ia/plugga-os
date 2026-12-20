"use client";

import type { LeadProposal } from "@plugga/shared";
import { Banknote, Calendar, ClipboardList, Clock, Eye, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { formatarBRL, formatarData } from "../../../lib/format";
import { codigoProposta, dataDaProposta } from "../../../lib/propostas-lead";
import estilos from "./projetos-comum.module.css";
import { hrefDoNegocio, useDadosComerciais, type PropostaDoCliente } from "./projetos-dados";
import estilosAba from "./propostas-aba.module.css";
import { ExcluirPropostaPopup } from "./propostas-excluir-popup";
import type { PropsDaAba } from "./tipos";

const ICONE = { size: 14, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const ICONE_ACAO = { size: 16, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const SITUACAO: Record<LeadProposal["status"], { texto: string; tom: "verde" | "neutro" }> = {
  generated: { texto: "Gerada", tom: "verde" },
  draft: { texto: "Rascunho", tom: "neutro" },
};

const valor = (proposta: LeadProposal): number => Number(proposta.content.amount || 0);

/** `R$ 398.000` (sem centavos quando redondo), como no resumo do Figma. */
function valorCompacto(numero: number): string {
  return numero.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** `R$ 186,4 mil` (barras do gráfico). */
function valorEmMil(numero: number): string {
  if (numero < 1000) return valorCompacto(numero);
  return `R$ ${(numero / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })} mil`;
}

function linkDoPdf(item: PropostaDoCliente) {
  return `/api/leads/${item.negocio.id}/propostas/${item.proposta.id}/preview`;
}

function CartaoDaProposta({ item, aoExcluir }: { item: PropostaDoCliente; aoExcluir: () => void }) {
  const { proposta, negocio } = item;
  const codigo = codigoProposta(proposta);
  const situacao = SITUACAO[proposta.status];
  const temPdf = proposta.status === "generated" && !!proposta.document;
  return <li className={estilos.cartao} aria-label={`${codigo} · ${proposta.content.title}`}>
    <div className={estilos.cartaoTopo}>
      <span className={estilos.cartaoIcone} aria-hidden="true"><ClipboardList size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <span className={estilos.selo} data-tom={situacao.tom}><span>{situacao.texto}</span></span>
    </div>
    <div className={estilos.cartaoTexto}>
      <h3 className={estilos.cartaoNome}>{codigo}</h3>
      <p className={estilos.cartaoSub}>{proposta.content.title}</p>
    </div>
    <p className={estilosAba.valorDoCartao}>{proposta.content.amount ? formatarBRL(proposta.content.amount) : "Valor a definir"}</p>
    <hr className={estilos.divisor} />
    <div className={estilosAba.rodape}>
      <div className={estilos.informacoes}>
        <div className={estilos.info}><Calendar {...ICONE} /><span>Criada em {formatarData(proposta.createdAt)}</span></div>
        <div className={estilos.info}><Clock {...ICONE} /><span>Válida até {dataDaProposta(proposta.content.validUntil)}</span></div>
      </div>
      <div className={estilosAba.acoes}>
        {temPdf
          ? <a className={estilosAba.acao} href={linkDoPdf(item)} target="_blank" rel="noopener noreferrer" aria-label={`Ver ${codigo}`} title="Ver proposta (PDF)"><Eye {...ICONE_ACAO} /></a>
          : <span className={estilosAba.acao} role="img" aria-disabled="true" aria-label={`Ver ${codigo} (o PDF ainda não foi gerado)`} title="O PDF ainda não foi gerado"><Eye {...ICONE_ACAO} /></span>}
        <Link className={estilosAba.acao} href={hrefDoNegocio(negocio)} aria-label={`Editar ${codigo} no negócio ${negocio.titulo}`} title="Editar no negócio"><Pencil {...ICONE_ACAO} /></Link>
        <button type="button" className={`${estilosAba.acao} ${estilosAba.acaoPerigo}`} aria-label={`Excluir ${codigo}`} title="Excluir" onClick={aoExcluir}><Trash2 {...ICONE_ACAO} /></button>
      </div>
    </div>
  </li>;
}

function ResumoDeValor({ propostas }: { propostas: PropostaDoCliente[] }) {
  const total = propostas.reduce((soma, { proposta }) => soma + valor(proposta), 0);
  const geradas = propostas.filter(({ proposta }) => proposta.status === "generated").length;
  const maior = Math.max(...propostas.map(({ proposta }) => valor(proposta)), 0);
  const barras = propostas.slice(0, 6);
  return <section className={estilos.resumo} aria-label="Valor proposto">
    <div className={estilos.resumoTexto}>
      <div className={estilos.titulo}>
        <span className={estilos.tituloIcone} aria-hidden="true"><Banknote size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <h2 className={estilos.tituloTexto}>Valor proposto</h2>
      </div>
      <span className={estilos.numero}>{valorCompacto(total)}</span>
      <div className={estilos.dados}>
        <div className={estilos.info}><ClipboardList {...ICONE} /><span>{propostas.length} {propostas.length === 1 ? "proposta" : "propostas"} · {geradas} {geradas === 1 ? "gerada" : "geradas"}</span></div>
      </div>
    </div>
    <div className={estilos.grafico}>
      <div className={estilos.graficoCabecalho}>
        <h3 className={estilos.graficoTitulo}>Valor por proposta</h3>
        <div className={estilosAba.legenda}>
          <span className={estilosAba.legendaItem}>Gerada</span>
          <span className={estilosAba.legendaItem} data-tom="neutro">Rascunho</span>
        </div>
      </div>
      <ul className={estilosAba.barras} aria-label="Valor de cada proposta">
        {barras.map(({ proposta }) => {
          const numero = valor(proposta);
          return <li key={proposta.id} className={estilosAba.barra}>
            <span className={estilosAba.barraCodigo}>{codigoProposta(proposta)}</span>
            <span className={estilosAba.barraTrilho}>
              <span className={estilosAba.barraPreenchida} data-tom={proposta.status === "draft" ? "neutro" : undefined} style={{ "--parte": maior > 0 ? numero / maior : 0 } as React.CSSProperties} />
              <span className={estilosAba.barraValor}>{valorEmMil(numero)}</span>
            </span>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}

export function AbaPropostas({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const { dados, recarregar } = useDadosComerciais(cliente.id);
  const [excluindo, setExcluindo] = useState<PropostaDoCliente | null>(null);

  // A proposta nasce dentro de um negócio e a API não cria proposta por cliente: o botão aparece, desabilitado.
  useEffect(() => {
    definirAcaoDoCabecalho({ rotulo: "Nova proposta", icone: Plus, aoClicar: () => undefined, desabilitado: true, motivo: "A proposta é criada dentro de um negócio, no Pipelines." });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho]);

  if (dados.estado === "carregando") {
    return <div className={estilos.aba} role="status" aria-label="Carregando propostas">
      <div className={`${estilos.esqueleto} ${estilos.esqueletoResumo}`} />
      <div className={estilos.lista}><div className={estilos.esqueleto} /><div className={estilos.esqueleto} /><div className={estilos.esqueleto} /></div>
    </div>;
  }

  if (dados.estado === "erro") {
    return <div className={estilos.aba}>
      <div className={estilos.aviso} role="alert"><span>{dados.mensagem}</span><button type="button" className={estilos.avisoAcao} onClick={recarregar}>Tentar novamente</button></div>
    </div>;
  }

  const { propostas, negocios, falhas } = dados;
  return <div className={estilos.aba}>
    {falhas > 0 ? <div className={`${estilos.aviso} ${estilos.avisoNeutro}`} role="status"><span>Não foi possível carregar as propostas de {falhas === 1 ? "um dos negócios" : "alguns negócios"}.</span><button type="button" className={estilos.avisoAcao} onClick={recarregar}>Tentar novamente</button></div> : null}
    {propostas.length > 0 ? <ResumoDeValor propostas={propostas} /> : null}
    <section className={estilos.secao} aria-labelledby="propostas-enviadas">
      <h2 id="propostas-enviadas" className={estilos.secaoTitulo}>Propostas enviadas</h2>
      {propostas.length === 0 ? <div className={estilos.vazio}>
        <FileText size={28} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        <strong>Nenhuma proposta ainda</strong>
        <span>{negocios.length === 0 ? "As propostas nascem dentro de um negócio, e este cliente ainda não tem negócio." : "Os negócios deste cliente ainda não têm proposta. Elas são criadas dentro do negócio."}</span>
      </div> : <ul className={estilos.lista}>{propostas.map((item) => <CartaoDaProposta key={item.proposta.id} item={item} aoExcluir={() => setExcluindo(item)} />)}</ul>}
    </section>
    {excluindo ? <ExcluirPropostaPopup
      codigo={codigoProposta(excluindo.proposta)}
      descricao={excluindo.proposta.content.title}
      detalhe={`${excluindo.proposta.content.amount ? formatarBRL(excluindo.proposta.content.amount) : "Valor a definir"} · ${SITUACAO[excluindo.proposta.status].texto}`}
      semExclusao
      aoExcluir={() => setExcluindo(null)}
      aoFechar={() => setExcluindo(null)} /> : null}
  </div>;
}
