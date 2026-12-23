"use client";

import { Ban, Banknote, Download, FileText, Hash, IdCard, Paperclip, Pencil, Plus, Tag, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { diaCurto, valorEmReais } from "../../../lib/compras";
import { notaDaApi, ROTULO_DA_EMPRESA_NA_NOTA, type NotaFiscal } from "../../../lib/notas-fiscais";
import { enderecoDoArquivoDaNota, obterNota } from "../../../lib/notas-fiscais-api";
import { chaveEmGrupos, quantosArquivos, rotuloDoDownload, seloDaNota, tituloDaNota } from "../../../lib/notas-fiscais-janelas";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FecharModal, Modal } from "../../modal";
import { BarrasDaJanela } from "./barras-da-janela";
import estilos from "./detalhes-da-nota-janela.module.css";

type Carregada = { nota: NotaFiscal; categoria: string | null };

/**
 * Detalhes da nota (Figma 05E): topo em degradê com o selo (Emitida ou Recebida e o dia), "NFS-e nº 1042", a empresa e a série, e o cartão do valor
 * com o código de barras; embaixo, o cliente ou fornecedor, o lançamento (código e etapa), a categoria do lançamento e a chave. O rodapé tem o clipe
 * com a contagem de arquivos, "Cancelar nota", "Editar" e "Baixar PDF" (ou XML). Só mostra o que `nota.pode` e o estado permitem; quem cancela, edita e
 * vincula é a página (`aoCancelar`, `aoEditar`, `aoVincular`: a janela de detalhes não fecha sozinha ao chamá-los). Sem histórico visível.
 */
export function DetalhesDaNotaJanela({ notaId, aoFechar, aoEditar, aoCancelar, aoVincular }: {
  notaId: string;
  aoFechar: () => void;
  aoEditar: (nota: NotaFiscal) => void;
  aoCancelar: (nota: NotaFiscal) => void;
  aoVincular: (nota: NotaFiscal) => void;
}) {
  const [leitura, setLeitura] = useState<Carregada | "carregando" | { erro: string }>("carregando");
  const carregar = useCallback((sinal?: AbortSignal) => {
    setLeitura("carregando");
    void obterNota(notaId, sinal).then((r) => {
      if (sinal?.aborted) return;
      setLeitura(r.ok ? { nota: notaDaApi(r.dados), categoria: r.dados.lancamento?.categoria ?? null } : { erro: r.erro.mensagem });
    });
  }, [notaId]);
  useEffect(() => {
    const aborto = new AbortController();
    carregar(aborto.signal);
    return () => aborto.abort();
  }, [carregar]);

  return <Modal rotulo="Detalhes da nota" largura="media" className={`${m.dialogo} ${estilos.janela}`} saidaAnimada={false} aoFechar={aoFechar}>
    {typeof leitura === "object" && "nota" in leitura
      ? <Conteudo {...leitura} aoEditar={aoEditar} aoCancelar={aoCancelar} aoVincular={aoVincular} />
      : <Espera leitura={leitura} aoTentarDeNovo={() => carregar()} />}
  </Modal>;
}

/** Enquanto a nota não chegou (ou se a leitura falhou): o mesmo topo, com o aviso no lugar dos dados. */
function Espera({ leitura, aoTentarDeNovo }: { leitura: "carregando" | { erro: string }; aoTentarDeNovo: () => void }) {
  return <>
    <div className={`${estilos.topo} ${estilos.topoVazio}`}>
      <div className={estilos.linha}>
        <span />
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </div>
    </div>
    <div className={estilos.espera} role={leitura === "carregando" ? "status" : "alert"}>
      {leitura === "carregando" ? <p>Carregando a nota…</p> : <>
        <p>{leitura.erro}</p>
        <button type="button" className={m.secundario} onClick={aoTentarDeNovo}>Tentar de novo</button>
      </>}
    </div>
  </>;
}

