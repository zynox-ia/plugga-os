"use client";

import { cnpjValido, cpfValido, problemasDoCadastro, somenteDigitos, type ClientDuplicateCandidate, type ClientOwnerOption, type ClientPersonType, type CreateClientResponse } from "@plugga/shared";
import { Building, FileText, IdCard, Mail, Plus, Smartphone, User, UserPlus, Users, ArrowUpRight } from "lucide-react";
import { useState } from "react";

import { enviar, ROTULO_TIPO, type ErroDoFormulario } from "../../lib/clientes";
import { localDoCliente } from "./dados-do-cliente";
import { CampoDeSelecao, CampoDeTexto, ModalPadrao, estilosDoModal as m } from "./base/modal-padrao";
import { mascaraDocumento, mascaraTelefone } from "./base/mascaras";
import { PopupPadrao } from "./base/popup-padrao";
import styles from "./novo-cliente-modal.module.css";


/**
 * Figma "Modal · Novo cliente" (328:315506): só os dados básicos; endereço, contato principal e
 * observações são completados na ficha. Documento repetido abre o pop-up "Cadastro encontrado".
 */
export function NovoClienteModal({ responsaveis, aoCriar, aoVerCadastro, aoCancelar }: {
  responsaveis: ClientOwnerOption[];
  aoCriar: (resposta: CreateClientResponse) => void;
  aoVerCadastro: (id: string) => void;
  aoCancelar: () => void;
}) {
  const [tipo, setTipo] = useState<ClientPersonType>("pj");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [documento, setDocumento] = useState("");
  const [responsavel, setResponsavel] = useState(() => responsaveis.find((pessoa) => pessoa.isCurrentUser)?.id ?? "");
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [repetido, setRepetido] = useState<{ candidato: ClientDuplicateCandidate; documento: string } | null>(null);
  const ehPj = tipo === "pj";
  const erroDo = (campo: string) => erro?.porCampo[campo] ?? null;

  async function documentoJaCadastrado(digitos: string): Promise<ClientDuplicateCandidate | null> {
    const resposta = await enviar<{ candidates: ClientDuplicateCandidate[] }>(`/api/clientes/duplicados?${new URLSearchParams({ document: digitos })}`, "GET");
    return resposta.ok ? resposta.dados.candidates.find((candidato) => candidato.matchedOn.includes("document")) ?? null : null;
  }

  async function salvar(evento: { preventDefault: () => void }) {
    evento.preventDefault();
    const digitos = somenteDigitos(documento);
    const problemas = problemasDoCadastro({ personType: tipo, document: digitos || null, phone: somenteDigitos(telefone) || null, email: email.trim() || null, temContatos: false });
    if (!nome.trim()) problemas.push({ campo: "name", problema: "Informe o nome." });
    if (digitos && (tipo === "pf" ? !cpfValido(digitos) : !cnpjValido(digitos))) problemas.push({ campo: "document", problema: tipo === "pf" ? "CPF inválido." : "CNPJ inválido." });
    if (problemas.length > 0) return setErro({ mensagem: "Confira os campos destacados.", porCampo: Object.fromEntries(problemas.map((p) => [p.campo, p.problema])) });

    setEnviando(true);
    setErro(null);
    const resposta = await enviar<CreateClientResponse>("/api/clientes", "POST", {
      personType: tipo,
      name: nome.trim(),
      document: digitos || null,
      phone: somenteDigitos(telefone) || null,
      email: email.trim() || null,
      // Sem escolha (lista indisponível), a API deixa com quem cadastra.
      ...(responsavel ? { ownerId: responsavel } : {}),
    });
    if (resposta.ok) { setEnviando(false); return aoCriar(resposta.dados); }
    if (resposta.erro.codigo === "CONFLITO_UNICIDADE" && digitos) {
      const candidato = resposta.erro.candidatos?.find((c) => c.matchedOn.includes("document")) ?? await documentoJaCadastrado(digitos);
      if (candidato) { setEnviando(false); return setRepetido({ candidato, documento: documento }); }
    }
    setEnviando(false);
    setErro(resposta.erro);
  }

  return <>
    <ModalPadrao titulo="Novo cliente" subtitulo="Cadastre os dados básicos. O restante você completa na ficha do cliente." icone={UserPlus} larguraDoModal={608} larguraNoMobile={358}
      aoFechar={aoCancelar} saidaAnimada={false} onSubmit={salvar} rotuloDoFechar="Fechar" rodapeCheioNoMobile
      rodape={<>
        <button type="button" className={`${m.texto} ${m.soDesktop}`} onClick={aoCancelar}>Cancelar</button>
        <button type="submit" className={m.primario} disabled={enviando}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Cadastrando…" : "Cadastrar cliente"}</button>
      </>}>
      {erro && Object.keys(erro.porCampo).length === 0 ? <p className={`${m.aviso} ${m.avisoErro}`} role="alert">{erro.mensagem}</p> : null}
      <CampoDeTexto id="novo-cliente-nome" rotulo="Nome do cliente / Razão social" icone={IdCard} value={nome} maxLength={150} autoComplete="off" required erro={erroDo("name")}
        placeholder="Ex.: Solaris Comércio de Alimentos" onChange={(evento) => setNome(evento.target.value)} />
      <div className={styles.linha}>
        <CampoDeTexto id="novo-cliente-telefone" rotulo="Telefone / WhatsApp" icone={Smartphone} type="tel" inputMode="tel" value={telefone} maxLength={16} autoComplete="off" erro={erroDo("phone")}
          placeholder="(92) 90000-0000" onChange={(evento) => setTelefone(mascaraTelefone(evento.target.value))} />
        <CampoDeTexto id="novo-cliente-email" rotulo="E-mail" icone={Mail} type="email" value={email} maxLength={254} autoComplete="off" erro={erroDo("email")}
          placeholder="contato@empresa.com.br" onChange={(evento) => setEmail(evento.target.value)} />
      </div>
      <div className={styles.linha}>
        <CampoDeSelecao id="novo-cliente-tipo" rotulo="Tipo de pessoa" icone={ehPj ? Building : User} valor={tipo}
          aoMudar={(valor) => { const novo = valor as ClientPersonType; setTipo(novo); setDocumento(mascaraDocumento(documento, novo)); setErro(null); }}
          opcoes={[{ value: "pj", label: "Pessoa Jurídica (PJ)", icone: Building }, { value: "pf", label: "Pessoa Física (PF)", icone: User }]} />
        <CampoDeTexto id="novo-cliente-documento" rotulo={ehPj ? "CNPJ" : "CPF"} icone={FileText} inputMode="numeric" value={documento} maxLength={20} autoComplete="off" erro={erroDo("document")}
          placeholder={ehPj ? "00.000.000/0000-00" : "000.000.000-00"} onChange={(evento) => setDocumento(mascaraDocumento(evento.target.value, tipo))} />
      </div>
      <CampoDeSelecao id="novo-cliente-responsavel" rotulo="Responsável da equipe" icone={Users} pessoa valor={responsavel} aoMudar={setResponsavel}
        opcoes={responsaveis.map((pessoa) => ({ value: pessoa.id, label: pessoa.name }))} placeholder="Quem está cadastrando" />
      <p className={m.aviso}><Building size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Endereço, contato principal e observações ficam na ficha do cliente.</p>
    </ModalPadrao>

    {repetido ? <PopupPadrao tom="aviso" titulo="Cadastro encontrado"
      mensagem={<>Já existe um cliente com o {ehPj ? "CNPJ" : "CPF"} <span style={{ whiteSpace: "nowrap" }}>{repetido.documento}</span>. Confira antes de criar outro registro.</>}
      registros={[{ titulo: repetido.candidato.name, detalhe: `${ROTULO_TIPO[repetido.candidato.personType]} · ${localDoCliente(repetido.candidato) ?? "—"}`, selo: repetido.candidato.active ? { texto: "Ativo", tom: "ativo" } : { texto: "Inativo", tom: "inativo" } }]}
      rotuloDaAcao="Ver cadastro" iconeDaAcao={ArrowUpRight} aoConfirmar={() => aoVerCadastro(repetido.candidato.id)} aoVoltar={() => setRepetido(null)} /> : null}
  </>;
}
