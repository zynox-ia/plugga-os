"use client";

import { Activity, Bot, Boxes, BriefcaseBusiness, ChartNoAxesCombined, CreditCard, FileText, HardHat, Kanban, Package, Settings, User, Users, Zap, type LucideIcon } from "lucide-react";
import { useSyncExternalStore, type InputHTMLAttributes } from "react";
import type { Acesso, Departamento, MembroDaEquipe, Recurso } from "@plugga/shared";

import estilos from "./equipe.module.css";

/** O que está sendo mudado no acesso, enquanto as páginas de permissão estão abertas. */
export type Rascunho = { membro: MembroDaEquipe; nome: string; acesso: Acesso; reativar: boolean };

export const traco = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

export const ICONE_DA_AREA: Record<Departamento, LucideIcon> = {
  crm: Users,
  "energia-opm": Zap,
  "produto-tecnologia": Activity,
  financeiro: CreditCard,
  suprimentos: Package,
  "engenharia-obras": HardHat,
};

const ICONE_DO_RECURSO: Partial<Record<Recurso, LucideIcon>> = {
  "crm.pipelines": Kanban,
  "crm.clientes": Users,
  "crm.propostas": FileText,
  "crm.contratos": BriefcaseBusiness,
  "crm.configuracao": Settings,
  "suprimentos.fornecedores": BriefcaseBusiness,
  "suprimentos.estoque": Boxes,
  "financeiro.fiscal": FileText,
};
export const iconeDoRecurso = (recurso: Recurso, area: Departamento): LucideIcon =>
  ICONE_DO_RECURSO[recurso] ?? (/relatorios|dashboards|centro-de-custo/.test(recurso) ? ChartNoAxesCombined : /protocolos/.test(recurso) ? FileText : ICONE_DA_AREA[area]);

const ROTULO_DO_STATUS: Record<MembroDaEquipe["status"], string> = { active: "Ativo", invited: "Convite pendente", disabled: "Inativo" };

/** Selo de situação (Plugga/Selo): ponto de 5 px e texto de 10. */
export function SeloDaPessoa({ status }: { status: MembroDaEquipe["status"] }) {
  return <Selinho tom={status === "disabled" ? "neutro" : status === "invited" ? "convite" : "ativo"}>{ROTULO_DO_STATUS[status]}</Selinho>;
}

export function Selinho({ tom, children }: { tom: "ativo" | "convite" | "neutro"; children: string }) {
  return <span className={estilos.selo} data-tom={tom}><i aria-hidden="true" />{children}</span>;
}

/** A foto da pessoa ou o ícone; o agente de IA tem o próprio. */
export function FotoDaPessoa({ membro, tamanho }: { membro: MembroDaEquipe; tamanho: "linha" | "ficha" }) {
  const Icone = membro.tipo === "agente_ia" ? Bot : User;
  return (
    <span className={estilos.foto} data-tamanho={tamanho} aria-hidden="true">
      {/* A foto vem da API com a sessão; o otimizador do Next não a alcança. */}
      {membro.fotoEm ? <img src={`/api/equipe/${membro.id}/foto?v=${encodeURIComponent(membro.fotoEm)}`} alt="" /> : <Icone {...traco} size={tamanho === "ficha" ? 22 : 14} />}
    </span>
  );
}

export function Caixinha(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  return <input {...props} type="checkbox" className={estilos.caixinha} />;
}

const CELULAR = "(max-width: 820px)";
const assinar = (avisar: () => void) => {
  const consulta = window.matchMedia(CELULAR);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
};
/** Só para o que muda de peça (faixa na linha ou pop-up); o resto é CSS. */
export const useCelular = (): boolean => useSyncExternalStore(assinar, () => window.matchMedia(CELULAR).matches, () => false);

/** Chama a API da equipe; o erro já vem com a frase para a pessoa. */
export async function pedirEquipe<T>(caminho: string, metodo: "GET" | "POST" | "PATCH", corpo?: object): Promise<T> {
  const resposta = await fetch(`/api/equipe${caminho}`, {
    method: metodo,
    cache: "no-store",
    ...(metodo === "GET" ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo ?? {}) }),
  }).catch(() => null);
  if (!resposta) throw new Error("Não foi possível conectar. Verifique sua internet e tente de novo.");
  const dados = (await resposta.json().catch(() => null)) as { mensagem?: string; message?: string } | null;
  if (resposta.ok) return dados as T;
  // As recusas de alcance saem da API em inglês e não dizem à pessoa o que fazer.
  if (resposta.status === 403) throw new Error("Você não pode fazer isso com esta pessoa ou conceder esse acesso.");
  if (resposta.status === 429) throw new Error("Muitas tentativas. Aguarde um minuto e tente de novo.");
  throw Object.assign(new Error(dados?.mensagem ?? dados?.message ?? "Não foi possível concluir. Tente de novo."), { status: resposta.status });
}

export const textoDoErro = (erro: unknown): string => (erro instanceof Error ? erro.message : "Não foi possível concluir. Tente de novo.");
