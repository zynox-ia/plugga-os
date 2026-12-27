"use client";

import type { DesempenhoDoFornecedor, Fornecedor } from "@plugga/shared";
import { Building2, IdCard, Mail, MapPin, Package, Phone, User, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cepFormatado, documentoFormatado, ruaDoFornecedor, telefoneFormatado } from "../../../lib/fornecedores";
import { barrasDoAno, textoDoPrazo } from "../../../lib/fornecedores-tela";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./janela-detalhes.module.css";

const RAIO = 38;
const VOLTA = 2 * Math.PI * RAIO;

function Anel({ percentual }: { percentual: number }) {
  return <span className={estilos.anel}>
    <svg viewBox="0 0 86 86" aria-hidden="true">
      <circle cx="43" cy="43" r={RAIO} />
      {percentual > 0 ? <circle cx="43" cy="43" r={RAIO} strokeDasharray={`${(percentual / 100) * VOLTA} ${VOLTA}`} /> : null}
    </svg>
    <b>{Math.round(percentual)}%</b>
  </span>;
}

function Linha({ icone: Icone, rotulo, children }: { icone: LucideIcon; rotulo: string; children: ReactNode }) {
  return <div>
    <dt><Icone size={16} {...ICONE} />{rotulo}</dt>
    <dd>{children || <span className={estilos.ausente}>Não informado</span>}</dd>
  </div>;
}

/** Visão geral (Figma 02G): o ano mês a mês, as vitórias, o prazo, o contato e a empresa. */
export function AbaVisaoGeral({ fornecedor: f, desempenho: d, ano }: { fornecedor: Fornecedor; desempenho: DesempenhoDoFornecedor | null; ano: string }) {
  const barras = d ? barrasDoAno(d.compradoPorMes) : [];
  const prazo = d ? textoDoPrazo(d.prazoMedioDeEntregaDias, true) : null;
  const endereco = [ruaDoFornecedor(f), f.bairro, [f.cidade, f.uf].filter(Boolean).join(", "), cepFormatado(f.cep)].filter(Boolean).join(" · ");
  const digitos = f.documento?.length === 11 ? "CPF" : "CNPJ";

  return <>
    {d ? <div className={estilos.numeros}>
      <section className={`${estilos.cartao} ${estilos.ano}`} aria-label={`Comprado em ${ano}`}>
        <div>
          <p className={estilos.apoio}>Comprado em {ano}</p>
          {d.compradoNoAno === null ? <span className={estilos.semDado}>Nenhuma compra concluída em {ano}.</span> : <strong className={estilos.grande}>{dinheiro(d.compradoNoAno)}</strong>}
        </div>
        {d.compradoNoAno === null ? null : <ul className={estilos.barras}>
          {barras.map((b) => <li key={b.mes} data-destaque={b.destaque ? "true" : undefined} title={b.valor === null ? undefined : `${b.mes}: ${dinheiro(b.valor)}`}>
            <span>{b.altura ? <i style={{ height: `${b.altura}%` }} /> : null}</span>
            <small aria-hidden="true"><span>{b.mes}</span><span>{b.mes[0]}</span></small>
            <span className="sr-only">{b.mes}: {b.valor === null ? "sem compra" : dinheiro(b.valor)}</span>
          </li>)}
        </ul>}
      </section>

      <div className={estilos.lateral}>
        <section className={`${estilos.cartao} ${estilos.vitorias}`} aria-label="Vitórias">
          {d.percentualDeVitorias === null ? <p className={estilos.apoio}>Nenhuma cotação enviada ainda.</p> : <>
            <Anel percentual={d.percentualDeVitorias} />
            <div><strong>Venceu {d.vitorias} de {d.cotacoes}</strong><p className={estilos.apoio}>cotações enviadas</p></div>
          </>}
        </section>
        <section className={`${estilos.cartao} ${estilos.entrega}`} aria-label="Entrega">
          <span aria-hidden="true"><Package size={19} {...ICONE} /></span>
          <div><strong>{prazo ?? "Sem prazo informado"}</strong><p className={estilos.apoio}>prazo médio de entrega</p></div>
        </section>
      </div>
    </div> : <p role="status" className={estilos.apoio}>Não foi possível carregar os números agora. O cadastro abaixo está completo.</p>}

    <div className={estilos.duas}>
      <section className={`${estilos.cartao} ${estilos.ficha}`} aria-label="Contato">
        <h3>Contato</h3>
        <dl>
          <Linha icone={User} rotulo="Nome">{f.contatoNome}</Linha>
          <Linha icone={Phone} rotulo="Telefone">{telefoneFormatado(f.telefone)}</Linha>
          <Linha icone={Mail} rotulo="E-mail">{f.email}</Linha>
        </dl>
      </section>
      <section className={`${estilos.cartao} ${estilos.ficha}`} aria-label="Empresa">
        <h3>Empresa</h3>
        <dl>
          <Linha icone={IdCard} rotulo={digitos}>{documentoFormatado(f.documento)}</Linha>
          <Linha icone={Building2} rotulo="Razão social">{f.nome}</Linha>
          <Linha icone={MapPin} rotulo="Endereço">{endereco}</Linha>
        </dl>
      </section>
    </div>

    {f.observacoes ? <section className={estilos.cartao} aria-label="Observação">
      <h3>Observação</h3>
      <p className={estilos.observacao}>{f.observacoes}</p>
    </section> : null}
  </>;
}
