"use client";

import {
  categoriasDeFornecedor,
  documentoDeFornecedorValido,
  formasDePagamento,
  rotulosDaCategoriaDeFornecedor,
  rotulosDaFormaDePagamento,
  somenteDigitos,
  ufs,
  type CategoriaDeFornecedor,
  type DadosDePagamentoRevelados,
  type FormaDePagamento,
  type Fornecedor,
  type ListarFornecedoresResposta,
} from "@plugga/shared";
import { ArrowLeft, ArrowRight, Building2, Check, CreditCard, Hash, House, IdCard, KeyRound, Mail, MapPin, MapPinned, Pencil, Phone, Tag, Type, User } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { enviar, type ErroDoFormulario } from "../../lib/clientes";
import { cepFormatado, documentoFormatado, mascaraDocumento, mascaraTelefone, nomeDoFornecedor, telefoneFormatado } from "../../lib/fornecedores";
import { mascaraCep } from "../../lib/perfil-lead";
import { CampoDeSelecao, CampoDeTexto, CampoPadrao, estilosDoModal as m, ModalPadrao } from "../clientes/base/modal-padrao";
import { ICONE } from "../compras/tela/pecas";
import { FecharModal } from "../modal";
import estilos from "./fornecedor-form.module.css";
import { ICONE_DA_FORMA } from "./tela/aba-pagamento";

type Propriedades = {
  /** Ausente: cadastro novo. */
  fornecedor?: Fornecedor;
  /**
   * Na edição, a chave PIX e os dados bancários completos: a ficha só tem a
   * versão mascarada e pede o completo à API (auditado) antes de abrir.
   */
  pagamento?: DadosDePagamentoRevelados | null;
  aoSalvar: (fornecedor: Fornecedor) => void;
  aoCancelar: () => void;
};

type Passo = "dados" | "pagamento";

const PASSOS: { id: Passo; titulo: string; icone: typeof Building2 }[] = [
  { id: "dados", titulo: "Dados e contato", icone: Building2 },
  { id: "pagamento", titulo: "Pagamento e endereço", icone: CreditCard },
];
const CAMPOS_DOS_DADOS = ["nome", "nomeFantasia", "documento", "categoria", "contatoNome", "telefone", "email"];

/** Telefone gravado com o 55 do país e digitado sem ele é o mesmo número. */
const semDdi = (valor: unknown) => (typeof valor === "string" && /^55\d{10,11}$/.test(valor) ? valor.slice(2) : valor);

/** Só os campos cujo valor difere do que está gravado; formas de pagamento comparadas como conjunto. */
function camposAlterados(atual: Record<string, unknown>, corpo: Record<string, unknown>): Record<string, unknown> {
  const normalizar = (campo: string, valor: unknown) => (Array.isArray(valor) ? JSON.stringify([...valor].sort()) : JSON.stringify((campo === "telefone" ? semDdi(valor) : valor) ?? null));
  return Object.fromEntries(Object.entries(corpo).filter(([campo, valor]) => normalizar(campo, valor) !== normalizar(campo, atual[campo])));
}

