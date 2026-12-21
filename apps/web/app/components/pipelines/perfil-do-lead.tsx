"use client";

import { formatarCep, somenteDigitos, telefoneNacional, ufs, type LeadProfile } from "@plugga/shared";
import { Building2, Flag, Globe, Hash, House, IdCard, Mail, MapPin, MessageSquare, Phone, Target, UserRound, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { telefoneFormatado } from "../../lib/clientes";
import { mapaDoEndereco, mascaraCep, mascaraTelefone, normalizarSite, urlSiteSeguro } from "../../lib/perfil-lead";
import { WhatsAppIcon } from "../ui/whatsapp-icon";
import { AreaDeTexto, CampoDaFicha, CaixaDeTexto, SeletorDaFicha, useIdsDosCampos } from "./campos-da-ficha";
import type { PropsEdicaoLead } from "./ficha-do-lead";
import estilos from "./ficha-perfil.module.css";
import { opcoesDeSegmento, SEGMENTO_NAO_INFORMADO, useSegmentosDoLead } from "./segmentos-do-lead";

/** Glifo do WhatsApp no tamanho do ícone do campo (Figma usa o logotipo no Celular / WhatsApp). */
const IconeWhatsApp = (({ size = 20 }: { size?: number }) => <span style={{ display: "inline-grid", placeItems: "center", width: size, height: size }}><WhatsAppIcon /></span>) as unknown as LucideIcon;

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function Dado({ rotulo, valor, children, className = "" }: { rotulo: string; valor?: string | null; children?: ReactNode; className?: string }) {
  return <div className={`${estilos.dado} ${className}`}><dt>{rotulo}</dt><dd>{valor || children || <span className={estilos.ausente}>Não informado</span>}</dd></div>;
}

/** Mapa do endereço (Figma "Mapa" 208:50901): mapa real do Google dentro da moldura do desenho, com o atalho "Abrir no mapa". */
function MapaDoPerfil({ endereco }: { endereco: Pick<LeadProfile, "postalCode" | "street" | "district" | "city" | "state"> }) {
  const consulta = mapaDoEndereco(endereco)?.query ?? "";
  const [busca, setBusca] = useState(consulta);
  useEffect(() => {
    const timer = setTimeout(() => setBusca(consulta), 650);
    return () => clearTimeout(timer);
  }, [consulta]);
  const embed = `https://maps.google.com/maps?${new URLSearchParams({ q: busca, output: "embed", z: "16", hl: "pt-BR" })}`;
  const externo = `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: busca })}`;
  return <div className={estilos.mapa}>
    {busca ? <>
      <iframe title="Google Maps — localização do lead" src={embed} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      <a className={estilos.abrirNoMapa} href={externo} target="_blank" rel="noopener noreferrer" aria-label="Abrir no Google Maps">Abrir no mapa<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg></a>
    </> : <div className={estilos.mapaVazio}><MapPin size={22} {...ICONE} /><p>Preencha o CEP ou o endereço para visualizar a localização.</p></div>}
  </div>;
}

export function PerfilDoLead({ rascunho, aoAlterar, erros, editando }: PropsEdicaoLead & { editando: boolean }) {
  const perfil = rascunho.lead;
  const id = useIdsDosCampos();
  const segmentos = useSegmentosDoLead(editando);
  function alterar(campo: keyof LeadProfile, valor: string) {
    aoAlterar((atual) => atual && { ...atual, lead: { ...atual.lead, [campo]: valor } });
  }
  const erro = (chave: string) => erros[`lead.${chave}`];
  const telefone = somenteDigitos(perfil.phone ?? "");
  const whatsapp = telefone ? `https://wa.me/${telefone.length <= 11 ? "55" : ""}${telefone}` : null;
  const site = urlSiteSeguro(perfil.website);

  /** Campo de texto com máscara/normalização do perfil. */
  function texto(chave: keyof Omit<LeadProfile, "personType">, rotulo: string, icone: Parameters<typeof CaixaDeTexto>[0]["icone"], props: Partial<Parameters<typeof CaixaDeTexto>[0]> = {}) {
    const fixo = chave === "landlinePhone";
    const ehTelefone = chave === "phone" || fixo;
    const valor = perfil[chave] ?? "";
    const exibido = ehTelefone ? mascaraTelefone(valor, fixo) : chave === "postalCode" ? mascaraCep(valor) : valor;
    return <CampoDaFicha id={id(chave)} rotulo={rotulo} obrigatorio={chave === "name" || chave === "phone"} erro={erro(chave)}>
      <CaixaDeTexto id={id(chave)} icone={icone} invalido={!!erro(chave)} value={exibido}
        onChange={(evento) => {
          const digitado = evento.target.value;
          alterar(chave, ehTelefone ? telefoneNacional(digitado).slice(0, fixo ? 10 : 11) : chave === "postalCode" ? somenteDigitos(digitado).slice(0, 8) : digitado);
        }}
        onBlur={(evento) => { if (chave === "email") alterar(chave, evento.target.value.trim()); if (chave === "website") alterar(chave, normalizarSite(evento.target.value)); }}
        {...props} />
    </CampoDaFicha>;
  }

  if (editando) return <div className={estilos.perfil}>
    <div className={estilos.cabecalho}><div className={estilos.cabecalhoTexto}><h3>Editar perfil do lead</h3><p>Os campos com * são obrigatórios.</p></div></div>
    <section className={`${estilos.secao} ${estilos.secaoEdicao}`} aria-label="Identificação"><h4><UserRound size={16} {...ICONE} />Identificação</h4>
      <div className={`${estilos.campos} ${estilos.camposIdentificacao}`}>
        {texto("name", "Nome / nome fantasia", IdCard, { required: true, maxLength: 150, autoComplete: "name" })}
        <CampoDaFicha id={id("tipo")} rotulo="Tipo" obrigatorio erro={erro("personType")}>
          <SeletorDaFicha id={id("tipo")} valor={perfil.personType} aoMudar={(valor) => alterar("personType", valor)} icone={Building2} invalido={!!erro("personType")}
            opcoes={[{ valor: "pf", rotulo: "Pessoa física", icone: UserRound }, { valor: "pj", rotulo: "Pessoa jurídica", icone: Building2 }]} />
        </CampoDaFicha>
        {texto("companyName", "Empresa", Building2, { maxLength: 200, autoComplete: "organization", placeholder: "Se aplicável" })}
        {texto("jobTitle", "Cargo / função do contato", UserRound, { maxLength: 100, autoComplete: "organization-title" })}
      </div>
    </section>
    <section className={`${estilos.secao} ${estilos.secaoEdicao}`} aria-label="Contato e canais"><h4><MessageSquare size={16} {...ICONE} />Contato e canais</h4>
      <div className={`${estilos.campos} ${estilos.camposCanais}`}>
        {texto("phone", "Celular / WhatsApp", IconeWhatsApp, { type: "tel", inputMode: "tel", autoComplete: "tel-national", maxLength: 20, placeholder: "(11) 99999-0000" })}
        {texto("landlinePhone", "Telefone fixo", Phone, { type: "tel", inputMode: "tel", maxLength: 20, placeholder: "(11) 3333-4444" })}
        {texto("email", "E-mail", Mail, { type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none", spellCheck: false, maxLength: 254 })}
        {texto("website", "Site", Globe, { type: "url", inputMode: "url", autoComplete: "url", maxLength: 2048, placeholder: "https://empresa.com.br" })}
      </div>
    </section>
    <section className={`${estilos.secao} ${estilos.secaoEdicao}`} aria-label="Endereço completo"><h4><MapPin size={16} {...ICONE} />Endereço completo<span className={estilos.opcional}>Opcional</span></h4>
      <div className={`${estilos.campos} ${estilos.camposEndereco1}`}>
        {texto("postalCode", "CEP", Hash, { inputMode: "numeric", autoComplete: "postal-code", placeholder: "00000-000", maxLength: 9 })}
        {texto("street", "Rua / número", MapPin, { maxLength: 200, autoComplete: "address-line1" })}
        {texto("addressComplement", "Complemento", House, { maxLength: 100, autoComplete: "address-line2" })}
      </div>
      <div className={`${estilos.campos} ${estilos.camposEndereco2}`}>
        {texto("district", "Bairro", MapPin, { maxLength: 100 })}
        {texto("city", "Cidade", MapPin, { maxLength: 100, autoComplete: "address-level2" })}
        <CampoDaFicha id={id("uf")} rotulo="Estado / UF" erro={erro("state")}>
          <SeletorDaFicha id={id("uf")} valor={perfil.state || "nao-informado"} aoMudar={(valor) => alterar("state", valor === "nao-informado" ? "" : valor)} icone={Flag} invalido={!!erro("state")}
            opcoes={[{ valor: "nao-informado", rotulo: "Não informado", icone: Flag }, ...ufs.map((uf) => ({ valor: uf, rotulo: uf, icone: Flag }))]} />
        </CampoDaFicha>
      </div>
    </section>
    <section className={`${estilos.secao} ${estilos.secaoEdicao}`} aria-label="Qualificação comercial"><h4><Target size={16} {...ICONE} />Qualificação comercial</h4>
      <div className={`${estilos.campos} ${estilos.camposQualificacao}`}>
        <CampoDaFicha id={id("segmento")} rotulo="Segmento / interesse principal" erro={erro("mainInterest")}>
          <SeletorDaFicha id={id("segmento")} valor={perfil.mainInterest || SEGMENTO_NAO_INFORMADO} aoMudar={(valor) => alterar("mainInterest", valor === SEGMENTO_NAO_INFORMADO ? "" : valor)} icone={Target} iconeFixo invalido={!!erro("mainInterest")}
            opcoes={opcoesDeSegmento(segmentos, perfil.mainInterest)} />
        </CampoDaFicha>
        <CampoDaFicha id={id("notes")} rotulo="Observações importantes" erro={erro("notes")}>
          <AreaDeTexto id={id("notes")} invalido={!!erro("notes")} value={perfil.notes ?? ""} rows={3} maxLength={2000} onChange={(evento) => alterar("notes", evento.target.value)} />
        </CampoDaFicha>
      </div>
    </section>
  </div>;

  return <div className={estilos.perfil}>
    <div className={estilos.cabecalho}>
      <div className={estilos.cabecalhoTexto}><h3>Perfil do Lead</h3><p>Informações para conhecer o lead e conduzir a negociação.</p></div>
      {whatsapp ? <a className={estilos.whatsapp} href={whatsapp} target="_blank" rel="noopener noreferrer"><WhatsAppIcon />WhatsApp</a> : null}
    </div>
    <div className={estilos.grade}>
      <section className={estilos.secao} aria-label="Identificação"><h4><UserRound size={16} {...ICONE} />Identificação</h4>
        <dl className={estilos.dados}>
          <div className={`${estilos.linha} ${estilos.identificacao}`}><Dado rotulo="Nome / nome fantasia" valor={perfil.name} /><Dado rotulo="Tipo" valor={perfil.personType === "pj" ? "Pessoa jurídica" : "Pessoa física"} /></div>
          <div className={`${estilos.linha} ${estilos.identificacao}`}><Dado rotulo="Empresa" valor={perfil.companyName} /><Dado rotulo="Cargo / função do contato" valor={perfil.jobTitle} /></div>
        </dl>
      </section>
      <section className={estilos.secao} aria-label="Contato e canais"><h4><MessageSquare size={16} {...ICONE} />Contato e canais</h4>
        <dl className={estilos.dados}>
          <div className={`${estilos.linha} ${estilos.canais}`}>
            <Dado rotulo="Celular / WhatsApp">{whatsapp ? <a href={whatsapp} target="_blank" rel="noopener noreferrer"><Phone size={13} {...ICONE} />{telefoneFormatado(perfil.phone)}</a> : null}</Dado>
            <Dado rotulo="Telefone fixo">{perfil.landlinePhone ? <a href={`tel:${somenteDigitos(perfil.landlinePhone)}`}><Phone size={13} {...ICONE} />{telefoneFormatado(perfil.landlinePhone)}</a> : null}</Dado>
          </div>
          <div className={`${estilos.linha} ${estilos.canais}`}>
            <Dado rotulo="E-mail" className={estilos.largo}>{perfil.email ? <a href={`mailto:${perfil.email}`}><Mail size={13} {...ICONE} />{perfil.email}</a> : null}</Dado>
            <Dado rotulo="Site" className={estilos.largo}>{site ? <a href={site} target="_blank" rel="noopener noreferrer"><Globe size={13} {...ICONE} />{perfil.website}</a> : perfil.website}</Dado>
          </div>
        </dl>
      </section>
    </div>
    <section className={estilos.secao} aria-label="Endereço completo"><h4><MapPin size={16} {...ICONE} />Endereço completo<span className={estilos.opcional}>Opcional</span></h4>
      <div className={estilos.enderecoCorpo}>
        <dl className={estilos.enderecoDados}>
          <Dado rotulo="CEP" valor={perfil.postalCode ? formatarCep(perfil.postalCode) : null} />
          <Dado rotulo="Rua / número" valor={perfil.street} className={estilos.rua} />
          <Dado rotulo="Complemento" valor={perfil.addressComplement} />
          <Dado rotulo="Bairro" valor={perfil.district} />
          <Dado rotulo="Cidade" valor={perfil.city} className={estilos.soDesktop} />
          <Dado rotulo="Estado / UF" valor={perfil.state} className={estilos.soDesktop} />
          <Dado rotulo="Cidade / UF" valor={[perfil.city, perfil.state].filter(Boolean).join(" / ")} className={estilos.soMobile} />
        </dl>
        <MapaDoPerfil endereco={perfil} />
      </div>
    </section>
    <section className={`${estilos.secao} ${estilos.qualificacao}`} aria-label="Qualificação comercial">
      <div className={estilos.qualificacaoPrincipal}><h4><Target size={16} {...ICONE} />Qualificação comercial</h4>
        <dl className={estilos.dados}><Dado rotulo="Segmento / interesse principal" valor={perfil.mainInterest} /></dl>
      </div>
      <dl className={estilos.observacoes}><dt>Observações importantes</dt><dd>{perfil.notes || <span className={estilos.ausente}>Não informado</span>}</dd></dl>
    </section>
  </div>;
}
