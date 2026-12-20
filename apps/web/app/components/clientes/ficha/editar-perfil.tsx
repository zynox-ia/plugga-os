"use client";

import Link from "next/link";
import { cnpjValido, cpfValido, problemasDoCadastro, somenteDigitos, type ClientDetail, type ClientDuplicateCandidate, type ClientPersonType } from "@plugga/shared";
import { Building, Calendar, FileText, IdCard, Mail, MapPin, Phone, Save, User, Users } from "lucide-react";
import { useState, type FormEvent } from "react";

import { documentoFormatado, enviar, hrefDaFicha, ROTULO_MOTIVO, ROTULO_TIPO, telefoneFormatado, UFS, type ErroDoFormulario } from "../../../lib/clientes";
import { useEnderecoDoCliente } from "../../cliente-form-endereco";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m } from "../base/modal-padrao";
import { mascaraDocumento, mascaraTelefone } from "../base/mascaras";
import estilos from "./perfil.module.css";

/** O Radix Select não aceita valor vazio. */
const SEM_UF = "sem-uf";

const mascaraCep = (valor: string) => {
  const d = valor.replace(/\D/g, "").slice(0, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
};

/**
 * Editar perfil (Figma CRM / 05B · Perfil · Editar perfil, 330:322145 desktop · 330:323157 mobile): a própria aba Perfil
 * vira formulário. Mantém as regras do cadastro: máscaras, PF × PJ, CPF/CNPJ válidos, CEP automático e aviso de duplicidade.
 * O Figma não traz "Nome do cliente" (só Razão social); ele continua aqui porque é o título da ficha e da lista.
 */
export function EditarPerfil({ cliente, aoCancelar, aoSalvar }: { cliente: ClientDetail; aoCancelar: () => void; aoSalvar: (cliente: ClientDetail) => void }) {
  const [tipo, setTipo] = useState<ClientPersonType>(cliente.personType);
  const [nome, setNome] = useState(cliente.name);
  const [razaoSocial, setRazaoSocial] = useState(cliente.legalName ?? "");
  const [documento, setDocumento] = useState(documentoFormatado(cliente.personType, cliente.document) ?? "");
  const [telefone, setTelefone] = useState(telefoneFormatado(cliente.phone) ?? "");
  const [email, setEmail] = useState(cliente.email ?? "");
  const endereco = useEnderecoDoCliente(cliente);
  const { cep, logradouro, complemento, bairro, cidade, uf } = endereco;
  const [rg, setRg] = useState(cliente.rg ?? "");
  const [rgIssuer, setRgIssuer] = useState(cliente.rgIssuer ?? "");
  const [nacionalidade, setNacionalidade] = useState(cliente.nationality ?? "");
  const [nascimento, setNascimento] = useState(cliente.birthDate ?? "");
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [documentoRepetido, setDocumentoRepetido] = useState<ClientDuplicateCandidate | null>(null);
  const [avisos, setAvisos] = useState<ClientDuplicateCandidate[]>([]);
  const ehPj = tipo === "pj";
  const erroDo = (campo: string) => erro?.porCampo[campo] ?? null;

  async function procurarDuplicatas(parametros: Record<string, string>): Promise<ClientDuplicateCandidate[]> {
    const consulta = new URLSearchParams(Object.entries(parametros).filter(([, valor]) => valor));
    if ([...consulta.keys()].length === 0) return [];
    consulta.set("excludeId", cliente.id);
    const resposta = await enviar<{ candidates: ClientDuplicateCandidate[] }>(`/api/clientes/duplicados?${consulta}`, "GET");
    return resposta.ok ? resposta.dados.candidates : [];
  }

  async function conferirDocumento() {
    const digitos = somenteDigitos(documento);
    if (digitos.length !== 11 && digitos.length !== 14) return setDocumentoRepetido(null);
    setDocumentoRepetido((await procurarDuplicatas({ document: digitos })).find((c) => c.matchedOn.includes("document")) ?? null);
  }

  async function conferirContato() {
    const candidatos = await procurarDuplicatas({ name: nome.trim(), phone: somenteDigitos(telefone), email: email.trim() });
    setAvisos(candidatos.filter((c) => !c.matchedOn.includes("document")));
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const digitos = somenteDigitos(documento);
    const problemas = problemasDoCadastro({ personType: tipo, document: digitos || null, phone: somenteDigitos(telefone) || null, email: email.trim() || null, temContatos: cliente.contacts.length > 0 });
    if (!nome.trim()) problemas.push({ campo: "name", problema: "Informe o nome." });
    if (digitos && (tipo === "pf" ? !cpfValido(digitos) : !cnpjValido(digitos))) problemas.push({ campo: "document", problema: tipo === "pf" ? "CPF inválido." : "CNPJ inválido." });
    if (problemas.length > 0) return setErro({ mensagem: "Confira os campos destacados.", porCampo: Object.fromEntries(problemas.map((p) => [p.campo, p.problema])) });

    const corpo: Record<string, unknown> = {
      personType: tipo,
      name: nome.trim(),
      legalName: ehPj ? razaoSocial.trim() || null : null,
      document: digitos || null,
      phone: somenteDigitos(telefone) || null,
      email: email.trim() || null,
      postalCode: somenteDigitos(cep) || null,
      street: logradouro.trim() || null,
      addressComplement: complemento.trim() || null,
      district: bairro.trim() || null,
      city: cidade.trim() || null,
      state: uf || null,
      rg: ehPj ? null : rg.trim() || null,
      rgIssuer: ehPj ? null : rgIssuer.trim() || null,
      nationality: ehPj ? null : nacionalidade.trim() || null,
      birthDate: ehPj ? null : nascimento || null,
    };

    setEnviando(true);
    setErro(null);
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}`, "PATCH", corpo);
    setEnviando(false);
    if (resposta.ok) return aoSalvar(resposta.dados);
    setErro(resposta.erro);
    if (resposta.erro.codigo === "CONFLITO_UNICIDADE") await conferirDocumento();
  }

  function trocarTipo(valor: string) {
    const novo = valor as ClientPersonType;
    setTipo(novo);
    setDocumento(mascaraDocumento(documento, novo));
    setErro(null);
    setDocumentoRepetido(null);
  }

  const campoDocumento = <CampoDeTexto id="perfil-documento" rotulo={ehPj ? "CNPJ" : "CPF"} icone={IdCard} inputMode="numeric" value={documento} maxLength={20} autoComplete="off" erro={erroDo("document")}
    placeholder={ehPj ? "00.000.000/0000-00" : "000.000.000-00"} onChange={(evento) => setDocumento(mascaraDocumento(evento.target.value, tipo))} onBlur={() => void conferirDocumento()} />;
  const semCampo = erro && Object.keys(erro.porCampo).length === 0;

  return (
    <form className={estilos.formulario} onSubmit={salvar} noValidate aria-label="Editar perfil">
      {semCampo ? <p className={estilos.erro} role="alert">{erro.mensagem}</p> : null}
      <section className={estilos.secao} aria-labelledby="perfil-dados-titulo">
        <h3 id="perfil-dados-titulo" className={estilos.titulo}>Dados cadastrais</h3>
        {ehPj ? <>
          <div className={`${estilos.linha} ${estilos.linhaDeUm}`}>
            <CampoDeTexto id="perfil-nome" rotulo="Nome do cliente" icone={Building} value={nome} maxLength={150} autoComplete="off" required erro={erroDo("name")} onChange={(evento) => setNome(evento.target.value)} onBlur={() => void conferirContato()} />
          </div>
          <div className={`${estilos.linha} ${estilos.linhaNomeEDocumento}`}>
            <CampoDeTexto id="perfil-razao-social" rotulo="Razão social" icone={Building} value={razaoSocial} maxLength={200} autoComplete="off" erro={erroDo("legalName")} onChange={(evento) => setRazaoSocial(evento.target.value)} />
            {campoDocumento}
          </div>
        </> : (
          <div className={`${estilos.linha} ${estilos.linhaNomeEDocumento}`}>
            <CampoDeTexto id="perfil-nome" rotulo="Nome completo" icone={User} value={nome} maxLength={150} autoComplete="off" required erro={erroDo("name")} onChange={(evento) => setNome(evento.target.value)} onBlur={() => void conferirContato()} />
            {campoDocumento}
          </div>
        )}
        {documentoRepetido ? <p className={estilos.aviso} role="alert">
          <span>Já existe um cliente com este {ehPj ? "CNPJ" : "CPF"}: {documentoRepetido.name}.</span>
          <span><Link href={hrefDaFicha(documentoRepetido.id)}>Abrir a ficha</Link> em vez de duplicar o cadastro.</span>
        </p> : null}
        <div className={`${estilos.linha} ${estilos.linhaDeTres}`}>
          <CampoDeSelecao id="perfil-tipo" rotulo="Tipo de pessoa" icone={Users} valor={tipo} aoMudar={trocarTipo}
            opcoes={[{ value: "pj", label: `${ROTULO_TIPO.pj} (PJ)`, icone: Building }, { value: "pf", label: `${ROTULO_TIPO.pf} (PF)`, icone: User }]} />
          <CampoDeTexto id="perfil-telefone" rotulo="Telefone" icone={Phone} type="tel" inputMode="tel" value={telefone} maxLength={16} autoComplete="off" erro={erroDo("phone")}
            placeholder="(92) 90000-0000" onChange={(evento) => setTelefone(mascaraTelefone(evento.target.value))} onBlur={() => void conferirContato()} />
          <CampoDeTexto id="perfil-email" rotulo="E-mail" icone={Mail} type="email" value={email} maxLength={254} autoComplete="off" erro={erroDo("email")}
            placeholder="contato@empresa.com.br" onChange={(evento) => setEmail(evento.target.value)} onBlur={() => void conferirContato()} />
        </div>
        {avisos.length > 0 ? <div className={estilos.aviso} role="status">
          Possível cliente repetido (a edição não é bloqueada):
          <ul>{avisos.map((candidato) => <li key={candidato.id}><Link href={hrefDaFicha(candidato.id)}>{candidato.name}</Link> · mesmo {candidato.matchedOn.map((motivo) => ROTULO_MOTIVO[motivo]).join(", ")}</li>)}</ul>
        </div> : null}
      </section>

      {ehPj ? null : (
        <section className={estilos.secao} aria-labelledby="perfil-contrato-titulo">
          <h3 id="perfil-contrato-titulo" className={estilos.titulo}>Dados para contrato</h3>
          <div className={`${estilos.linha} ${estilos.linhaDeQuatro}`}>
            <CampoDeTexto id="perfil-rg" rotulo="RG" icone={FileText} value={rg} maxLength={30} autoComplete="off" erro={erroDo("rg")} placeholder="Número do documento" onChange={(evento) => setRg(evento.target.value)} />
            <CampoDeTexto id="perfil-rg-orgao" rotulo="Órgão expedidor / UF" icone={FileText} value={rgIssuer} maxLength={30} autoComplete="off" erro={erroDo("rgIssuer")} placeholder="Ex.: SSP/AM" onChange={(evento) => setRgIssuer(evento.target.value)} />
            <CampoDeTexto id="perfil-nacionalidade" rotulo="Nacionalidade" icone={User} value={nacionalidade} maxLength={60} autoComplete="off" erro={erroDo("nationality")} placeholder="Ex.: Brasileira" onChange={(evento) => setNacionalidade(evento.target.value)} />
            <CampoDeTexto id="perfil-nascimento" rotulo="Data de nascimento" icone={Calendar} type="date" value={nascimento} max={new Date().toISOString().slice(0, 10)} erro={erroDo("birthDate")} onChange={(evento) => setNascimento(evento.target.value)} />
          </div>
        </section>
      )}

      <section className={estilos.secao} aria-labelledby="perfil-endereco-titulo">
        <h3 id="perfil-endereco-titulo" className={estilos.titulo}>Endereço</h3>
        <div className={`${estilos.linha} ${estilos.linhaDoLogradouro}`}>
          <CampoDeTexto id="perfil-cep" rotulo="CEP" icone={MapPin} inputMode="numeric" value={endereco.cep} maxLength={9} autoComplete="off" erro={erroDo("postalCode")} placeholder="69000-000"
            onChange={(evento) => { const novo = mascaraCep(evento.target.value); endereco.setCep(novo); if (somenteDigitos(novo).length === 8) void endereco.consultarCep(novo); }}
            onBlur={() => { if (somenteDigitos(endereco.cep).length === 8) void endereco.consultarCep(endereco.cep); }} />
          <CampoDeTexto id="perfil-rua" rotulo="Rua e número" icone={MapPin} value={logradouro} maxLength={200} autoComplete="off" erro={erroDo("street")} placeholder="Rua, Avenida, Número" onChange={(evento) => endereco.setLogradouro(evento.target.value)} />
          <CampoDeTexto id="perfil-complemento" rotulo="Complemento" icone={Building} value={complemento} maxLength={100} autoComplete="off" erro={erroDo("addressComplement")} placeholder="Sala, Bloco, Galpão" onChange={(evento) => endereco.setComplemento(evento.target.value)} />
        </div>
        <div className={`${estilos.linha} ${estilos.linhaDaCidade}`}>
          <CampoDeTexto id="perfil-bairro" rotulo="Bairro" icone={MapPin} value={bairro} maxLength={100} autoComplete="off" erro={erroDo("district")} placeholder="Bairro" onChange={(evento) => endereco.setBairro(evento.target.value)} />
          <CampoDeTexto id="perfil-cidade" rotulo="Cidade" icone={MapPin} value={cidade} maxLength={100} autoComplete="off" erro={erroDo("city")} placeholder="Cidade" onChange={(evento) => endereco.setCidade(evento.target.value)} />
          <CampoDeSelecao id="perfil-estado" rotulo="Estado" icone={MapPin} valor={uf || SEM_UF} aoMudar={(valor) => endereco.setUf(valor === SEM_UF ? "" : valor)} placeholder="UF" opcoes={[{ value: SEM_UF, label: "—" }, ...UFS.map((sigla) => ({ value: sigla, label: sigla }))]} />
        </div>
      </section>

      <div className={estilos.rodape}>
        <button type="button" className={m.texto} onClick={aoCancelar} disabled={enviando}>Cancelar</button>
        <button type="submit" className={m.primario} disabled={enviando}><Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Salvando…" : "Salvar alterações"}</button>
      </div>
    </form>
  );
}
