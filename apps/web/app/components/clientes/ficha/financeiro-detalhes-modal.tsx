"use client";

import { Banknote, CircleCheck, Download, FileText, Trash2 } from "lucide-react";

import { valorEmReais } from "../../../lib/compras";
import { ModalPadrao, estilosDoModal } from "../base/modal-padrao";
import {
  ROTULO_DA_FORMA,
  ROTULO_DO_ANEXO,
  arquivoParaBaixar,
  dataEmManaus,
  diaLegivel,
  enderecoDoAnexo,
  situacaoDaCobranca,
  textoDoPrazo,
  type Cobranca,
} from "./financeiro-dados";
import { SeloDaSituacao } from "./financeiro-selo";
import estilos from "./financeiro-detalhes.module.css";
import folha from "./folha-mobile.module.css";

/** Modal "Detalhes da cobrança" (Figma 336:345179 desktop, 336:345925 mobile). */
export function DetalhesDaCobrancaModal({ cobranca, aoExcluir, aoFechar }: {
  cobranca: Cobranca;
  aoExcluir: () => void;
  aoFechar: () => void;
}) {
  const { resumo: c, detalhe } = cobranca;
  const situacao = situacaoDaCobranca(c);
  const prazo = textoDoPrazo(c);
  const arquivo = arquivoParaBaixar(detalhe);
  // O histórico da API vem do mais recente ao mais antigo; a tela conta do primeiro ao último.
  const historico = [...(detalhe?.linhaDoTempo ?? [])].reverse();

  return (
    <ModalPadrao
      titulo={c.descricao}
      subtitulo={[c.codigo, c.projeto?.nome].filter(Boolean).join(" · ")}
      icone={Banknote}
      cabecalho="grande"
      larguraDoModal={512}
      aoFechar={aoFechar}
      className={`${folha.folha} ${estilos.modal}`}
      rodape={<>
        <button type="button" className={estilos.excluir} aria-label={`Excluir ${c.descricao}`} onClick={aoExcluir}>
          <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
          {arquivo
            ? <a className={`${estilosDoModal.secundario} ${estilos.secundario}`} href={enderecoDoAnexo(arquivo)} download={arquivo.nome}><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Baixar {ROTULO_DO_ANEXO[arquivo.tipo] ?? "arquivo"}</a>
            : <button type="button" className={`${estilosDoModal.secundario} ${estilos.secundario}`}><Download size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Baixar boleto</button>}
          {/* O recebimento pede conta corrente e data, que o Figma não desenha: sem ação por enquanto. */}
          {situacao !== "paga"
            ? <button type="button" className={`${estilosDoModal.primario} ${estilos.primario}`}><CircleCheck size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Marcar como paga</button>
            : null}
      </>}
    >
      <div className={estilos.conteudo}>
        <section className={estilos.valor} aria-label="Valor da cobrança">
          <div className={estilos.valorTexto}>
            <span>Valor da parcela</span>
            <strong data-situacao={situacao}>{valorEmReais(c.valor)}</strong>
          </div>
          <div className={estilos.valorSituacao}>
            <SeloDaSituacao situacao={situacao} />
            {prazo && situacao !== "paga" ? <span data-situacao={situacao}>{prazo}</span> : null}
          </div>
        </section>

        <dl className={estilos.dados}>
          <div><dt>Vencimento</dt><dd>{diaLegivel(c.vencimento)}</dd></div>
          <div><dt>Forma de pagamento</dt><dd>{detalhe?.forma ? ROTULO_DA_FORMA[detalhe.forma] : "—"}</dd></div>
          <div><dt>Contrato</dt><dd>—</dd></div>
          <div><dt>Parcela</dt><dd>—</dd></div>
        </dl>

        <section className={estilos.linhaDigitavel} aria-label="Linha digitável do boleto">
          <div>
            <span>Linha digitável do boleto</span>
            <button type="button"><FileText size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Copiar</button>
          </div>
          <strong>—</strong>
        </section>

        {historico.length ? <section className={estilos.historico} aria-labelledby="historico-da-cobranca">
          <h3 id="historico-da-cobranca">Histórico</h3>
          <ul>
            {historico.map((evento) => <li key={`${evento.tipo}-${evento.em}`}>
              <i data-tom={evento.tipo === "cancelado" ? "erro" : "ok"} aria-hidden="true" />
              <span>{evento.resumo}</span>
              <time dateTime={evento.em}>{dataEmManaus(evento.em)}</time>
            </li>)}
          </ul>
        </section> : null}
      </div>
    </ModalPadrao>
  );
}