function Conteudo({ nota, categoria, aoEditar, aoCancelar, aoVincular }: Carregada & {
  aoEditar: (nota: NotaFiscal) => void;
  aoCancelar: (nota: NotaFiscal) => void;
  aoVincular: (nota: NotaFiscal) => void;
}) {
  const selo = seloDaNota(nota);
  const download = rotuloDoDownload(nota);
  const arquivos = quantosArquivos(nota);
  const contraparte = nota.tipo === "entrada" ? "Cliente" : "Fornecedor";
  const podeEditar = nota.pode.corrigir && !nota.cancelada;
  const podeCancelar = nota.pode.cancelar && !nota.cancelada;
  const podeVincular = podeEditar && nota.tipo === "entrada" && !nota.lancamento;

  return <>
    <div className={estilos.topo}>
      <div className={estilos.linha}>
        <div className={estilos.selos}>
          <span className={estilos.selo} data-tom={selo.tom}><i aria-hidden="true" />{selo.rotulo}</span>
          <span className={estilos.dia}>{selo.dia}</span>
        </div>
        <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </div>
      <div className={estilos.titulo}>
        <span className={estilos.icone} aria-hidden="true"><FileText size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.titulos}>
          <h2>{tituloDaNota(nota)}</h2>
          <p>{ROTULO_DA_EMPRESA_NA_NOTA[nota.empresa]}{nota.serie ? <span className={estilos.soDesktop}> · série {nota.serie}</span> : null}</p>
        </div>
      </div>
      <div className={estilos.valor}>
        <div className={estilos.valorTexto}>
          <span>Valor</span>
          <p><span className="sr-only">Valor: </span>{valorEmReais(nota.valor)}</p>
        </div>
        <BarrasDaJanela className={estilos.barras} />
      </div>
    </div>

    <div className={estilos.corpo}>
      <dl className={estilos.dados}>
        <Linha icone={IdCard} rotulo={contraparte}>{nota.contraparte.nome}</Linha>
        <Linha icone={Banknote} rotulo="Lançamento">
          {nota.lancamento
            ? <span className={estilos.comApoio}><strong>{nota.lancamento.codigo}</strong><small>· {nota.lancamento.situacao}</small></span>
            : podeVincular
              ? <button type="button" className={estilos.vincular} onClick={() => aoVincular(nota)}><Plus size={14} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Vincular lançamento</button>
              : <span className={estilos.vazio}>Sem lançamento</span>}
        </Linha>
        <Linha icone={Tag} rotulo="Categoria">{categoria ?? <span className={estilos.vazio}>{nota.lancamento ? "Sem categoria" : "—"}</span>}</Linha>
        {nota.chaveDeAcesso ? <Linha icone={Hash} rotulo="Chave">{chaveEmGrupos(nota.chaveDeAcesso)}</Linha> : null}
        {nota.cancelada ? <Linha icone={Ban} rotulo="Cancelamento" normal>
          <span className={estilos.cancelamento}>{nota.cancelada.motivo}<small>em {diaCurto(nota.cancelada.em)} por {nota.cancelada.por}</small></span>
        </Linha> : null}
      </dl>
    </div>

    <div className={estilos.rodape} data-com-editar={podeEditar ? "true" : undefined}>
      <span className={estilos.anexos} role="img" aria-label={`Arquivos: ${arquivos}`}>
        <Paperclip size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />{arquivos}
      </span>
      {podeCancelar ? <button type="button" className={estilos.cancelar} onClick={() => aoCancelar(nota)}>
        <X className={estilos.cancelarIcone} size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.cancelarTexto}>Cancelar nota</span>
      </button> : null}
      {podeEditar ? <button type="button" className={`${m.secundario} ${estilos.editar}`} onClick={() => aoEditar(nota)}>
        <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar
      </button> : null}
      {download ? <button type="button" className={`${m.primario} ${estilos.principal}`} onClick={() => window.open(enderecoDoArquivoDaNota(nota.id), "_blank", "noopener")}>
        <Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{download}
      </button> : null}
    </div>
  </>;
}

function Linha({ icone: Icone, rotulo, normal = false, children }: { icone: LucideIcon; rotulo: string; normal?: boolean; children: ReactNode }) {
  return <div className={estilos.linhaDeDados}>
    <dt><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}</dt>
    <dd className={normal ? estilos.normal : undefined}>{children}</dd>
  </div>;
}
