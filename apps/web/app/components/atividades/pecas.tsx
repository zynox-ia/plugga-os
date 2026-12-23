import type { ActivityType } from "@plugga/shared";
import { FileText, ListChecks, Mail, MapPin, MessageCircle, Phone, Users, type LucideIcon } from "lucide-react";

import { ROTULO_DO_ESTADO, type EstadoDaAtividade } from "./agenda-de-atividades";
import estilos from "./atividades.module.css";

export const ICONE_DO_TIPO: Record<ActivityType, LucideIcon> = { task: FileText, call: Phone, meeting: Users, visit: MapPin, email: Mail, whatsapp: MessageCircle, internal_task: ListChecks };

/** Quadradinho de 34 px (ou o tamanho dado) com o ícone do tipo da atividade. */
export function IconeDoTipo({ tipo, tamanho = 18 }: { tipo: ActivityType; tamanho?: number }) {
  const Icone = ICONE_DO_TIPO[tipo];
  return <Icone size={tamanho} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />;
}

/** Plugga/Selo de estado: Pendente, Atrasada ou Concluída. */
export function SeloDeEstado({ estado }: { estado: EstadoDaAtividade }) {
  return <span className={estilos.selo} data-estado={estado}><i aria-hidden="true" />{ROTULO_DO_ESTADO[estado]}</span>;
}
