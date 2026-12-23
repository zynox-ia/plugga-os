import { z } from "zod";


/**
 * Modelo de acesso (decisão do André em 25/10/2026, com o nível de leitura e as
 * permissões por recurso do Figma em 21/12/2026):
 *
 * - **Leitura**, **Membro** e **Gerente** valem por departamento: quem lê só
 *   vê, o membro cria e edita, o gerente também exclui, aprova e gere a equipe.
 * - Dentro do departamento, `telas` diz o que a pessoa vê e `permissoes`
 *   personaliza o que ela faz em cada recurso; sem personalizar vale o nível.
 * - **Admin** e **Desenvolvedor** são de plataforma e alcançam tudo, inclusive
 *   aprovar. Desenvolvedor é admin mais as telas técnicas (logs, auditoria,
 *   tarefas em segundo plano).
 *
 * O acesso é só por departamento: Plugga e Waze são etiqueta do registro, não
 * fronteira de acesso.
 */

export const papeisDePlataforma = ["admin", "desenvolvedor"] as const;

export const papelDePlataformaSchema = z.enum(papeisDePlataforma);

export type PapelDePlataforma = (typeof papeisDePlataforma)[number];

/** Do menor para o maior: a ordem é a régua de `alcancaDepartamento`. */
export const niveisDeDepartamento = ["leitura", "membro", "gerente"] as const;

export const nivelDeDepartamentoSchema = z.enum(niveisDeDepartamento);

export type NivelDeDepartamento = (typeof niveisDeDepartamento)[number];

/**
 * Os departamentos da barra lateral. O CRM é um só para as duas empresas.
 */
export const departamentos = [
  "crm",
  "energia-opm",
  "produto-tecnologia",
  "financeiro",
  "suprimentos",
  "engenharia-obras",
] as const;

export const departamentoSchema = z.enum(departamentos);

export type Departamento = (typeof departamentos)[number];

/** IDs de autorização independentes dos rótulos da interface. */
export const telasPorDepartamento = {
  crm: ["crm.pipelines", "crm.clientes", "crm.propostas", "crm.contratos"],
  "energia-opm": ["energia-opm.ciclos", "energia-opm.auditoria", "energia-opm.migracao", "energia-opm.relatorios", "energia-opm.demanda", "energia-opm.protocolos"],
  "produto-tecnologia": ["produto-tecnologia.pluggamob", "produto-tecnologia.eletropostos", "produto-tecnologia.recargas", "produto-tecnologia.parceiros", "produto-tecnologia.dashboards"],
  financeiro: ["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.relatorios", "financeiro.centro-de-custo"],
  suprimentos: ["suprimentos.compras", "suprimentos.fornecedores", "suprimentos.estoque"],
  "engenharia-obras": ["engenharia-obras.obras", "engenharia-obras.projetos", "engenharia-obras.os", "engenharia-obras.instalacoes", "engenharia-obras.manutencao", "engenharia-obras.visitas", "engenharia-obras.usinas", "engenharia-obras.relatorios", "engenharia-obras.protocolos"],
} as const satisfies Record<Departamento, readonly string[]>;

export type Tela = (typeof telasPorDepartamento)[Departamento][number];
export const telaSchema = z.enum(Object.values(telasPorDepartamento).flat() as [Tela, ...Tela[]]);

/** "Ver" é a própria lista de telas; estas são as ações que a permissão personaliza. */
export const acoesDeRecurso = ["criar", "editar", "excluir"] as const;
export const acaoDeRecursoSchema = z.enum(acoesDeRecurso);
export type AcaoDeRecurso = (typeof acoesDeRecurso)[number];

/** O que se controla: cada tela e, à parte, a configuração dos pipelines. */
export type Recurso = Tela | "crm.configuracao";

const TUDO = acoesDeRecurso;
const SEM_EXCLUIR = ["criar", "editar"] as const;
/**
 * As ações que existem em cada recurso. Tela sem ação aqui só tem o que ver:
 * quando ganhar escrita, entra nesta lista e passa a ser controlada.
 */
