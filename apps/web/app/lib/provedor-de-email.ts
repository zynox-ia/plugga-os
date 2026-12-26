import type { EstadoDoProvedorDeEmail } from "@plugga/shared";

export type ProvedorDeEmail = "resend" | "brevo";

export const NOME_DO_PROVEDOR: Record<ProvedorDeEmail, string> = { resend: "Resend", brevo: "Brevo" };

/** `null` enquanto o estado não foi lido. */
export type EstadosDoEmail = Record<ProvedorDeEmail, Pick<EstadoDoProvedorDeEmail, "conectado" | "origem"> | null>;

const ORDEM: readonly ProvedorDeEmail[] = ["resend", "brevo"];

/**
 * Por onde os e-mails saem agora, na mesma ordem do envio na API: o conectado
 * pela tela (Resend antes do Brevo) e, sem nenhum, o do ambiente.
 */
export function provedorEmUso(estados: EstadosDoEmail): ProvedorDeEmail | null {
  if (ORDEM.some((provedor) => !estados[provedor])) return null;
  return ORDEM.find((p) => estados[p]?.origem === "cofre") ?? ORDEM.find((p) => estados[p]?.conectado) ?? null;
}

export function textoAoDesconectar(provedor: ProvedorDeEmail, estados: EstadosDoEmail): string {
  const outro: ProvedorDeEmail = provedor === "resend" ? "brevo" : "resend";
  if (estados[outro]?.origem === "cofre") {
    const verbo = provedorEmUso(estados) === outro ? "continuam saindo" : "voltam a sair";
    return `Os e-mails do sistema ${verbo} pelo ${NOME_DO_PROVEDOR[outro]}.`;
  }
  return "O sistema volta a usar a configuração do ambiente do servidor. Sem ela, nenhum e-mail é enviado: convites e redefinições de senha deixam de chegar.";
}
