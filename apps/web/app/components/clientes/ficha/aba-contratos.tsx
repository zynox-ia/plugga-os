"use client";

import type { ContractSummary } from "@plugga/shared";
import { CalendarClock, Download, FileText, MailCheck, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { PopupPadrao } from "../base/popup-padrao";
import estilos from "./aba-contratos.module.css";
import { useContratosDoCliente } from "./contratos-dados";
import { dataDoContrato, linhaDeSituacao, resumoDosContratos, SITUACAO_DO_CONTRATO, vigenciaDoContrato } from "./contratos-situacao";
import { NovoContratoModal } from "./novo-contrato-modal";
import type { PropsDaAba } from "./tipos";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

function Selo({ status }: { status: ContractSummary["status"] }) {
  const situacao = SITUACAO_DO_CONTRATO[status];
  return <span className={estilos.selo} data-tom={situacao.tom}><i aria-hidden="true" />{situacao.rotulo}</span>;
}

/** CRM / 05E · Contratos (Figma 230:74891 desktop, 230:75218 mobile). Só mostra o que a API de contratos devolve. */
export function AbaContratos({ cliente, definirAcaoDoCabecalho }: PropsDaAba) {
  const { estado, recarregar } = useContratosDoCliente(cliente.id);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [novoAberto, setNovoAberto] = useState(false);
  const [excluindo, setExcluindo] = useState<ContractSummary | null>(null);

  useEffect(() => {
    definirAcaoDoCabecalho({ rotulo: "Novo contrato", icone: Plus, aoClicar: () => setNovoAberto(true) });
    return () => definirAcaoDoCabecalho(null);
  }, [definirAcaoDoCabecalho]);

  const contratos = estado.situacao === "pronto" ? estado.contratos : [];
  const selecionado = contratos.find((contrato) => contrato.id === escolhido) ?? contratos[0] ?? null;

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
              {contratos.map((contrato) => {
                const atual = contrato.id === selecionado.id;
                return (
                  <li key={contrato.id}>
                    <button type="button" className={estilos.cartao} aria-current={atual ? "true" : undefined} data-contrato={contrato.id} onClick={() => setEscolhido(contrato.id)}>
                      <span className={estilos.cartaoTopo}>
                        <span className={estilos.cartaoData} title="Criado em">{dataDoContrato(contrato.createdAt)}</span>
                        <Selo status={contrato.status} />
                      </span>
                      <span className={estilos.cartaoTitulo}>{vigenciaDoContrato(contrato)}</span>
                      {contrato.ownerName ? <span className={estilos.cartaoResponsavel}>{contrato.ownerName}</span> : null}
                      <span className={estilos.cartaoRodape}>{linhaDeSituacao(contrato)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={estilos.detalhe} aria-label="Detalhe do contrato" data-contrato-aberto={selecionado.id}>
            <div className={estilos.detalheTopo}>
              <div className={estilos.detalheTitulo}>
                <span className={estilos.detalheIcone} aria-hidden="true"><FileText size={22} {...ICONE} /></span>
                <div className={estilos.detalheTexto}>
                  <h3>{vigenciaDoContrato(selecionado)}</h3>
                  <p>Criado em {dataDoContrato(selecionado.createdAt)}{selecionado.ownerName ? ` · Responsável ${selecionado.ownerName}` : ""}</p>
                </div>
              </div>
              <div className={estilos.detalheSituacao}>
                <Selo status={selecionado.status} />
                <div className={estilos.detalheAcoes}>
                  <button type="button" className={estilos.botaoDeIcone} aria-label="Baixar PDF" title="Este contrato não tem PDF anexado: a API ainda não guarda o arquivo." disabled><Download size={16} {...ICONE} /></button>
                  <button type="button" className={estilos.botaoDeIcone} data-perigo="true" aria-label="Excluir contrato" onClick={() => setExcluindo(selecionado)}><Trash2 size={16} {...ICONE} /></button>
                </div>
              </div>
            </div>
            <hr className={estilos.divisor} />
            <dl className={estilos.dados}>
              <div className={estilos.dado}><dt>Assinado em</dt><dd>{dataDoContrato(selecionado.signedAt) ?? "—"}</dd></div>
              <div className={estilos.dado}><dt><span className={estilos.rotuloLongo}>Início da vigência</span><span className={estilos.rotuloCurto}>Início</span></dt><dd>{dataDoContrato(selecionado.startsAt) ?? "—"}</dd></div>
              <div className={estilos.dado}><dt><span className={estilos.rotuloLongo}>Fim da vigência</span><span className={estilos.rotuloCurto}>Fim</span></dt><dd>{dataDoContrato(selecionado.endsAt) ?? "—"}</dd></div>
            </dl>
            {selecionado.nextActionAt || selecionado.nextActionNote ? (
              <div className={estilos.proxima}>
                <div className={estilos.proximaTopo}>
                  <span className={estilos.pilula}><CalendarClock size={14} {...ICONE} />Próxima ação</span>
                  {selecionado.nextActionAt ? <span className={estilos.proximaData}>Prevista para {dataDoContrato(selecionado.nextActionAt)}</span> : null}
                </div>
                {selecionado.nextActionNote ? <p className={estilos.proximaNota}>{selecionado.nextActionNote}</p> : null}
              </div>
            ) : null}
            {selecionado.status === "aguardando_assinatura" ? (
              <div className={estilos.acaoDoDocumento}>
                <button type="button" className={estilos.botaoDoDocumento} disabled title="O reenvio de lembrete não está disponível."><MailCheck size={14} {...ICONE} />Reenviar lembrete</button>
              </div>
            ) : selecionado.status === "ativo" || selecionado.status === "vencendo" || selecionado.status === "encerrado" ? (
              <div className={estilos.acaoDoDocumento}>
                <button type="button" className={estilos.botaoDoDocumento} disabled title="Este contrato não tem PDF anexado."><Download size={14} {...ICONE} />Baixar PDF</button>
              </div>
            ) : null}
          </section>
        </>
      )}

      {novoAberto ? <NovoContratoModal cliente={cliente} aoFechar={() => setNovoAberto(false)} aoCriar={() => { setNovoAberto(false); recarregar(); }} /> : null}
      {excluindo ? (
        <PopupPadrao
          titulo="Excluir contrato?"
          mensagem="O contrato sai da ficha do cliente."
          registros={[{ titulo: vigenciaDoContrato(excluindo), detalhe: `${SITUACAO_DO_CONTRATO[excluindo.status].rotulo} · criado em ${dataDoContrato(excluindo.createdAt)}` }]}
          rotuloDoVoltar="Cancelar"
          rotuloDaAcao="Excluir"
          aoConfirmar={() => undefined}
          acaoDesabilitada
          aoVoltar={() => setExcluindo(null)}
        />
      ) : null}
    </div>
  );
}