/** Criar (dois passos, Figma 02D e 02E) e editar fornecedor (duas abas, 02F). Na edição, campo vazio vai como `null` e apaga. */
export function FornecedorForm({ fornecedor, pagamento, aoSalvar, aoCancelar }: Propriedades) {
  const id = useId();
  const [passo, setPasso] = useState<Passo>("dados");
  const [nome, setNome] = useState(fornecedor?.nome ?? "");
  const [nomeFantasia, setNomeFantasia] = useState(fornecedor?.nomeFantasia ?? "");
  const [documento, setDocumento] = useState(documentoFormatado(fornecedor?.documento ?? null) ?? "");
  const [categoria, setCategoria] = useState<CategoriaDeFornecedor | "">(fornecedor?.categoria ?? "");
  const [contatoNome, setContatoNome] = useState(fornecedor?.contatoNome ?? "");
  const [telefone, setTelefone] = useState(telefoneFormatado(fornecedor?.telefone ?? null) ?? "");
  const [email, setEmail] = useState(fornecedor?.email ?? "");
  const [ativo, setAtivo] = useState(fornecedor?.ativo ?? true);
  const [cep, setCep] = useState(cepFormatado(fornecedor?.cep ?? null) ?? "");
  const [logradouro, setLogradouro] = useState(fornecedor?.logradouro ?? "");
  const [numero, setNumero] = useState(fornecedor?.numero ?? "");
  const [complemento, setComplemento] = useState(fornecedor?.complemento ?? "");
  const [bairro, setBairro] = useState(fornecedor?.bairro ?? "");
  const [cidade, setCidade] = useState(fornecedor?.cidade ?? "");
  const [uf, setUf] = useState(fornecedor?.uf ?? "");
  const [formas, setFormas] = useState<FormaDePagamento[]>(fornecedor?.formasDePagamento ?? []);
  const [chavePix, setChavePix] = useState(pagamento?.chavePix ?? "");
  const [dadosBancarios, setDadosBancarios] = useState(pagamento?.dadosBancarios ?? "");
  const [observacoes, setObservacoes] = useState(fornecedor?.observacoes ?? "");
  const [erro, setErro] = useState<ErroDoFormulario | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** Na edição, o que já foi salvo nesta janela: a situação pode falhar depois do cadastro. */
  const [gravado, setGravado] = useState(fornecedor);
  const camposRef = useRef<HTMLDivElement>(null);
  // Depois de um envio recusado, o foco vai ao primeiro campo com erro (ou ao aviso).
  const focarErro = useRef(false);
  useEffect(() => {
    if (!erro || !focarErro.current) return;
    focarErro.current = false;
    const alvo = camposRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? camposRef.current?.querySelector<HTMLElement>('[role="alert"]');
    if (alvo && !alvo.hasAttribute("tabindex") && alvo.getAttribute("role") === "alert") alvo.setAttribute("tabindex", "-1");
    alvo?.focus();
    alvo?.scrollIntoView({ block: "center" });
  }, [erro, passo]);
  // Trocar de passo ou de aba volta ao começo do corpo.
  useEffect(() => { camposRef.current?.parentElement?.scrollTo?.({ top: 0 }); }, [passo]);

  const erroDo = (campo: string) => erro?.porCampo[campo];
  const passoDe = (porCampo: Record<string, string>): Passo => (Object.keys(porCampo).some((c) => CAMPOS_DOS_DADOS.includes(c)) ? "dados" : "pagamento");

  function recusar(novo: ErroDoFormulario) {
    focarErro.current = true;
    if (Object.keys(novo.porCampo).length) setPasso(passoDe(novo.porCampo));
    setErro(novo);
  }

  function problemaDoDocumento(valor: string): string | undefined {
    const digitos = somenteDigitos(valor);
    if (!digitos) return undefined;
    if (digitos.length !== 11 && digitos.length !== 14) return "Informe 11 dígitos (CPF) ou 14 (CNPJ).";
    return documentoDeFornecedorValido(digitos) ? undefined : `${digitos.length === 14 ? "CNPJ" : "CPF"} inválido. Confira os dígitos.`;
  }

  function conferirDocumento() {
    const problema = problemaDoDocumento(documento);
    setErro((atual) => {
      const porCampo = { ...(atual?.porCampo ?? {}) };
      if (problema) porCampo.documento = problema; else delete porCampo.documento;
      return atual || problema ? { mensagem: atual?.mensagem ?? "", porCampo } : null;
    });
  }

  function limparErro(campo: string) {
    setErro((atual) => {
      if (!atual?.porCampo[campo]) return atual;
      const porCampo = { ...atual.porCampo };
      delete porCampo[campo];
      return Object.keys(porCampo).length ? { ...atual, porCampo } : null;
    });
  }

  /** 409 de documento repetido: a API não manda o nome do outro; a busca pelo documento acha (inclusive inativo). */
  async function nomeDoDuplicado(digitos: string): Promise<string | null> {
    const resposta = await enviar<ListarFornecedoresResposta>(`/api/suprimentos/fornecedores?${new URLSearchParams({ busca: digitos, situacao: "todos" })}`, "GET");
    if (!resposta.ok) return null;
    const outro = resposta.dados.itens.find((f) => f.documento === digitos && f.id !== fornecedor?.id);
    return outro ? `${nomeDoFornecedor(outro)}${outro.ativo ? "" : " (inativo)"}` : null;
  }

  function problemas(so: Passo | null): Record<string, string> {
    const porCampo: Record<string, string> = {};
    if (so !== "pagamento") {
      if (!nome.trim()) porCampo.nome = "Informe a razão social ou o nome.";
      if (!categoria) porCampo.categoria = "Escolha a categoria.";
      const doDocumento = problemaDoDocumento(documento);
      if (doDocumento) porCampo.documento = doDocumento;
    }
    if (so !== "dados" && cep.trim() && somenteDigitos(cep).length !== 8) porCampo.cep = "O CEP tem 8 dígitos, como 69000-000.";
    return porCampo;
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    // No cadastro novo, o primeiro passo só confere os próprios campos e segue.
    const continuar = !fornecedor && passo === "dados";
    const porCampo = problemas(continuar ? "dados" : null);
    if (Object.keys(porCampo).length > 0) {
      recusar({ mensagem: "Confira os campos destacados.", porCampo });
      return;
    }
    if (continuar) { setErro(null); setPasso("pagamento"); return; }

    const texto = (valor: string) => valor.trim() || null;
    const corpo = {
      nome: nome.trim(),
      nomeFantasia: texto(nomeFantasia),
      documento: somenteDigitos(documento) || null,
      categoria,
      contatoNome: texto(contatoNome),
      telefone: somenteDigitos(telefone) || null,
      email: texto(email),
      cep: somenteDigitos(cep) || null,
      logradouro: texto(logradouro),
      numero: texto(numero),
      complemento: texto(complemento),
      bairro: texto(bairro),
      cidade: texto(cidade),
      uf: uf || null,
      formasDePagamento: formas,
      chavePix: texto(chavePix),
      dadosBancarios: texto(dadosBancarios),
      observacoes: texto(observacoes),
    };

    // Na edição vai só o que mudou: a API registra no evento os campos enviados.
    // Sem o completo revelado, os campos de pagamento não são comparáveis: ficam de fora para não apagar nada.
    const atual = gravado ? { ...gravado, chavePix: pagamento?.chavePix ?? null, dadosBancarios: pagamento?.dadosBancarios ?? null } : null;
    const comparavel = gravado && !pagamento ? Object.fromEntries(Object.entries(corpo).filter(([c]) => c !== "chavePix" && c !== "dadosBancarios")) : corpo;
    const alteracoes = atual ? camposAlterados(atual, comparavel) : corpo;
    const mudaSituacao = gravado ? ativo !== gravado.ativo : false;
    if (gravado && Object.keys(alteracoes).length === 0 && !mudaSituacao) {
      aoCancelar();
      return;
    }

    setEnviando(true);
    setErro(null);
    let salvo = gravado;
    if (!gravado || Object.keys(alteracoes).length > 0) {
      const resposta = gravado
        ? await enviar<Fornecedor>(`/api/suprimentos/fornecedores/${gravado.id}`, "PATCH", alteracoes)
        : await enviar<Fornecedor>("/api/suprimentos/fornecedores", "POST", corpo);
      if (!resposta.ok) {
        if (resposta.erro.codigo === "CONFLITO_UNICIDADE" && corpo.documento) {
          const outro = await nomeDoDuplicado(corpo.documento);
          resposta.erro.porCampo.documento = outro ? `Já cadastrado como ${outro}.` : "Já existe um fornecedor com este documento.";
          resposta.erro.mensagem = "Confira os campos destacados.";
        }
        setEnviando(false);
        recusar(resposta.erro);
        return;
      }
      salvo = resposta.dados;
      if (gravado) setGravado(salvo);
    }
    if (mudaSituacao && salvo) {
      const resposta = await enviar<Fornecedor>(`/api/suprimentos/fornecedores/${salvo.id}/${ativo ? "reativar" : "inativar"}`, "POST", {});
      if (!resposta.ok) {
        setEnviando(false);
        recusar({ ...resposta.erro, mensagem: `Não foi possível ${ativo ? "reativar" : "inativar"}: ${resposta.erro.mensagem}` });
        return;
      }
      salvo = resposta.dados;
    }
    setEnviando(false);
    if (salvo) aoSalvar(salvo);
  }

  function navegarAbas(e: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const outra: Passo = e.key === "Home" ? "dados" : e.key === "End" ? "pagamento" : passo === "dados" ? "pagamento" : "dados";
    setPasso(outra);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-passo="${outra}"]`)?.focus();
  }

  const titulo = fornecedor ? "Editar fornecedor" : "Novo fornecedor";
  const subtitulo = fornecedor ? nomeDoFornecedor(fornecedor) : PASSOS.find((p) => p.id === passo)!.titulo;

  return (
    <ModalPadrao rotulo={titulo} titulo={titulo} subtitulo={subtitulo} icone={fornecedor ? Pencil : Building2} larguraDoModal={640} aoFechar={aoCancelar} onSubmit={salvar}
      rodapeEntre={!fornecedor && passo === "pagamento"} rodapeCheioNoMobile
      rodape={<>
        {!fornecedor && passo === "pagamento"
          ? <button key="voltar" type="button" className={m.texto} disabled={enviando} onClick={() => setPasso("dados")}><ArrowLeft size={16} {...ICONE} />Voltar</button>
          : <FecharModal key="cancelar">{(fechar) => <button type="button" className={m.texto} disabled={enviando} onClick={fechar}>Cancelar</button>}</FecharModal>}
        {!fornecedor && passo === "dados"
          ? <button key="continuar" type="submit" className={m.primario}><ArrowRight size={16} {...ICONE} />Continuar</button>
          : <button key="salvar" type="submit" className={m.primario} disabled={enviando}>
              <Check size={16} {...ICONE} />
              {enviando ? "Salvando…" : fornecedor ? "Salvar alterações" : <span>Cadastrar<span className={estilos.soNoComputador}> fornecedor</span></span>}
            </button>}
      </>}>
      {fornecedor
        ? <div className={estilos.abas} role="tablist" aria-label="Partes do cadastro" onKeyDown={navegarAbas}>
            {PASSOS.map((p) => <button key={p.id} type="button" role="tab" data-passo={p.id} id={`${id}-${p.id}`} aria-selected={passo === p.id} aria-controls={`${id}-painel`} tabIndex={passo === p.id ? 0 : -1} onClick={() => setPasso(p.id)}>
              <p.icone size={15} {...ICONE} />{p.titulo}
            </button>)}
          </div>
        : <div className={estilos.progresso} role="img" aria-label={`Passo ${passo === "dados" ? 1 : 2} de 2`}>
            <i data-feito="true" /><i data-feito={passo === "pagamento" ? "true" : undefined} />
          </div>}

      <div ref={camposRef} className={estilos.campos} id={`${id}-painel`} role={fornecedor ? "tabpanel" : undefined} aria-labelledby={fornecedor ? `${id}-${passo}` : undefined}>
        {erro?.mensagem ? <p role="alert" className={`${m.aviso} ${m.avisoErro}`}>{erro.mensagem}</p> : null}

        {passo === "dados" ? <>
          <div className={estilos.duas}>
            <CampoDeTexto id={`${id}-documento`} rotulo="CNPJ ou CPF" icone={IdCard} inputMode="numeric" value={documento} erro={erroDo("documento")} placeholder="00.000.000/0000-00"
              onChange={(e) => { setDocumento(mascaraDocumento(e.target.value)); limparErro("documento"); }} onBlur={conferirDocumento} />
            <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} valor={categoria} erro={erroDo("categoria")}
              aoMudar={(v) => { setCategoria(v as CategoriaDeFornecedor); limparErro("categoria"); }}
              opcoes={categoriasDeFornecedor.map((c) => ({ value: c, label: rotulosDaCategoriaDeFornecedor[c] }))} />
            <CampoDeTexto id={`${id}-nome`} rotulo="Razão social" icone={Building2} maxLength={200} required value={nome} erro={erroDo("nome")} placeholder="Razão social ou nome"
              onChange={(e) => { setNome(e.target.value); limparErro("nome"); }} />
            <CampoDeTexto id={`${id}-fantasia`} rotulo="Nome fantasia" icone={Type} maxLength={200} value={nomeFantasia} erro={erroDo("nomeFantasia")} onChange={(e) => { setNomeFantasia(e.target.value); limparErro("nomeFantasia"); }} />
            <CampoDeTexto id={`${id}-contato`} rotulo="Contato" icone={User} maxLength={150} value={contatoNome} erro={erroDo("contatoNome")} onChange={(e) => { setContatoNome(e.target.value); limparErro("contatoNome"); }} />
            <CampoDeTexto id={`${id}-telefone`} rotulo="Telefone ou WhatsApp" icone={Phone} inputMode="tel" value={telefone} erro={erroDo("telefone")} placeholder="(92) 99999-9999"
              onChange={(e) => { setTelefone(mascaraTelefone(e.target.value)); limparErro("telefone"); }} />
          </div>
          <CampoDeTexto id={`${id}-email`} rotulo="E-mail" icone={Mail} type="email" value={email} erro={erroDo("email")} placeholder="vendas@fornecedor.com.br"
            onChange={(e) => { setEmail(e.target.value); limparErro("email"); }} />
          {fornecedor ? <label className={estilos.chave}>
            <span>Fornecedor ativo</span>
            <input type="checkbox" role="switch" checked={ativo} disabled={enviando} onChange={(e) => setAtivo(e.target.checked)} />
          </label> : null}
        </> : <>
          <fieldset className={estilos.formas}>
            <legend>Formas de pagamento</legend>
            <div>
              {formasDePagamento.map((forma) => {
                const Icone = ICONE_DA_FORMA[forma];
                return <label key={forma}>
                  <input type="checkbox" checked={formas.includes(forma)} onChange={(e) => { setFormas((atuais) => (e.target.checked ? [...atuais, forma] : atuais.filter((f) => f !== forma))); limparErro("formasDePagamento"); }} />
                  <span><Icone size={15} {...ICONE} />{forma === "cartao_credito" ? "Cartão" : rotulosDaFormaDePagamento[forma]}</span>
                </label>;
              })}
            </div>
          </fieldset>
          <div className={estilos.duas}>
            <CampoDeTexto id={`${id}-pix`} rotulo="Chave PIX" icone={KeyRound} maxLength={140} value={chavePix} erro={erroDo("chavePix")} placeholder="CNPJ, e-mail, telefone ou aleatória" onChange={(e) => { setChavePix(e.target.value); limparErro("chavePix"); }} />
            <CampoDeTexto id={`${id}-banco`} rotulo="Banco, agência e conta" icone={CreditCard} maxLength={500} value={dadosBancarios} erro={erroDo("dadosBancarios")} placeholder="Banco · agência · conta" onChange={(e) => { setDadosBancarios(e.target.value); limparErro("dadosBancarios"); }} />
            <CampoDeTexto id={`${id}-cep`} rotulo="CEP" icone={MapPin} inputMode="numeric" value={cep} erro={erroDo("cep")} placeholder="69000-000" onChange={(e) => { setCep(mascaraCep(e.target.value)); limparErro("cep"); }} />
            <div className={estilos.cidadeUf}>
              <CampoDeTexto id={`${id}-cidade`} rotulo="Cidade" icone={Building2} maxLength={100} value={cidade} erro={erroDo("cidade")} onChange={(e) => { setCidade(e.target.value); limparErro("cidade"); }} />
              <CampoDeSelecao id={`${id}-uf`} className={estilos.uf} rotulo="UF"valor={uf} erro={erroDo("uf")} placeholder="UF" aoMudar={(v) => { setUf(v); limparErro("uf"); }} opcoes={ufs.map((u) => ({ value: u, label: u }))} />
            </div>
            <CampoDeTexto id={`${id}-logradouro`} rotulo="Endereço" icone={MapPin} maxLength={200} value={logradouro} erro={erroDo("logradouro")} placeholder="Rua, avenida…" onChange={(e) => { setLogradouro(e.target.value); limparErro("logradouro"); }} />
            <CampoDeTexto id={`${id}-numero`} rotulo="Número" icone={Hash} maxLength={20} value={numero} erro={erroDo("numero")} onChange={(e) => { setNumero(e.target.value); limparErro("numero"); }} />
            <CampoDeTexto id={`${id}-bairro`} rotulo="Bairro" icone={MapPinned} maxLength={100} value={bairro} erro={erroDo("bairro")} onChange={(e) => { setBairro(e.target.value); limparErro("bairro"); }} />
            <CampoDeTexto id={`${id}-complemento`} rotulo="Complemento" icone={House} maxLength={100} value={complemento} erro={erroDo("complemento")} placeholder="Sala, galpão, referência" onChange={(e) => { setComplemento(e.target.value); limparErro("complemento"); }} />
          </div>
          <CampoPadrao id={`${id}-observacao`} rotulo="Observação" erro={erroDo("observacoes")}>
            <textarea id={`${id}-observacao`} className={`${m.entrada} ${estilos.observacao}`} rows={1} maxLength={2000} value={observacoes} aria-invalid={erroDo("observacoes") ? true : undefined}
              placeholder="Prazos, pedido mínimo, regras de entrega…" onChange={(e) => { setObservacoes(e.target.value); limparErro("observacoes"); }} />
          </CampoPadrao>
        </>}
      </div>
    </ModalPadrao>
  );
}
