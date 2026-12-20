"use client";

import type { ClientContact, ClientContactRole, ClientDetail } from "@plugga/shared";
import { Briefcase, Building, Mail, Pencil, Save, Smartphone, User, UserPlus } from "lucide-react";
import { useState } from "react";

import { enviar, PAPEIS, ROTULO_PAPEL, telefoneFormatado, type ErroDoFormulario } from "../../../lib/clientes";
import { CampoDeTexto, ModalPadrao, estilosDoModal as m } from "../base/modal-padrao";
import { mascaraTelefone } from "../base/mascaras";
import estilos from "./perfil.module.css";

const semAcento = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** O texto do Setor vira o papel da API só quando é um dos papéis (Financeiro, Decisor…); a API ainda não guarda setor livre. */
const papelDoSetor = (texto: string): ClientContactRole | null => PAPEIS.find((papel) => semAcento(ROTULO_PAPEL[papel]) === semAcento(texto)) ?? null;

/**
 * Modais "Adicionar contato" (Figma 330:323937 desktop · 330:324781 mobile) e "Editar contato" (330:325285 · 330:326128):
 * só os campos do Figma — nome, cargo/função, setor, celular/WhatsApp, e-mail e "Contato principal".
 */
export function ContatoModal({ clienteId, contato, aoSalvar, aoFechar }: { clienteId: string; contato: ClientContact | null; aoSalvar: (cliente: ClientDetail) => void; aoFechar: () => void }) {
  const editando = contato !== null;
  const [nome, setNome] = useState(contato?.name ?? "");
  const [cargo, setCargo] = useState(contato?.jobTitle ?? "");
  const [setor, setSetor] = useState(contato?.role ? ROTULO_PAPEL[contato.role] : "");
  const [telefone, setTelefone] = useState(telefoneFormatado(contato?.phone ?? null) ?? "");
  const [email, setEmail] = useState(contato?.email ?? "");
  const [principal, setPrincipal] = useState(contato?.isPrimary ?? false);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const erroDo = (campo: string) => erro?.porCampo[campo] ?? null;

  async function salvar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    if (!nome.trim()) return setErro({ mensagem: "Confira os campos destacados.", porCampo: { name: "Informe o nome do contato." } });
    const corpo = {
      name: nome.trim(),
      jobTitle: cargo.trim(),
      // Setor em branco limpa o papel; texto que não é um papel conhecido não altera o que já está salvo.
      ...(setor.trim() === "" ? { role: "" } : papelDoSetor(setor) ? { role: papelDoSetor(setor) } : {}),
      phone: telefone.trim(),
      // O Figma não tem controle de WhatsApp: o marcador só cai quando o número é apagado.
      ...(telefone.trim() ? {} : { phoneIsWhatsapp: false }),
      email: email.trim(),
      ...(principal && !contato?.isPrimary ? { isPrimary: true } : {}),
    };
    setEnviando(true);
    setErro(null);
    const caminho = contato ? `/api/clientes/${clienteId}/contatos/${contato.id}` : `/api/clientes/${clienteId}/contatos`;
    const resposta = await enviar<ClientDetail>(caminho, contato ? "PATCH" : "POST", corpo);
    setEnviando(false);
    if (resposta.ok) aoSalvar(resposta.dados);
    else setErro(resposta.erro);
  }

  const semCampo = erro && Object.keys(erro.porCampo).length === 0;
  return (
    <ModalPadrao titulo={editando ? "Editar contato" : "Adicionar contato"} subtitulo={editando ? "Atualize os dados do contato." : "Cadastre quem fala pelo cliente."} icone={editando ? Pencil : UserPlus}
      cabecalho="grande" larguraDoModal={512} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false} onSubmit={salvar}
      rodape={<>
        <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
        <button type="submit" className={m.primario} disabled={enviando}>
          {editando ? <Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : <UserPlus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}
          {enviando ? "Salvando…" : editando ? "Salvar alterações" : "Adicionar contato"}
        </button>
      </>}>
      {semCampo ? <p className={`${m.aviso} ${m.avisoErro}`} role="alert">{erro.mensagem}</p> : null}
      <CampoDeTexto id="contato-nome" rotulo="Nome completo" icone={User} value={nome} maxLength={150} autoComplete="off" required erro={erroDo("name")} placeholder="Ex.: Maria Souza" onChange={(evento) => setNome(evento.target.value)} />
      <div className={estilos.contatoLinha}>
        <CampoDeTexto id="contato-cargo" rotulo="Cargo / função" icone={Briefcase} value={cargo} maxLength={100} autoComplete="off" erro={erroDo("jobTitle")} placeholder="Ex.: Gerente financeiro" onChange={(evento) => setCargo(evento.target.value)} />
        <CampoDeTexto id="contato-setor" rotulo="Setor" icone={Building} value={setor} maxLength={100} autoComplete="off" erro={erroDo("role")} placeholder="Ex.: Financeiro" onChange={(evento) => setSetor(evento.target.value)} />
      </div>
      <div className={estilos.contatoLinha}>
        <CampoDeTexto id="contato-telefone" rotulo="Celular / WhatsApp" icone={Smartphone} type="tel" inputMode="tel" value={telefone} maxLength={16} autoComplete="off" erro={erroDo("phone")}
          placeholder="(00) 00000-0000" onChange={(evento) => setTelefone(mascaraTelefone(evento.target.value))} />
        <CampoDeTexto id="contato-email" rotulo="E-mail" icone={Mail} type="email" value={email} maxLength={254} autoComplete="off" erro={erroDo("email")} placeholder="nome@empresa.com.br" onChange={(evento) => setEmail(evento.target.value)} />
      </div>
      <label className={estilos.interruptor}>
        <input type="checkbox" role="switch" checked={principal} disabled={contato?.isPrimary} onChange={(evento) => setPrincipal(evento.target.checked)} />
        <span className={estilos.trilho} aria-hidden="true" />
        <span className={estilos.interruptorTexto}><strong>Contato principal</strong><span>Aparece em destaque na ficha do cliente.</span></span>
      </label>
    </ModalPadrao>
  );
}
