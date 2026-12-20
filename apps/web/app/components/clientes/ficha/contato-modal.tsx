"use client";

import type { ClientContact, ClientContactRole, ClientDetail } from "@plugga/shared";
import { Briefcase, Building, IdCard, Mail, Pencil, Save, Smartphone, User, UserPlus } from "lucide-react";
import { useState } from "react";

import { enviar, PAPEIS, ROTULO_PAPEL, telefoneFormatado, type ErroDoFormulario } from "../../../lib/clientes";
import { CampoDeSelecao, CampoDeTexto, ModalPadrao, estilosDoModal as m } from "../base/modal-padrao";
import { mascaraDocumento, mascaraTelefone } from "../base/mascaras";
import estilos from "./perfil.module.css";

/** O Radix Select não aceita valor vazio: "nenhum" vale "sem papel". */
const SEM_PAPEL = "nenhum";

/**
 * Modais "Adicionar contato" (Figma 330:323937 desktop · 330:324781 mobile) e "Editar contato" (330:325285 · 330:326128).
 * "Setor" do Figma é o papel do contato na API (Decisor, Representante legal, Técnico, Financeiro, Outro).
 */
export function ContatoModal({ clienteId, contato, aoSalvar, aoFechar }: { clienteId: string; contato: ClientContact | null; aoSalvar: (cliente: ClientDetail) => void; aoFechar: () => void }) {
  const editando = contato !== null;
  const [nome, setNome] = useState(contato?.name ?? "");
  const [cargo, setCargo] = useState(contato?.jobTitle ?? "");
  const [papel, setPapel] = useState<string>(contato?.role ?? SEM_PAPEL);
  const [telefone, setTelefone] = useState(telefoneFormatado(contato?.phone ?? null) ?? "");
  const [whatsapp, setWhatsapp] = useState(contato?.phoneIsWhatsapp ?? false);
  const [email, setEmail] = useState(contato?.email ?? "");
  const [cpf, setCpf] = useState(contato?.cpf ? mascaraDocumento(contato.cpf, "pf") : "");
  const [rg, setRg] = useState(contato?.rg ?? "");
  const [principal, setPrincipal] = useState(contato?.isPrimary ?? false);
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const representante = papel === "representante_legal";
  const erroDo = (campo: string) => erro?.porCampo[campo] ?? null;

  async function salvar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    if (!nome.trim()) return setErro({ mensagem: "Confira os campos destacados.", porCampo: { name: "Informe o nome do contato." } });
    const corpo = {
      name: nome.trim(),
      jobTitle: cargo.trim(),
      role: papel === SEM_PAPEL ? "" : papel,
      phone: telefone.trim(),
      phoneIsWhatsapp: telefone.trim() ? whatsapp : false,
      email: email.trim(),
      // CPF e RG só valem para o representante legal; em outro papel, são apagados.
      cpf: representante ? cpf.trim() : null,
      rg: representante ? rg.trim() : null,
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
        <CampoDeSelecao id="contato-setor" rotulo="Setor" icone={Building} valor={papel} aoMudar={setPapel} placeholder="Ex.: Financeiro"
          opcoes={[{ value: SEM_PAPEL, label: "Não informado" }, ...PAPEIS.map((p: ClientContactRole) => ({ value: p, label: ROTULO_PAPEL[p] }))]} />
      </div>
      <div className={estilos.contatoLinha}>
        <CampoDeTexto id="contato-telefone" rotulo="Celular / WhatsApp" icone={Smartphone} type="tel" inputMode="tel" value={telefone} maxLength={16} autoComplete="off" erro={erroDo("phone")}
          placeholder="(00) 00000-0000" onChange={(evento) => setTelefone(mascaraTelefone(evento.target.value))} />
        <CampoDeTexto id="contato-email" rotulo="E-mail" icone={Mail} type="email" value={email} maxLength={254} autoComplete="off" erro={erroDo("email")} placeholder="nome@empresa.com.br" onChange={(evento) => setEmail(evento.target.value)} />
      </div>
      {telefone.trim() ? <label className={estilos.interruptorCompacto}>
        <input type="checkbox" role="switch" checked={whatsapp} onChange={(evento) => setWhatsapp(evento.target.checked)} />
        <span className={estilos.trilho} aria-hidden="true" />
        <span>Este número também é WhatsApp</span>
      </label> : null}
      {representante ? <div className={estilos.contatoLinha}>
        <CampoDeTexto id="contato-cpf" rotulo="CPF do representante" icone={IdCard} inputMode="numeric" value={cpf} maxLength={14} autoComplete="off" erro={erroDo("cpf")} placeholder="000.000.000-00" onChange={(evento) => setCpf(mascaraDocumento(evento.target.value, "pf"))} />
        <CampoDeTexto id="contato-rg" rotulo="RG do representante" icone={IdCard} value={rg} maxLength={30} autoComplete="off" erro={erroDo("rg")} placeholder="Número do RG" onChange={(evento) => setRg(evento.target.value)} />
      </div> : null}
      <label className={estilos.interruptor}>
        <input type="checkbox" role="switch" checked={principal} disabled={contato?.isPrimary} onChange={(evento) => setPrincipal(evento.target.checked)} />
        <span className={estilos.trilho} aria-hidden="true" />
        <span className={estilos.interruptorTexto}><strong>Contato principal</strong><span>Aparece em destaque na ficha do cliente.</span></span>
      </label>
    </ModalPadrao>
  );
}
