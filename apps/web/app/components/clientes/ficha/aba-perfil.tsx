"use client";

import type { ClientContact, ClientDetail } from "@plugga/shared";
import { ArrowUpRight, Building, Ellipsis, Mail, MapPin, Pencil, Phone, Plus, Star, Trash2, User, Users } from "lucide-react";
import { useCallback, useState } from "react";

import { documentoFormatado, enderecoEmUmaLinha, enviar, ROTULO_ORIGEM, ROTULO_PAPEL, telefoneFormatado } from "../../../lib/clientes";
import { formatarData } from "../../../lib/format";
import { MenuDeAcoes } from "../base/menu-de-acoes";
import { ContatoModal } from "./contato-modal";
import { EditarPerfil } from "./editar-perfil";
import { HistoricoDoCliente } from "./historico-do-cliente";
import estilos from "./perfil.module.css";
import { RemoverContatoPopup } from "./remover-contato-popup";
import type { PropsDaAba } from "./tipos";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function Campo({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  return <div className={estilos.campo}><dt>{rotulo}</dt><dd title={valor ?? undefined} data-vazio={valor ? undefined : "true"}>{valor ?? "Não informado"}</dd></div>;
}

function linkDoMapa(cliente: ClientDetail): string | null {
  const consulta = [cliente.street, cliente.district, cliente.city, cliente.state, cliente.postalCode].filter(Boolean).join(", ");
  return consulta ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}` : null;
}

/** CRM / 05B · Perfil (Figma 230:70350 · mobile 230:70677) e Editar perfil (330:322145). */
export function AbaPerfil({ cliente, responsaveis, aoAtualizar, editando = false, definirEditando }: PropsDaAba) {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const guardarDialogo = useCallback((elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null), []);
  const [contatoEmEdicao, setContatoEmEdicao] = useState<ClientContact | "novo" | null>(null);
  const [contatoARemover, setContatoARemover] = useState<ClientContact | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (editando) {
    return <EditarPerfil cliente={cliente} aoCancelar={() => definirEditando?.(false)} aoSalvar={(novo) => { definirEditando?.(false); aoAtualizar(novo); }} />;
  }

  const ehPj = cliente.personType === "pj";
  const endereco = enderecoEmUmaLinha(cliente);
  const mapa = linkDoMapa(cliente);
  const documento = documentoFormatado(cliente.personType, cliente.document);

  async function tornarPrincipal(contato: ClientContact) {
    setErro(null);
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}/contatos/${contato.id}`, "PATCH", { isPrimary: true });
    if (resposta.ok) aoAtualizar(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  const campos = ehPj
    ? [{ rotulo: "Razão social", valor: cliente.legalName }, { rotulo: "CNPJ", valor: documento }, { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) }, { rotulo: "E-mail", valor: cliente.email }]
    : [{ rotulo: "CPF", valor: documento }, { rotulo: "Telefone", valor: telefoneFormatado(cliente.phone) }, { rotulo: "E-mail", valor: cliente.email },
      { rotulo: "Origem", valor: cliente.origin ? ROTULO_ORIGEM[cliente.origin] : null }, { rotulo: "RG", valor: [cliente.rg, cliente.rgIssuer].filter(Boolean).join(" · ") || null },
      { rotulo: "Nacionalidade", valor: cliente.nationality }, { rotulo: "Nascimento", valor: cliente.birthDate ? formatarData(cliente.birthDate) : null }, { rotulo: "Cadastrado em", valor: formatarData(cliente.createdAt) }];

  return (
    <div className={estilos.aba} ref={guardarDialogo}>
      {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
      <div className={estilos.dadosEEndereco}>
        <section className={estilos.cartao} aria-labelledby="perfil-dados">
          <div className={estilos.tituloDoCartao}><span aria-hidden="true">{ehPj ? <Building size={16} {...ICONE} /> : <User size={16} {...ICONE} />}</span><h3 id="perfil-dados" className={estilos.titulo}>Dados cadastrais</h3></div>
          <dl className={estilos.campos}>{campos.map((campo) => <Campo key={campo.rotulo} {...campo} />)}</dl>
        </section>
        <section className={estilos.cartao} aria-labelledby="perfil-endereco">
          <div className={estilos.tituloDoCartao}><span aria-hidden="true"><MapPin size={16} {...ICONE} /></span><h3 id="perfil-endereco" className={estilos.titulo}>Endereço</h3></div>
          <p className={estilos.endereco} data-vazio={endereco ? undefined : "true"}>{endereco ?? "Endereço não informado"}</p>
          {mapa ? <a className={estilos.mapa} href={mapa} target="_blank" rel="noopener noreferrer">Abrir no mapa<ArrowUpRight size={13} {...ICONE} /></a> : null}
        </section>
      </div>

      {ehPj ? (
        <section className={estilos.contatos} aria-labelledby="perfil-contatos">
          <div className={estilos.cabecalhoDaSecao}>
            <h3 id="perfil-contatos" className={estilos.titulo}>Contatos</h3>
            <button type="button" className={estilos.novoContato} onClick={() => setContatoEmEdicao("novo")}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo contato</button>
          </div>
          {cliente.contacts.length === 0 ? (
            <div className={estilos.vazio}><Users size={26} {...ICONE} /><strong>Nenhum contato cadastrado</strong><span>Use Novo contato para cadastrar quem fala pelo cliente.</span></div>
          ) : (
            <ul className={estilos.lista}>
              {cliente.contacts.map((contato) => {
                const funcao = [contato.role ? ROTULO_PAPEL[contato.role] : null, contato.jobTitle].filter(Boolean).join(" · ");
                return (
                  <li key={contato.id} className={estilos.contato} aria-label={`Contato ${contato.name}`}>
                    <div className={estilos.contatoTopo}>
                      <span className={estilos.contatoIcone} aria-hidden="true"><User size={18} {...ICONE} /></span>
                      <div className={estilos.contatoTexto}>
                        <div className={estilos.contatoNome}><strong title={contato.name}>{contato.name}</strong>{contato.isPrimary ? <span className={estilos.principal}><i aria-hidden="true" />Principal</span> : null}</div>
                        {funcao ? <span className={estilos.contatoFuncao} title={funcao}>{funcao}</span> : null}
                      </div>
                    </div>
                    <MenuDeAcoes rotulo={`Ações do contato ${contato.name}`} container={dialogo}
                      gatilho={<button type="button" className={estilos.menuDoContato} aria-label={`Ações do contato ${contato.name}`}><Ellipsis size={18} {...ICONE} /></button>}
                      itens={[
                        { rotulo: "Editar contato", icone: Pencil, aoEscolher: () => setContatoEmEdicao(contato) },
                        ...(contato.isPrimary ? [] : [{ rotulo: "Tornar principal", icone: Star, aoEscolher: () => void tornarPrincipal(contato) }]),
                        { rotulo: "Remover contato", icone: Trash2, perigo: true, divisorAntes: true, aoEscolher: () => setContatoARemover(contato) },
                      ]} />
                    {contato.phone || contato.email ? <hr className={estilos.divisor} /> : null}
                    {contato.phone ? <div className={estilos.contatoDado}><Phone size={16} {...ICONE} /><span>{telefoneFormatado(contato.phone)}{contato.phoneIsWhatsapp ? " · WhatsApp" : ""}</span></div> : null}
                    {contato.email ? <div className={estilos.contatoDado}><Mail size={16} {...ICONE} /><span title={contato.email}>{contato.email}</span></div> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      <HistoricoDoCliente cliente={cliente} responsaveis={responsaveis} />

      {contatoEmEdicao ? <ContatoModal clienteId={cliente.id} contato={contatoEmEdicao === "novo" ? null : contatoEmEdicao} aoFechar={() => setContatoEmEdicao(null)} aoSalvar={(novo) => { setContatoEmEdicao(null); setErro(null); aoAtualizar(novo); }} /> : null}
      {contatoARemover ? <RemoverContatoPopup clienteId={cliente.id} contato={contatoARemover} aoVoltar={() => setContatoARemover(null)} aoRemover={(novo) => { setContatoARemover(null); setErro(null); aoAtualizar(novo); }} /> : null}
    </div>
  );
}
