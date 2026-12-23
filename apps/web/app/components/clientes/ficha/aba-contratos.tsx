"use client";

import { Check, Clock, Download, FileText, MailCheck, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { deleteContract } from "../../../lib/commercial-client";
import { estilosDoModal } from "../base/modal-padrao";
import { PopupPadrao } from "../base/popup-padrao";
import estilos from "./aba-contratos.module.css";
import { useContratosDoCliente } from "./contratos-dados";
import {
  dataOuTraco, estaAssinado, etapasDaAssinatura, linhaDeSituacao, paraTela, resumoDosContratos, SEM_DADO, SITUACAO_DO_CONTRATO, valorDoContrato,
  type ContratoDaTela,
} from "./contratos-situacao";
import { NovoContratoModal } from "./novo-contrato-modal";
import type { PropsDaAba } from "./tipos";
import { permissoesNoCrm } from "../../../lib/negocios";
import { useSessionUser } from "../../../lib/use-session-user";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function Selo({ status }: { status: ContratoDaTela["status"] }) {
  const situacao = SITUACAO_DO_CONTRATO[status];
  return <span className={estilos.selo} data-tom={situacao.tom}><i aria-hidden="true" />{situacao.rotulo}</span>;
}

const tituloDoContrato = (contrato: ContratoDaTela) => contrato.titulo ?? SEM_DADO;
const codigoDoContrato = (contrato: ContratoDaTela) => contrato.codigo ?? SEM_DADO;

/** Assinatura Autentic (Figma 330:334503): estados reais; as datas de cada etapa dependem da API. */
function AssinaturaAutentic({ contrato }: { contrato: ContratoDaTela }) {
  const { etapas, resumo } = etapasDaAssinatura(contrato);
  return (
    <div className={estilos.assinatura}>
      <div className={estilos.assinaturaTopo}>
        <span className={estilos.pilula}><ShieldCheck size={14} {...ICONE} />Autentic</span>
        <span className={estilos.assinaturaResumo}>{resumo}</span>
      </div>
      <ol className={estilos.etapas}>
        {etapas.map((etapa, indice) => (
          <li key={etapa.id} className={estilos.etapa} data-estado={etapa.estado}>
            <span className={estilos.etapaIcone} aria-hidden="true">{etapa.estado === "feita" ? <Check size={14} {...ICONE} /> : <Clock size={14} {...ICONE} />}</span>
            <span className={estilos.etapaTexto}><strong>{etapa.rotulo}</strong><small>{etapa.legenda}</small></span>
            {indice < etapas.length - 1 ? <span className={estilos.etapaLinha} data-feita={etapa.estado === "feita" && etapas[indice + 1]!.estado === "feita" ? "true" : undefined} aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** CRM / 05E · Contratos (Figma 230:74891 desktop, 230:75218 mobile, 330:334849 aguardando). O que a API ainda não devolve sai como "—". */
export function AbaContratos({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const { estado, recarregar } = useContratosDoCliente(cliente.id);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [novoAberto, setNovoAberto] = useState(false);
  const [excluindo, setExcluindo] = useState<ContratoDaTela | null>(null);
  const [erroDaExclusao, setErroDaExclusao] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);
  const { usuario } = useSessionUser();
  const pode = permissoesNoCrm(usuario?.acesso, "crm.contratos");

  function fecharExclusao() { setExcluindo(null); setErroDaExclusao(null); }

  /** DELETE /commercial/contracts/:id (a API só aceita contrato em rascunho): a resposta dela vira o aviso do pop-up. */
  async function excluirContrato(contrato: ContratoDaTela) {
    if (apagando) return;
    setApagando(true);
    setErroDaExclusao(null);
    const resposta = await deleteContract(contrato.id);
    setApagando(false);
    if (!resposta.ok) { setErroDaExclusao(resposta.message || "Não foi possível excluir o contrato."); return; }
    setEscolhido(null);
    fecharExclusao();
    recarregar();
  }

  useEffect(() => {
    if (!pode.criar) return;
    definirAcaoDoCabecalho({ rotulo: "Novo contrato", icone: Plus, aoClicar: () => setNovoAberto(true) });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho, pode.criar]);

  const contratos = estado.situacao === "pronto" ? estado.contratos.map(paraTela) : [];
  const selecionado = contratos.find((contrato) => contrato.id === escolhido) ?? contratos[0] ?? null;
  const assinado = selecionado ? estaAssinado(selecionado.status) : false;

  return (
    <div className={estilos.raiz} data-aba-contratos>
      {estado.situacao === "carregando" ? (
        <div className={estilos.estado} role="status"><p className={estilos.estadoTexto}>Carregando contratos…</p></div>
      ) : estado.situacao === "erro" ? (
        <div className={estilos.estado} role="alert">
          <h2 className={estilos.estadoTitulo}>Não foi possível carregar</h2>
          <p className={estilos.estadoTexto}>{estado.mensagem}</p>
          <button type="button" className={estilos.tentar} onClick={recarregar}>Tentar de novo</button>
        </div>
      ) : !selecionado ? (
        <div className={estilos.estado}>
          <span className={estilos.estadoIcone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
          <h2 className={estilos.estadoTitulo}>Nenhum contrato ainda</h2>
          <p className={estilos.estadoTexto}>Os contratos deste cliente aparecem aqui.</p>
        </div>
      ) : (
        <>
          <section className={estilos.lista} aria-label="Contratos do cliente">
            <div className={estilos.listaTitulo}>
              <h2>Contratos do cliente</h2>
              <p>{resumoDosContratos(contratos)}</p>
            </div>
            <ul className={estilos.cartoes}>
              {contratos.map((contrato) => (
                <li key={contrato.id}>
                  <button type="button" className={estilos.cartao} aria-current={contrato.id === selecionado.id ? "true" : undefined} data-contrato={contrato.id} onClick={() => setEscolhido(contrato.id)}>
                    <span className={estilos.cartaoTopo}>
                      <span className={estilos.cartaoCodigo}>{codigoDoContrato(contrato)}</span>
                      <Selo status={contrato.status} />
                    </span>
                    <span className={estilos.cartaoTitulo}>{tituloDoContrato(contrato)}</span>
                    <span className={estilos.cartaoValor}>{valorDoContrato(contrato)}</span>
                    <span className={estilos.cartaoRodape}>{linhaDeSituacao(contrato)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className={estilos.detalhe} aria-label="Detalhe do contrato" data-contrato-aberto={selecionado.id}>
            <div className={estilos.detalheTopo}>
              <div className={estilos.detalheTitulo}>
                <span className={estilos.detalheIcone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
                <div className={estilos.detalheTexto}>
                  <h3>{tituloDoContrato(selecionado)}</h3>
                  <p>{codigoDoContrato(selecionado)} · Vinculado ao {selecionado.projeto ?? SEM_DADO}</p>
                </div>
              </div>
              <div className={estilos.detalheSituacao}>
                <Selo status={selecionado.status} />
                <div className={estilos.detalheAcoes}>
                  <button type="button" className={estilos.botaoDeIcone} aria-label="Baixar contrato"><Download size={16} {...ICONE} /></button>
                  {pode.excluir ? <button type="button" className={estilos.botaoDeIcone} data-perigo="true" aria-label="Excluir contrato" onClick={() => setExcluindo(selecionado)}><Trash2 size={16} {...ICONE} /></button> : null}
                </div>
              </div>
            </div>
            <hr className={estilos.divisor} />
            <div className={estilos.valores}>
              <div className={estilos.valor}>
                <span>Valor do contrato</span>
                <strong>{valorDoContrato(selecionado)}</strong>
              </div>
              <hr className={estilos.divisorDeValores} />
              <dl className={estilos.dados}>
                <div className={estilos.dado}><dt>{assinado ? "Assinado em" : "Enviado em"}</dt><dd>{assinado ? dataOuTraco(selecionado.signedAt) : dataOuTraco(selecionado.enviadoEm)}</dd></div>
                <div className={estilos.dado}><dt>Proposta</dt><dd>{selecionado.proposta ?? SEM_DADO}</dd></div>
                <div className={estilos.dado}><dt>Projeto</dt><dd>{selecionado.projeto ?? SEM_DADO}</dd></div>
              </dl>
            </div>
            <AssinaturaAutentic contrato={selecionado} />
            <div className={estilos.documento}>
              <div className={estilos.arquivo}>
                <span className={estilos.arquivoIcone} aria-hidden="true"><FileText size={18} {...ICONE} /></span>
                <div className={estilos.arquivoTexto}>
                  <strong>{selecionado.arquivo ?? SEM_DADO}</strong>
                  <small>{assinado ? `PDF assinado · ${dataOuTraco(selecionado.signedAt)}` : `Enviado pelo Autentic · ${dataOuTraco(selecionado.enviadoEm)}`}</small>
                </div>
              </div>
              {assinado ? (
                <button type="button" className={estilos.botaoDoDocumento}><Download size={14} {...ICONE} />Baixar PDF</button>
              ) : selecionado.status === "aguardando_assinatura" ? (
                <button type="button" className={estilos.botaoDoDocumento} data-tamanho="alto"><MailCheck size={14} {...ICONE} />Reenviar lembrete</button>
              ) : null}
            </div>
          </section>
        </>
      )}

      {novoAberto ? <NovoContratoModal cliente={cliente} aoFechar={() => setNovoAberto(false)} aoCriar={() => { setNovoAberto(false); recarregar(); }} /> : null}
      {excluindo ? (
        <PopupPadrao
          titulo={`Excluir ${excluindo.codigo ?? "contrato"}?`}
          mensagem={<>O contrato sai da ficha do cliente.<br />O envio pelo Autentic será cancelado.</>}
          registros={[{ titulo: `${codigoDoContrato(excluindo)} · ${tituloDoContrato(excluindo)}`, detalhe: `${valorDoContrato(excluindo)} · ${SITUACAO_DO_CONTRATO[excluindo.status].rotulo}` }]}
          rotuloDoVoltar="Cancelar"
          rotuloDaAcao="Excluir"
          aoConfirmar={() => void excluirContrato(excluindo)}
          acaoDesabilitada={apagando}
          aoVoltar={fecharExclusao}
        >
          {erroDaExclusao ? <p className={`${estilosDoModal.aviso} ${estilosDoModal.avisoErro}`} role="alert">{erroDaExclusao}</p> : null}
        </PopupPadrao>
      ) : null}
    </div>
  );
}
