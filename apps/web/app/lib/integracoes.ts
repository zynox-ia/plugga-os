import { alcancaPlataforma, type Acesso } from "@plugga/shared";

/**
 * Catálogo das integrações e de quem as enxerga.
 *
 * Há dois tipos, e a diferença é de quem a integração serve, não da tecnologia:
 * - `plataforma`: infraestrutura do sistema (e-mail, chaves, serviços técnicos).
 *   Afeta todo mundo e só o desenvolvedor vê e mexe, na aba Integrações.
 * - `pessoal`: a pessoa conecta a própria conta (ex.: a agenda do Google) e usa
 *   para si. Qualquer membro vê, na aba Integrações.
 *
 * A integração com o OMIE foi extinta (decisão do André, 24/11/2026): o Plugga OS
 * é o financeiro, sem conector externo.
 *
 * A mesma regra roda na API (`@Plataforma` do controller); esconder aqui é só o
 * que a tela mostra, nunca a trava.
 */
export type EscopoDaIntegracao = "plataforma" | "pessoal";

/** Os dois grupos de cartões da aba Integrações: o da própria pessoa e o da plataforma. */
export type LugarDasIntegracoes = "integracoes" | "plataforma";

const ESCOPOS_DO_LUGAR: Record<LugarDasIntegracoes, readonly EscopoDaIntegracao[]> = {
  integracoes: ["pessoal"],
  plataforma: ["plataforma"],
};

export type IntegracaoDoCatalogo = {
  id: "resend" | "brevo" | "google-oauth" | "cadastro" | "google-calendar" | "telegram" | "autentique" | "openrouter" | "claude-assinatura" | "codex-assinatura";
  label: string;
  escopo: EscopoDaIntegracao;
};

export const INTEGRACOES: readonly IntegracaoDoCatalogo[] = [
  { id: "resend", label: "Resend", escopo: "plataforma" },
  { id: "brevo", label: "Brevo", escopo: "plataforma" },
  { id: "cadastro", label: "Consulta de CNPJ e CEP", escopo: "plataforma" },
  { id: "telegram", label: "Telegram", escopo: "plataforma" },
  { id: "autentique", label: "Autentique", escopo: "plataforma" },
  { id: "openrouter", label: "OpenRouter", escopo: "plataforma" },
  { id: "claude-assinatura", label: "Claude", escopo: "plataforma" },
  { id: "codex-assinatura", label: "Codex", escopo: "plataforma" },
  { id: "google-oauth", label: "Google (OAuth)", escopo: "plataforma" },
  { id: "google-calendar", label: "Google Calendar", escopo: "pessoal" },
];

function enxerga(acesso: Acesso, escopo: EscopoDaIntegracao): boolean {
  switch (escopo) {
    case "pessoal": return true;
    case "plataforma": return alcancaPlataforma(acesso, "desenvolvedor");
  }
}

/**
 * As integrações que esta pessoa pode ver, na ordem do catálogo. Com `lugar`, só
 * as daquele grupo.
 */
export function integracoesParaAcesso(acesso: Acesso, lugar?: LugarDasIntegracoes): IntegracaoDoCatalogo[] {
  return INTEGRACOES.filter((integracao) =>
    (lugar === undefined || ESCOPOS_DO_LUGAR[lugar].includes(integracao.escopo)) && enxerga(acesso, integracao.escopo));
}