const ACOES: Partial<Record<Recurso, readonly AcaoDeRecurso[]>> = {
  "crm.pipelines": TUDO,
  "crm.clientes": SEM_EXCLUIR,
  "crm.propostas": SEM_EXCLUIR,
  "crm.contratos": TUDO,
  "crm.configuracao": TUDO,
  "energia-opm.protocolos": SEM_EXCLUIR,
  "financeiro.pagar": SEM_EXCLUIR,
  "financeiro.receber": SEM_EXCLUIR,
  "financeiro.conciliacao": SEM_EXCLUIR,
  "financeiro.fiscal": TUDO,
  "financeiro.relatorios": SEM_EXCLUIR,
  "suprimentos.compras": SEM_EXCLUIR,
  "suprimentos.fornecedores": SEM_EXCLUIR,
  "suprimentos.estoque": SEM_EXCLUIR,
  "engenharia-obras.obras": SEM_EXCLUIR,
  "engenharia-obras.os": SEM_EXCLUIR,
  "engenharia-obras.instalacoes": SEM_EXCLUIR,
  "engenharia-obras.manutencao": SEM_EXCLUIR,
  "engenharia-obras.visitas": SEM_EXCLUIR,
  "engenharia-obras.usinas": SEM_EXCLUIR,
  "engenharia-obras.protocolos": SEM_EXCLUIR,
};
/** Ações que o banco só aceita do gerente: abaixo dele nem aparecem para personalizar. */
const SO_DO_GERENTE: Partial<Record<Recurso, readonly AcaoDeRecurso[]>> = {
  "crm.configuracao": TUDO,
  "financeiro.fiscal": ["editar", "excluir"],
};

/** O que dá para liberar no recurso, no nível que a pessoa tem na área. */
export const acoesDoRecurso = (recurso: Recurso, nivel: NivelDeDepartamento): readonly AcaoDeRecurso[] =>
  (ACOES[recurso] ?? []).filter((acao) => nivel === "gerente" || !SO_DO_GERENTE[recurso]?.includes(acao));

export function recursosDoDepartamento(departamento: Departamento): Recurso[] {
  return [...telasPorDepartamento[departamento], ...(departamento === "crm" ? ["crm.configuracao" as const] : [])];
}

const departamentoDoRecurso = (recurso: Recurso): Departamento => recurso.slice(0, recurso.indexOf(".")) as Departamento;

/** A tela que abre o recurso: sem vê-la, nenhuma ação dele vale. */
export const telaDoRecurso = (recurso: Recurso): Tela => (recurso === "crm.configuracao" ? "crm.pipelines" : recurso);

/** O que o nível dá em cada recurso enquanto ninguém personaliza. */
export function acoesDoNivel(nivel: NivelDeDepartamento, recurso: Recurso): AcaoDeRecurso[] {
  if (nivel === "leitura") return [];
  return acoesDoRecurso(recurso, nivel).filter((acao) => nivel === "gerente" || acao !== "excluir");
}

export const acessoADepartamentoSchema = z
  .object({
    departamento: departamentoSchema,
    nivel: nivelDeDepartamentoSchema,
    /** Omitido apenas por clientes legados; [] revoga todas as telas. */
    telas: z.array(telaSchema).max(50).optional(),
    /** Só os recursos que fogem do padrão do nível. */
    permissoes: z.record(z.string(), z.array(acaoDeRecursoSchema).max(acoesDeRecurso.length)).optional(),
  })
  .strict()
  .superRefine((entrada, ctx) => {
    const permitidas: readonly string[] = telasPorDepartamento[entrada.departamento];
    if (entrada.telas?.some((tela) => !permitidas.includes(tela)) || new Set(entrada.telas).size !== (entrada.telas?.length ?? 0)) {
      ctx.addIssue({ code: "custom", path: ["telas"], message: "selecione telas distintas deste departamento" });
    }
    const recursos: readonly string[] = recursosDoDepartamento(entrada.departamento);
    for (const [recurso, acoes] of Object.entries(entrada.permissoes ?? {})) {
      if (!recursos.includes(recurso) || new Set(acoes).size !== acoes.length ||
        acoes.some((acao) => !acoesDoRecurso(recurso as Recurso, entrada.nivel).includes(acao))) {
        ctx.addIssue({ code: "custom", path: ["permissoes", recurso], message: "permissão desconhecida para este departamento" });
      }
    }
  });

