import { ROTULO_DA_SITUACAO, type SituacaoDaCobranca } from "./financeiro-dados";
import estilos from "./financeiro.module.css";

/** Plugga/Selo da cobrança: ponto + texto, 12/14.4, raio 8 (Figma "Selo · Vencida/Em aberto/Paga"). */
export function SeloDaSituacao({ situacao }: { situacao: SituacaoDaCobranca }) {
  return <span className={estilos.selo} data-situacao={situacao}><i aria-hidden="true" />{ROTULO_DA_SITUACAO[situacao]}</span>;
}
