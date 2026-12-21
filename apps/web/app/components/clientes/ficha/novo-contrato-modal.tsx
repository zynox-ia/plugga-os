"use client";

import type { ClientDetail, ClientSelectionResponse } from "@plugga/shared";
import { ArrowRight, Banknote, Building, Calendar, Check, ClipboardList, Clock, FileText, IdCard, Sparkles, Upload, User, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";

import { buscarClientesParaNegocio, enviar } from "../../../lib/clientes";
import { createContract } from "../../../lib/commercial-client";
import { useSessionUser } from "../../../lib/use-session-user";
import { mascaraDeValor, pedidoDoNovoContrato } from "../../contratos/dados-do-novo-contrato";
import { FecharModal, Modal } from "../../modal";
import { estilosDoModal as base, CampoDeSelecao, CampoPadrao } from "../base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { mascaraDocumento } from "../base/mascaras";
import estilos from "./novo-contrato-modal.module.css";
import { useDadosComerciais } from "./projetos-dados";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const PASSOS = [
  { numero: "01", rotulo: "Enviar contrato", curto: "Enviar" },
  { numero: "02", rotulo: "Análise com IA", curto: "Análise" },
  { numero: "03", rotulo: "Revisão", curto: "Revisão" },
] as const;

/** Subtítulo de cada passo: texto do desktop e, quando o Figma encurta, o do mobile. */
const SUBTITULO: readonly { longo: string; curto: string }[] = [
  { longo: "Envie o PDF e a IA preenche os dados.", curto: "Envie o PDF e a IA preenche os dados." },
  { longo: "A IA está lendo o PDF e preenchendo os dados.", curto: "A IA lê o PDF e preenche os dados." },
  { longo: "Revise os dados preenchidos e confirme.", curto: "Revise os dados e confirme." },
];

const PDF_NAO_GUARDADO = "O PDF ainda não é guardado nem lido: por enquanto os dados vêm do cadastro do cliente.";
const LIMITE_DO_PDF = 25 * 1024 * 1024;
const TOTAL_DE_DADOS = 6;

function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

type EstadoDoDado = "ok" | "lendo" | "aguardando";
type DadoEncontrado = { rotulo: string; valor: string | null };

function LinhaDeDado({ dado, estado }: { dado: DadoEncontrado; estado: EstadoDoDado }) {
  return (
    <li className={estilos.linhaDeDado} data-estado={estado}>
      <span className={estilos.dadoRotulo}>{dado.rotulo}</span>
      {estado === "ok" ? <strong className={estilos.dadoValor}>{dado.valor}</strong> : <span className={estilos.dadoCarregando} data-estado={estado} aria-hidden="true" />}
      <span className={estilos.dadoEstado} data-estado={estado} role="img" aria-label={estado === "ok" ? "Encontrado" : estado === "lendo" ? "Lendo" : "Aguardando"}>
        {estado === "ok" ? <Check size={12} {...ICONE} /> : estado === "lendo" ? <Sparkles size={12} {...ICONE} /> : <Clock size={12} {...ICONE} />}
      </span>
    </li>
  );
}

/** Campo da revisão: o rótulo ganha a marca "✦ IA" (ou "Confira") à direita, como no Figma. */
function CampoMarcado({ marca, alerta = false, className = "", children }: { marca: "ia" | "confira"; alerta?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={`${estilos.campoMarcado} ${alerta ? estilos.alerta : ""} ${className}`}>
      {children}
      <span className={estilos.marca} data-tom={marca}>{marca === "ia" ? "✦ IA" : "Confira"}</span>
    </div>
  );
}

/** Só quando o modal abre pela lista de Contratos: busca o cliente e carrega o cadastro dele. */
function EscolhaDoCliente({ id, cliente, erro, aoEscolher, aoCarregar }: {
  id: string;
  cliente: ClientDetail | null;
  erro: string | null;
  aoEscolher: (cliente: ClientDetail | null) => void;
  /** Enquanto o cadastro do cliente escolhido carrega, o modal não avança. */
  aoCarregar: (carregando: boolean) => void;
}) {
  const { usuario } = useSessionUser();
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<ClientSelectionResponse["items"] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    const busca = termo.trim();
    if (cliente || busca.length < 2) { setResultados(null); return; }
    let vivo = true;
    const espera = setTimeout(() => {
      void buscarClientesParaNegocio(busca, usuario?.acesso).then((itens) => { if (vivo) setResultados(itens); });
    }, 250);
    return () => { vivo = false; clearTimeout(espera); };
  }, [termo, cliente, usuario?.acesso]);

  async function escolher(clienteId: string, nome: string) {
    setTermo(nome);
    setResultados(null);
    setFalha(null);
    aoCarregar(true);
    const resposta = await enviar<ClientDetail>(`/api/clientes/${encodeURIComponent(clienteId)}`, "GET");
    aoCarregar(false);
    if (resposta.ok) aoEscolher(resposta.dados);
    else setFalha(resposta.erro.mensagem);
  }

  return (
    <div className={estilos.escolhaDoCliente}>
      <CampoPadrao id={id} rotulo="Cliente" icone={User} erro={falha ?? erro}>
        <input id={id} className={`${base.entrada} ${estilos.entrada}`} role="combobox" aria-expanded={resultados !== null} aria-controls={`${id}-lista`}
          value={cliente?.name ?? termo} placeholder="Buscar por nome, CNPJ/CPF ou contato" autoComplete="off"
          onChange={(evento) => { setTermo(evento.target.value); aoEscolher(null); }} />
      </CampoPadrao>
      {resultados ? (
        <ul className={estilos.resultados} id={`${id}-lista`} role="listbox" aria-label="Clientes encontrados">
          {resultados.length === 0 ? <li className={estilos.semResultado}>Nenhum cliente ativo encontrado.</li> : null}
          {resultados.map((item) => (
            <li key={item.id} role="option" aria-selected={false}>
              <button type="button" onClick={() => void escolher(item.id, item.name)}>
                <strong>{item.name}</strong>
                <small>{[item.documentDisplay, item.primaryContactName, item.city].filter(Boolean).join(" · ") || "Sem documento"}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** As propostas do cliente. A escolha ainda não é gravada no contrato, e o aviso diz isso. */
function PropostaDeOrigem({ id, clienteId, valor, aoMudar }: { id: string; clienteId: string; valor: string; aoMudar: (id: string, rotulo: string) => void }) {
  const dadosComerciais = useDadosComerciais(clienteId);
  const opcoes = useMemo(
    () => (dadosComerciais.dados.estado === "pronto"
      ? dadosComerciais.dados.propostas.map(({ proposta: item }) => ({ value: item.id, label: `${item.code} · ${item.content.title}`, icone: ClipboardList }))
      : []),
    [dadosComerciais.dados],
  );
  return (
    <>
      <CampoDeSelecao id={id} rotulo="Proposta de origem" icone={ClipboardList} opcoes={opcoes} valor={valor} aoMudar={(escolhida) => aoMudar(escolhida, opcoes.find((opcao) => opcao.value === escolhida)?.label ?? "")} placeholder="Selecionar" />
      {valor ? <p className={estilos.aviso} role="status">A proposta ainda não é gravada no contrato.</p> : null}
    </>
  );
}

/**
 * CRM / 05E · Novo contrato (Figma 330:336370 Enviar PDF · 330:339923 Análise com IA · 333:341206 Revisão; mobile 330:337128 / 330:340695 / 333:342057).
 * Um só modal para a ficha (cliente fixo) e para a lista de Contratos (escolhe o cliente). Os três passos são os do Figma.
 * Falta ligar a API que guarda o PDF e lê o contrato: até lá os "dados encontrados" são só os do cadastro do cliente.
 */
export function NovoContratoModal({ cliente: clienteFixo, aoFechar, aoCriar }: { cliente?: ClientDetail; aoFechar: () => void; aoCriar: () => void }) {
  const id = useId();
  const [passo, setPasso] = useState(0);
  const [clienteEscolhido, setClienteEscolhido] = useState<ClientDetail | null>(null);
  const [carregandoCliente, setCarregandoCliente] = useState(false);
  const [erroDoCliente, setErroDoCliente] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const entradaDeArquivo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erroDoArquivo, setErroDoArquivo] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [proposta, setProposta] = useState({ id: "", rotulo: "" });
  const [valor, setValor] = useState("");
  const [assinarAte, setAssinarAte] = useState("");
  const [dataValida, setDataValida] = useState(true);
  const [erroDaData, setErroDaData] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const cliente = clienteFixo ?? clienteEscolhido;
  const ehPj = cliente?.personType !== "pf";
  const contratante = cliente?.legalName ?? cliente?.name ?? "";
  const documento = cliente?.document ? mascaraDocumento(cliente.document, cliente.personType) : "";

  /** Os seis dados do Figma. Só entram como "encontrados" os que existem de verdade (hoje, os do cadastro do cliente). */
  const encontrados: DadoEncontrado[] = [
    { rotulo: "Contratante", valor: contratante || null },
    { rotulo: ehPj ? "CNPJ" : "CPF", valor: documento || null },
    { rotulo: "Objeto", valor: nome.trim() || null },
    { rotulo: "Valor", valor: valor || null },
    { rotulo: "Assinar até", valor: assinarAte ? assinarAte.split("-").reverse().join("/") : null },
    { rotulo: "Proposta", valor: proposta.rotulo || null },
  ];
  const quantosEncontrados = encontrados.filter((dado) => dado.valor).length;
  const primeiroPendente = encontrados.findIndex((dado) => !dado.valor);
  const percentual = Math.round((quantosEncontrados / TOTAL_DE_DADOS) * 100);

  function escolherArquivo(candidato: File | undefined) {
    if (!candidato) return;
    const ehPdf = candidato.type === "application/pdf" || /\.pdf$/i.test(candidato.name);
    if (!ehPdf) { setArquivo(null); setErroDoArquivo("Escolha um arquivo em PDF."); return; }
    if (candidato.size > LIMITE_DO_PDF) { setArquivo(null); setErroDoArquivo("O PDF passa de 25 MB."); return; }
    setErroDoArquivo(null);
    setArquivo(candidato);
  }

  function soltar(evento: DragEvent<HTMLButtonElement>) {
    evento.preventDefault();
    setArrastando(false);
    escolherArquivo(evento.dataTransfer.files[0]);
  }

  function avancar() {
    if (!cliente) { setErroDoCliente("Escolha o cliente."); return; }
    setPasso(passo + 1);
  }

  async function criar() {
    if (criando || !cliente) return;
    // Data digitada pela metade ou inexistente chega vazia: sem este aviso, o contrato nasceria sem o prazo.
    if (!dataValida) { setErroDaData("Informe uma data válida no formato dd/mm/aaaa."); document.getElementById(`${id}-assinar-ate`)?.focus(); return; }
    setCriando(true);
    setErro(null);
    const resposta = await createContract(pedidoDoNovoContrato({ clienteId: cliente.id, nome, valor, assinarAte }));
    setCriando(false);
    if (!resposta.ok) { setErro(resposta.message || "Não foi possível criar o contrato."); return; }
    aoCriar();
  }

  const ultimo = passo === PASSOS.length - 1;

  return (
    <Modal rotulo="Novo contrato" className={estilos.dialogo} saidaAnimada={false} aoFechar={aoFechar}>
      <div className={estilos.alca} aria-hidden="true" />
      <div className={estilos.cabecalho}>
        <span className={estilos.icone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
        <div className={estilos.titulos}>
          <h2>Novo contrato</h2>
          <p><span className={estilos.soDesktop}>{SUBTITULO[passo]!.longo}</span><span className={estilos.soMobile}>{SUBTITULO[passo]!.curto}</span></p>
        </div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
      </div>

      <ol className={estilos.passos} aria-label="Etapas do novo contrato">
        {PASSOS.map((item, indice) => (
          <li key={item.numero} className={estilos.passo} data-estado={indice === passo ? "atual" : indice < passo ? "feito" : "futuro"} aria-current={indice === passo ? "step" : undefined}>
            <span className={estilos.passoNumero}>{item.numero}</span>
            <span className={estilos.passoRotulo}><span className={estilos.rotuloLongo}>{item.rotulo}</span><span className={estilos.rotuloCurto}>{item.curto}</span></span>
          </li>
        ))}
      </ol>

      <div className={estilos.corpo} data-passo={passo + 1}>
        {passo === 0 ? (
          <>
            {clienteFixo ? null : (
              <EscolhaDoCliente id={`${id}-cliente`} cliente={clienteEscolhido} erro={erroDoCliente}
                aoEscolher={(escolhido) => { setClienteEscolhido(escolhido); setErroDoCliente(null); }} aoCarregar={setCarregandoCliente} />
            )}
            <CampoPadrao id={`${id}-nome`} rotulo="Nome do contrato" icone={FileText}>
              <input id={`${id}-nome`} className={`${base.entrada} ${estilos.entrada}`} value={nome} maxLength={200} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
            </CampoPadrao>
            <input ref={entradaDeArquivo} type="file" accept="application/pdf,.pdf" hidden aria-label="Arquivo do contrato em PDF" onChange={(evento) => { escolherArquivo(evento.target.files?.[0]); evento.target.value = ""; }} />
            <button type="button" className={estilos.zona} data-arrastando={arrastando ? "true" : undefined} data-erro={erroDoArquivo ? "true" : undefined}
              onClick={() => entradaDeArquivo.current?.click()}
              onDragOver={(evento) => { evento.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={soltar}>
              <span className={estilos.zonaIcone} aria-hidden="true"><Upload size={22} {...ICONE} /></span>
              <span className={estilos.zonaTitulo}>{arquivo ? "Trocar o PDF" : "Arraste o contrato em PDF aqui"}</span>
              <span className={estilos.zonaTexto}>ou clique para selecionar · PDF até 25 MB</span>
              {arquivo
                ? <span className={estilos.chip}><FileText size={14} {...ICONE} /><span>{arquivo.name}</span><small>{tamanhoLegivel(arquivo.size)}</small></span>
                : <span className={estilos.chip}><Sparkles size={14} {...ICONE} /><span><span className={estilos.soDesktop}>A IA lê o PDF e preenche os dados do contrato</span><span className={estilos.soMobile}>A IA lê o PDF e preenche os dados</span></span></span>}
            </button>
            {erroDoArquivo ? <p className={estilos.erroDoArquivo} role="alert">{erroDoArquivo}</p> : null}
            {arquivo ? <p className={estilos.aviso} role="status">{PDF_NAO_GUARDADO}</p> : null}
          </>
        ) : null}

        {passo === 1 ? (
          <>
            <div className={estilos.analise}>
              <span className={estilos.documento} aria-hidden="true"><i /><b /><b /><b /><b /><b /><b /><u /><s /></span>
              <div className={estilos.analiseTexto}>
                <span className={estilos.analiseArquivo}><FileText size={12} {...ICONE} /><span>{arquivo?.name ?? "—"}</span></span>
                <h3>Lendo o contrato…</h3>
                <p>Identificando partes, valores e prazos.</p>
                <div className={estilos.progresso}>
                  <span className={estilos.barra} role="progressbar" aria-label="Leitura do contrato" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentual}><i style={{ width: `${percentual}%` }} /></span>
                  <span className={estilos.percentual}>{percentual}%</span>
                </div>
              </div>
              <Sparkles size={16} className={estilos.brilhoGrande} {...ICONE} />
              <Sparkles size={10} className={estilos.brilhoPequeno} {...ICONE} />
            </div>
            <div className={estilos.encontrados}>
              <div className={estilos.encontradosTopo}>
                <h3>Dados encontrados</h3>
                <span>{quantosEncontrados} de {TOTAL_DE_DADOS}</span>
              </div>
              <ul className={estilos.listaDeDados} aria-label="Dados encontrados">
                {encontrados.map((dado, indice) => (
                  <LinhaDeDado key={dado.rotulo} dado={dado} estado={dado.valor ? "ok" : indice === primeiroPendente ? "lendo" : "aguardando"} />
                ))}
              </ul>
            </div>
          </>
        ) : null}

        {passo === 2 && cliente ? (
          <>
            <div className={estilos.concluida}>
              <span className={estilos.concluidaIcone} aria-hidden="true"><Check size={16} {...ICONE} /></span>
              <div>
                <strong>Análise concluída</strong>
                <small>{quantosEncontrados} {quantosEncontrados === 1 ? "dado preenchido" : "dados preenchidos"}<span className={estilos.soDesktop}> pela IA</span> · 1 para conferir</small>
              </div>
            </div>
            <div className={estilos.grade}>
              <CampoMarcado marca="ia" className={estilos.larga}>
                <CampoPadrao id={`${id}-nome-final`} rotulo="Nome do contrato" icone={FileText}>
                  <input id={`${id}-nome-final`} className={base.entrada} value={nome} maxLength={200} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
                </CampoPadrao>
              </CampoMarcado>
              <CampoMarcado marca="ia" className={estilos.larga}>
                <CampoPadrao id={`${id}-contratante`} rotulo="Contratante" icone={ehPj ? Building : User}>
                  <input id={`${id}-contratante`} className={base.entrada} value={contratante} readOnly />
                </CampoPadrao>
              </CampoMarcado>
              <CampoMarcado marca="ia" className={estilos.documentoDoCampo}>
                <CampoPadrao id={`${id}-documento`} rotulo={ehPj ? "CNPJ" : "CPF"} icone={IdCard}>
                  <input id={`${id}-documento`} className={base.entrada} value={documento} placeholder="Não informado" readOnly />
                </CampoPadrao>
              </CampoMarcado>
              <CampoMarcado marca="ia" className={estilos.valorDoCampo}>
                <CampoPadrao id={`${id}-valor`} rotulo="Valor (R$)" icone={Banknote}>
                  <input id={`${id}-valor`} className={base.entrada} inputMode="numeric" value={valor} placeholder="R$ 0,00" autoComplete="off" onChange={(evento) => setValor(mascaraDeValor(evento.target.value))} />
                </CampoPadrao>
              </CampoMarcado>
              <CampoMarcado marca="confira" alerta className={estilos.assinarDoCampo}>
                <CampoPadrao id={`${id}-assinar-ate`} rotulo="Assinar até" icone={Calendar} erro={erroDaData}>
                  <CampoDeData id={`${id}-assinar-ate`} rotulo="Assinar até" valor={assinarAte} aoMudar={(data, valida) => { setAssinarAte(data); setDataValida(valida); setErroDaData(null); }} semCaixa classeDaEntrada={base.entrada} mostrarErro={false} />
                </CampoPadrao>
              </CampoMarcado>
              <CampoMarcado marca="ia" className={estilos.propostaDoCampo}>
                <PropostaDeOrigem id={`${id}-proposta`} clienteId={cliente.id} valor={proposta.id} aoMudar={(escolhida, rotulo) => setProposta({ id: escolhida, rotulo })} />
              </CampoMarcado>
            </div>
            {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
          </>
        ) : null}
      </div>

      <div className={estilos.rodape}>
        {passo === 0 ? (
          <FecharModal>{(fechar) => <button type="button" className={base.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
        ) : (
          <button type="button" className={base.texto} disabled={criando} onClick={() => { setPasso(passo - 1); setDataValida(true); setErroDaData(null); }}>Voltar</button>
        )}
        {ultimo ? (
          <button type="button" className={`${base.primario} ${estilos.principal}`} disabled={criando} onClick={() => void criar()}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{criando ? "Criando…" : "Criar contrato"}
          </button>
        ) : (
          <button type="button" className={`${base.primario} ${estilos.principal}`} disabled={carregandoCliente} onClick={avancar}>
            {passo === 0
              ? <><Sparkles size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Analisar com IA</>
              : <><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Revisar dados</>}
          </button>
        )}
      </div>
    </Modal>
  );
}