export const acessoSchema = z
  .object({
    /** Admin ou desenvolvedor. Nulo para quem é da equipe de algum departamento. */
    plataforma: papelDePlataformaSchema.nullable(),
    departamentos: z.array(acessoADepartamentoSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    // O alcance da plataforma é regra, não concessão: gravar departamentos para
    // um admin seria um acesso que ninguém vê e que sobraria ao tirar o papel.
    if (value.plataforma !== null && value.departamentos.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["departamentos"],
        message: "platform roles reach every department and take no department access",
      });
    }
    const vistos = new Set<string>();
    value.departamentos.forEach((entrada, index) => {
      if (vistos.has(entrada.departamento)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["departamentos", index, "departamento"],
          message: `duplicate department ${entrada.departamento}`,
        });
      }
      vistos.add(entrada.departamento);
    });
  });

export type AcessoADepartamento = z.infer<typeof acessoADepartamentoSchema>;
export type Acesso = z.infer<typeof acessoSchema>;

export function alcancaTela(acesso: Acesso | undefined, tela: Tela): boolean {
  if (!acesso) return false;
  if (acesso.plataforma !== null) return true;
  return acesso.departamentos.some((entrada) =>
    (entrada.telas ?? telasPorDepartamento[entrada.departamento]).some((permitida) => permitida === tela),
  );
}

/** As ações que a concessão dá no recurso, já com a personalização. */
export function acoesConcedidas(entrada: AcessoADepartamento, recurso: Recurso): AcaoDeRecurso[] {
  const telas: readonly Tela[] = entrada.telas ?? telasPorDepartamento[entrada.departamento];
  if (!telas.includes(telaDoRecurso(recurso))) return [];
  return entrada.permissoes?.[recurso] ?? acoesDoNivel(entrada.nivel, recurso);
}

/** Se a pessoa pode criar, editar ou excluir naquele recurso. Plataforma pode tudo. */
export function podeNoRecurso(acesso: Acesso | undefined, recurso: Recurso, acao: AcaoDeRecurso): boolean {
  if (!acesso) return false;
  if (acesso.plataforma !== null) return true;
  const entrada = acesso.departamentos.find((item) => item.departamento === departamentoDoRecurso(recurso));
  return entrada !== undefined && acoesConcedidas(entrada, recurso).includes(acao);
}

/** Se a pessoa cria ou edita algo no recurso: separa quem trabalha nele de quem só acompanha. */
export const mexeNoRecurso = (acesso: Acesso | undefined, recurso: Recurso): boolean =>
  podeNoRecurso(acesso, recurso, "criar") || podeNoRecurso(acesso, recurso, "editar");

/** Desenvolvedor alcança tudo o que o admin alcança, e o admin não alcança o desenvolvedor. */
export function alcancaPlataforma(acesso: Acesso, papel: PapelDePlataforma): boolean {
  if (papel === "admin") {
    return acesso.plataforma !== null;
  }
  return acesso.plataforma === "desenvolvedor";
}

/** Admin e desenvolvedor contam como gerente em todo departamento. */
export function nivelNoDepartamento(
  acesso: Acesso,
  departamento: Departamento,
): NivelDeDepartamento | null {
  if (acesso.plataforma !== null) {
    return "gerente";
  }
  return acesso.departamentos.find((entrada) => entrada.departamento === departamento)?.nivel ?? null;
}

export function alcancaDepartamento(
  acesso: Acesso,
  departamento: Departamento,
  nivelMinimo: NivelDeDepartamento = "leitura",
): boolean {
  const nivel = nivelNoDepartamento(acesso, departamento);
  if (nivel === null) {
    return false;
  }
  return niveisDeDepartamento.indexOf(nivel) >= niveisDeDepartamento.indexOf(nivelMinimo);
}
