"use client";

import type { ClientDetail, ClientSelectionResponse } from "@plugga/shared";
import { ArrowRight, Banknote, Building, Calendar, Check, ClipboardList, FileText, IdCard, Sparkles, Upload, User, X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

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
  { longo: "A leitura por IA ainda não está disponível.", curto: "A leitura por IA ainda não está disponível." },
  { longo: "Preencha os dados e confirme.", curto: "Preencha os dados e confirme." },
];

const PDF_INDISPONIVEL = "O envio do PDF e a leitura por IA ainda não estão disponíveis. O contrato é criado sem arquivo.";

/** Só quando o modal abre pela lista de Contratos: busca o cliente e carrega o cadastro dele. */
function EscolhaDoCliente({ id, cliente, erro, aoEscolher }: {
  id: string;
  cliente: ClientDetail | null;
  erro: string | null;
  aoEscolher: (cliente: ClientDetail | null) => void;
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
    const resposta = await enviar<ClientDetail>(`/api/clientes/${encodeURIComponent(clienteId)}`, "GET");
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
function PropostaDeOrigem({ id, clienteId }: { id: string; clienteId: string }) {
  const dadosComerciais = useDadosComerciais(clienteId);
  const [proposta, setProposta] = useState("");
  const opcoes = useMemo(
    () => (dadosComerciais.dados.estado === "pronto"
      ? dadosComerciais.dados.propostas.map(({ proposta: item }) => ({ value: item.id, label: `${item.code} · ${item.content.title}`, icone: ClipboardList }))
      : []),
    [dadosComerciais.dados],
  );
  return (
    <>
      <CampoDeSelecao id={id} rotulo="Proposta de origem" icone={ClipboardList} opcoes={opcoes} valor={proposta} aoMudar={setProposta} placeholder="Selecionar" />
      {proposta ? <p className={estilos.aviso} role="status">A proposta ainda não é gravada no contrato.</p> : null}
    </>
  );
}

/**
 * CRM / 05E · Novo contrato (Figma 330:336370 Enviar PDF · 330:339923 Análise com IA · 333:341206 Revisão; mobile 330:337128 / 330:340695 / 333:342057).
 * Um só modal para a ficha (cliente fixo) e para a lista de Contratos (escolhe o cliente). As áreas de PDF e de IA do desenho existem,
 * mas dizem que ainda não estão disponíveis: a API não guarda arquivo nem lê contrato.
 */
export function NovoContratoModal({ cliente: clienteFixo, aoFechar, aoCriar }: { cliente?: ClientDetail; aoFechar: () => void; aoCriar: () => void }) {
  const id = useId();
  const [passo, setPasso] = useState(0);
  const [clienteEscolhido, setClienteEscolhido] = useState<ClientDetail | null>(null);
  const [erroDoCliente, setErroDoCliente] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [usouOPdf, setUsouOPdf] = useState(false);
  const [valor, setValor] = useState("");
  const [assinarAte, setAssinarAte] = useState("");
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const cliente = clienteFixo ?? clienteEscolhido;
  const ehPj = cliente?.personType !== "pf";
  const contratante = cliente?.legalName ?? cliente?.name ?? "";
  const documento = cliente?.document ? mascaraDocumento(cliente.document, cliente.personType) : "";

  function avancar() {
    if (!cliente) { setErroDoCliente("Escolha o cliente."); return; }
    setPasso(passo + 1);
  }

  async function criar() {
    if (criando || !cliente) return;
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
                aoEscolher={(escolhido) => { setClienteEscolhido(escolhido); setErroDoCliente(null); }} />
            )}
            <CampoPadrao id={`${id}-nome`} rotulo="Nome do contrato" icone={FileText}>
              <input id={`${id}-nome`} className={`${base.entrada} ${estilos.entrada}`} value={nome} maxLength={200} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
            </CampoPadrao>
            <button type="button" className={estilos.zona}
              onClick={() => setUsouOPdf(true)}
              onDragOver={(evento) => evento.preventDefault()}
              onDrop={(evento) => { evento.preventDefault(); setUsouOPdf(true); }}>
              <span className={estilos.zonaIcone} aria-hidden="true"><Upload size={22} {...ICONE} /></span>
              <span className={estilos.zonaTitulo}>Arraste o contrato em PDF aqui</span>
              <span className={estilos.zonaTexto}>ou clique para selecionar · PDF até 25 MB</span>
              <span className={estilos.chip}><Sparkles size={14} {...ICONE} /><span><span className={estilos.soDesktop}>A IA lê o PDF e preenche os dados do contrato</span><span className={estilos.soMobile}>A IA lê o PDF e preenche os dados</span></span></span>
            </button>
            {usouOPdf ? <p className={estilos.aviso} role="status">{PDF_INDISPONIVEL}</p> : null}
          </>
        ) : null}

        {passo === 1 ? (
          <div className={estilos.analise}>
            <span className={estilos.documento} aria-hidden="true"><i /><b /><b /><b /><b /><b /><b /><u /></span>
            <div className={estilos.analiseTexto}>
              <h3>Análise com IA ainda não disponível</h3>
              <p>Nada foi lido. Preencha os dados na revisão.</p>
            </div>
          </div>
        ) : null}

        {passo === 2 && cliente ? (
          <>
            <div className={estilos.concluida}>
              <span className={estilos.concluidaIcone} aria-hidden="true"><Sparkles size={16} {...ICONE} /></span>
              <div>
                <strong>Análise com IA ainda não disponível</strong>
                <small>Os dados abaixo não vieram do PDF. Confira antes de criar.</small>
              </div>
            </div>
            <div className={estilos.grade}>
              <CampoPadrao id={`${id}-nome-final`} rotulo="Nome do contrato" icone={FileText} className={estilos.larga}>
                <input id={`${id}-nome-final`} className={base.entrada} value={nome} maxLength={200} placeholder="Ex.: Ampliação · 20 kWp" autoComplete="off" onChange={(evento) => setNome(evento.target.value)} />
              </CampoPadrao>
              <CampoPadrao id={`${id}-contratante`} rotulo="Contratante" icone={ehPj ? Building : User} className={estilos.larga}>
                <input id={`${id}-contratante`} className={base.entrada} value={contratante} readOnly />
              </CampoPadrao>
              <CampoPadrao id={`${id}-documento`} rotulo={ehPj ? "CNPJ" : "CPF"} icone={IdCard} className={estilos.documentoDoCampo}>
                <input id={`${id}-documento`} className={base.entrada} value={documento} placeholder="Não informado" readOnly />
              </CampoPadrao>
              <CampoPadrao id={`${id}-valor`} rotulo="Valor (R$)" icone={Banknote}>
                <input id={`${id}-valor`} className={base.entrada} inputMode="numeric" value={valor} placeholder="R$ 0,00" autoComplete="off" onChange={(evento) => setValor(mascaraDeValor(evento.target.value))} />
              </CampoPadrao>
              <CampoPadrao id={`${id}-assinar-ate`} rotulo="Assinar até" icone={Calendar}>
                <CampoDeData id={`${id}-assinar-ate`} rotulo="Assinar até" valor={assinarAte} aoMudar={setAssinarAte} semCaixa classeDaEntrada={base.entrada} mostrarErro={false} />
              </CampoPadrao>
              <div className={estilos.propostaDoCampo}>
                <PropostaDeOrigem id={`${id}-proposta`} clienteId={cliente.id} />
              </div>
            </div>
            {erro ? <p className={estilos.erro} role="alert">{erro}</p> : null}
          </>
        ) : null}
      </div>

      <div className={estilos.rodape}>
        {passo === 0 ? (
          <FecharModal>{(fechar) => <button type="button" className={base.texto} onClick={fechar}>Cancelar</button>}</FecharModal>
        ) : (
          <button type="button" className={base.texto} disabled={criando} onClick={() => setPasso(passo - 1)}>Voltar</button>
        )}
        {ultimo ? (
          <button type="button" className={`${base.primario} ${estilos.principal}`} disabled={criando} onClick={() => void criar()}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{criando ? "Criando…" : "Criar contrato"}
          </button>
        ) : (
          <button type="button" className={`${base.primario} ${estilos.principal}`} onClick={avancar}>
            {passo === 0
              ? <><Sparkles size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Analisar com IA</>
              : <><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Revisar dados</>}
          </button>
        )}
      </div>
    </Modal>
  );
}
