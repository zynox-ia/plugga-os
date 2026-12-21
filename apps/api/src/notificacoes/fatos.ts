import { alcancaDepartamento, alcancaTela, codigoDaOrdemDeServico, recebeCategoria, type Acesso, type CategoriaDeNotificacao, type Departamento } from "@plugga/shared";

/** Regras puras dos avisos: a quem cada fato interessa, com que texto e para onde leva. */

/** Uma linha de `plugga_security.fatos_para_avisar`. */
export interface Fato {
  tipo: TipoDeFato;
  alvo: string;
  momento: Date;
  em_aberto: boolean;
  numero: number | null;
  titulo: string | null;
  departamento: string | null;
  pessoas: string[];
  autor: string | null;
}

export interface Aviso {
  categoria: CategoriaDeNotificacao;
  titulo: string;
  texto: string;
  link: string;
}

/** Situações que duram: o aviso não lido some sozinho quando o assunto se resolve. */
export const TIPOS_EM_ABERTO = ["compra_para_aprovar", "conta_para_aprovar", "tarefa_atrasada", "atividade_atrasada", "os_atrasada", "compra_vencida"] as const;
export type TipoDeFato =
  | (typeof TIPOS_EM_ABERTO)[number]
  | "os_nova" | "os_agendada" | "os_concluida" | "compra_aprovada" | "compra_devolvida"
  | "rotina_falhou" | "rotina_concluida" | "integracao_conectada" | "integracao_desconectada";

const codigo = (prefixo: string, fato: Fato): string => `${prefixo}-${String(fato.numero ?? 0).padStart(4, "0")}`;
const compra = (fato: Fato) => ({ texto: `${codigo("PC", fato)} · ${fato.titulo ?? ""}`, link: `/suprimentos/compras?pedido=${fato.alvo}` });
const SERVICO: Record<string, string> = {
  manutencao: "Manutenção", limpeza: "Limpeza", garantia: "Garantia do inversor", emergencia: "Emergência", visita_tecnica: "Visita técnica",
  instalacao: "Instalação", configuracao: "Configuração", comissionamento: "Comissionamento", orcamento_tecnico: "Orçamento técnico",
  eletroposto: "Eletroposto", grid_zero_bess: "Grid Zero e BESS", analise_energia: "Análise de energia",
};
const ordem = (fato: Fato) => ({ texto: `${codigoDaOrdemDeServico(fato.numero ?? 0)} · ${SERVICO[fato.titulo ?? ""] ?? "Outros serviços"}`, link: `/engenharia/ordens-de-servico?os=${fato.alvo}` });
const ROTA_DAS_TAREFAS: Record<string, string> = { financeiro: "/financeiro/tarefas", "engenharia-obras": "/engenharia/tarefas" };
const gerente = (area: Departamento) => (acesso: Acesso) => alcancaDepartamento(acesso, area, "gerente");

interface Regra {
  categoria: CategoriaDeNotificacao;
  titulo: string;
  detalhe: (fato: Fato) => { texto: string; link: string };
  /** Quem recebe sem estar envolvido no fato. Sem isto, só os envolvidos. */
  equipe?: (acesso: Acesso, fato: Fato) => boolean;
  /** Além da categoria: o que a pessoa precisa alcançar para o link abrir. */
  alcance?: (acesso: Acesso, fato: Fato) => boolean;
}

const integracao = (titulo: string): Regra => ({ categoria: "integracoes", titulo, detalhe: (fato) => ({ texto: fato.titulo ?? "", link: "/configuracoes?aba=integracoes" }), equipe: () => true });

const REGRAS: Record<TipoDeFato, Regra> = {
  compra_para_aprovar: { categoria: "aprovacoes", titulo: "Compra aguardando sua aprovação", detalhe: compra, equipe: () => true },
  conta_para_aprovar: {
    categoria: "aprovacoes", titulo: "Conta aguardando sua aprovação", equipe: () => true, alcance: (acesso) => alcancaTela(acesso, "financeiro.pagar"),
    detalhe: (fato) => ({ texto: `${codigo("CP", fato)} · ${fato.titulo ?? ""}`, link: `/financeiro/lancamentos?lancamento=${fato.alvo}` }),
  },
  tarefa_atrasada: {
    categoria: "tarefas", titulo: "Tarefa atrasada",
    detalhe: (fato) => ({ texto: fato.titulo ?? "", link: `${ROTA_DAS_TAREFAS[fato.departamento ?? ""] ?? "/"}?periodo=atrasadas` }),
    equipe: (acesso, fato) => gerente(fato.departamento as Departamento)(acesso),
    alcance: (acesso, fato) => (fato.departamento ?? "") in ROTA_DAS_TAREFAS && alcancaDepartamento(acesso, fato.departamento as Departamento),
  },
  atividade_atrasada: {
    categoria: "tarefas", titulo: "Atividade atrasada", detalhe: (fato) => ({ texto: fato.titulo ?? "", link: "/comercial/atividades" }),
    equipe: gerente("crm"), alcance: (acesso) => alcancaTela(acesso, "crm.pipelines"),
  },
  os_nova: { categoria: "ordens_de_servico", titulo: "Nova ordem de serviço", detalhe: ordem, equipe: gerente("engenharia-obras") },
  os_agendada: { categoria: "ordens_de_servico", titulo: "Ordem de serviço agendada para você", detalhe: ordem },
  os_atrasada: { categoria: "ordens_de_servico", titulo: "Ordem de serviço atrasada", detalhe: ordem, equipe: gerente("engenharia-obras") },
  os_concluida: { categoria: "ordens_de_servico", titulo: "Ordem de serviço concluída", detalhe: ordem, equipe: gerente("engenharia-obras") },
  compra_vencida: { categoria: "compras", titulo: "Pedido de compra vencido", detalhe: compra, equipe: gerente("suprimentos") },
  compra_aprovada: { categoria: "compras", titulo: "Compra aprovada", detalhe: compra },
  compra_devolvida: { categoria: "compras", titulo: "Compra devolvida para cotação", detalhe: compra },
  rotina_falhou: integracao("Uma rotina automática falhou"),
  rotina_concluida: integracao("Rotina concluída"),
  integracao_conectada: integracao("Integração conectada"),
  integracao_desconectada: integracao("Integração desconectada"),
};

/** O aviso que o fato vira. */
export function avisoDoFato(fato: Fato): Aviso {
  const { categoria, titulo, detalhe } = REGRAS[fato.tipo];
  return { categoria, titulo, ...detalhe(fato) };
}

/**
 * Se o fato interessa à pessoa: está envolvida nele ou responde pela área, e consegue abrir a ficha.
 * Ninguém é avisado do que acabou de fazer; a aprovação é a exceção, porque ainda depende dela.
 */
export function interessa(fato: Fato, pessoa: { id: string; acesso: Acesso }): boolean {
  const regra = REGRAS[fato.tipo];
  if (!regra || !recebeCategoria(pessoa.acesso, regra.categoria) || regra.alcance?.(pessoa.acesso, fato) === false) return false;
  if (fato.autor === pessoa.id && regra.categoria !== "aprovacoes") return false;
  return fato.pessoas.includes(pessoa.id) || regra.equipe?.(pessoa.acesso, fato) === true;
}

/** Remarcar a O.S. não avisa de novo o mesmo técnico; nos demais, o momento faz parte do fato. */
export const chaveDoFato = (fato: Fato): string => (fato.tipo === "os_agendada" ? `${fato.tipo}:${fato.alvo}` : `${fato.tipo}:${fato.alvo}:${fato.momento.toISOString()}`);
