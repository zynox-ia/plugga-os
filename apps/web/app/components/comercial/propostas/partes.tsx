import { somarDias, formatarDecimal } from "../../../lib/propostas-solar";
import { diaLegivel, ROTULO_DO_ESTADO, type EstadoDaProposta, type Proposta } from "../../../lib/propostas";
import { Badge, type Tone } from "../../ui";

// Só os tons já aprovados nas outras telas: neutro, azul e vermelho de perigo (sem verde nem âmbar).
export const TOM_DO_ESTADO: Record<EstadoDaProposta, Tone> = { rascunho: "neutral", enviada: "info", negociacao: "info", aceita: "info", recusada: "danger" };

export const SeloDoEstado = ({ estado }: { estado: EstadoDaProposta }) => <Badge tone={TOM_DO_ESTADO[estado]}>{ROTULO_DO_ESTADO[estado]}</Badge>;

/** O estado em que a proposta ainda pede ação do comercial. */
export const emAberto = (estado: EstadoDaProposta) => estado !== "aceita" && estado !== "recusada";

export const potenciaLegivel = (kwp: number) => `${formatarDecimal(kwp, 2)} kWp`;

/** "Hoje", "Amanhã", "Ontem" ou a data; com `atrasada` quando o dia já passou e a proposta segue em aberto. */
export function quandoDaAcao(p: Proposta, hoje: string): { texto: string; atrasada: boolean } | null {
  if (!p.proximaAcao) return null;
  const { em } = p.proximaAcao;
  const texto = em === hoje ? "Hoje" : em === somarDias(hoje, 1) ? "Amanhã" : em === somarDias(hoje, -1) ? "Ontem" : diaLegivel(em);
  return { texto, atrasada: em < hoje && emAberto(p.estado) };
}
