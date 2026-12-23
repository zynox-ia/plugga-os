import { ArrowDown, ArrowUp, CircleAlert } from "lucide-react";

import { projetosEmTexto, textoDosProjetosAcima, valorDoCentro, type AnelDoOrcamento, type ResumoDoTopo } from "../../../lib/centro-de-custo-tela";
import { ICONE } from "./pecas-do-centro";
import estilos from "./resumo-dos-projetos.module.css";

const RAIO = 41;
const VOLTA = 2 * Math.PI * RAIO;

/** O anel do orçamento: o que já saiu (verde cheio), depois o a pagar (verde claro) e o resto livre; sem projeto com orçamento, o anel fica vazio. */
function Anel({ anel }: { anel: AnelDoOrcamento | null }) {
  const arco = (pct: number) => `${(pct / 100) * VOLTA} ${VOLTA}`;
  const texto = anel
    ? `Orçamento consumido: ${anel.percentual}%. ${valorDoCentro(anel.comprometido)} de ${valorDoCentro(anel.orcamento)}, dos quais ${valorDoCentro(anel.gasto)} já saíram.`
    : "Nenhum projeto tem orçamento definido.";
  return <div className={estilos.anel} role="img" aria-label={texto}>
    <svg viewBox="0 0 92 92" aria-hidden="true" focusable="false">
      <circle className={estilos.livre} cx="46" cy="46" r={RAIO} />
      {anel && anel.aPagar > 0 ? <circle className={estilos.aPagar} cx="46" cy="46" r={RAIO} strokeDasharray={arco(anel.saiu + anel.aPagar)} transform="rotate(-90 46 46)" /> : null}
      {anel && anel.saiu > 0 ? <circle className={estilos.jaSaiu} cx="46" cy="46" r={RAIO} strokeDasharray={arco(anel.saiu)} transform="rotate(-90 46 46)" /> : null}
    </svg>
    <b aria-hidden="true">{anel ? `${anel.percentual}%` : "—"}</b>
  </div>;
}

/**
 * A faixa do topo (Figma 06A a 06D): o resultado dos projetos, as barras do que entrou e do que saiu, e o anel do orçamento consumido com
 * quantos projetos já passaram dele. Os números são os do servidor para o filtro inteiro.
 */
export function ResumoDosProjetos({ resumo }: { resumo: ResumoDoTopo }) {
  const { anel } = resumo;
  return <section className={estilos.faixa} aria-label="Resumo dos projetos">
    <div className={estilos.resultado}>
      <div className={estilos.total}>
        <span>Resultado dos projetos</span>
        <strong data-tom={resumo.resultado < 0 ? "negativo" : undefined}>{valorDoCentro(resumo.resultado)}</strong>
        <small>{projetosEmTexto(resumo.projetos)}</small>
      </div>
      <div className={estilos.balanca}>
        <div className={estilos.linha}>
          <div className={estilos.nome}><span><ArrowDown size={14} {...ICONE} />Recebido</span><b>{valorDoCentro(resumo.recebido)}</b></div>
          <span className={estilos.trilho} role="img" aria-label={`Recebido ${valorDoCentro(resumo.recebido)}`}><span data-lado="recebido" style={{ width: `${resumo.larguraDoRecebido}%` }} /></span>
        </div>
        <div className={estilos.linha}>
          <div className={estilos.nome}><span><ArrowUp size={14} {...ICONE} />Gasto</span><b>{valorDoCentro(resumo.gasto)}</b></div>
          <span className={estilos.trilho} role="img" aria-label={`Gasto ${valorDoCentro(resumo.gasto)}`}><span data-lado="gasto" style={{ width: `${resumo.larguraDoGasto}%` }} /></span>
        </div>
      </div>
    </div>
    <div className={estilos.orcamento}>
      <Anel anel={anel} />
      <div className={estilos.texto}>
        <strong>Orçamento consumido</strong>
        <span>{anel ? `${valorDoCentro(anel.comprometido)} de ${valorDoCentro(anel.orcamento)}` : "Nenhum projeto com orçamento"}</span>
        {resumo.parcial && anel ? <span>Só dos {projetosEmTexto(anel.projetos)} com orçamento lidos</span> : null}
        {resumo.acima > 0
          ? <em className={estilos.alerta}><CircleAlert size={14} {...ICONE} />{textoDosProjetosAcima(resumo.acima)}</em>
          : anel ? <em className={estilos.dentro}>Nenhum projeto acima</em> : null}
      </div>
    </div>
  </section>;
}
