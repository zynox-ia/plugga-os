/** Fuso em que "hoje" é contado para previsões e revisitas (o mesmo da web, em lib/format.ts). */
const FUSO_DA_OPERACAO = "America/Manaus";

/** Data de hoje no fuso da operação, "AAAA-MM-DD". */
export function hojeNoFuso(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_DA_OPERACAO, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/**
 * Perder exige motivo do pipeline. A data de revisita nunca é obrigatória, em
 * nenhum motivo; quando vem, não pode estar no passado. Devolve o problema, ou null.
 */
export function problemaDaPerda(
  motivo: { asksRevisitDate: boolean } | null,
  revisitOn: string | null | undefined,
  hoje: string,
): { campo: string; problema: string } | null {
  if (!motivo) return { campo: "lossReasonId", problema: "escolha um motivo de perda deste pipeline" };
  if (revisitOn && revisitOn < hoje) return { campo: "revisitOn", problema: "a data de revisita não pode estar no passado" };
  return null;
}

/** Ids pedidos que não estão entre os permitidos (etiquetas do pipeline, UCs do cliente...). */
export const foraDe = (pedidos: readonly string[], permitidos: readonly string[]): string[] => pedidos.filter((id) => !permitidos.includes(id));

export const NEGOCIO_ARQUIVADO = "Este negócio está arquivado. Restaure-o antes de continuar.";

/** Arquivar vale para qualquer situação (aberto, ganho ou perdido); só não se arquiva duas vezes. */
export function problemaDoArquivamento(negocio: { archivedAt: Date | null }): string | null {
  return negocio.archivedAt ? "Este negócio já está arquivado." : null;
}

/** Restaurar só faz sentido para arquivado, e num pipeline que ainda recebe negócios. */
export function problemaDaRestauracao(negocio: { archivedAt: Date | null }, pipelineArquivado: boolean): string | null {
  if (!negocio.archivedAt) return "Este negócio não está arquivado.";
  if (pipelineArquivado) return "Reative o pipeline antes de restaurar este negócio.";
  return null;
}

/**
 * Mover para uma etapa anterior (posição menor) é um retorno e exige o motivo, que vai para o histórico.
 * O processo Solar volta etapas por conta própria (origem "processo") e não pede motivo a ninguém.
 */
export function problemaDoRetorno(
  posicaoAtual: number,
  posicaoDestino: number,
  motivo: string | null | undefined,
  origem: string,
): { campo: string; problema: string } | null {
  if (origem === "processo" || posicaoDestino >= posicaoAtual) return null;
  return motivo?.trim() ? null : { campo: "note", problema: "informe o motivo do retorno" };
}

export type CriteriosDeDuplicidade = { email: string | null; telefones: string[]; documento: string | null };

const soDigitos = (valor: string | undefined): string => (valor ?? "").replace(/\D/g, "");

/**
 * Traduz o que o usuário digitou nos critérios de busca de duplicidade. Valor incompleto vira "sem
 * critério" (aviso nunca erra por causa de campo pela metade): e-mail precisa de "@" e domínio, telefone
 * de DDD e número (10 a 13 dígitos) e documento de CPF ou CNPJ completos. O telefone casa com e sem o 55
 * do Brasil, porque o cadastro guarda das duas formas.
 */
export function criteriosDeDuplicidade(entrada: { email?: string; phone?: string; document?: string }): CriteriosDeDuplicidade {
  const email = (entrada.email ?? "").trim().toLowerCase();
  const telefone = soDigitos(entrada.phone);
  const documento = soDigitos(entrada.document);
  const telefones = new Set<string>();
  if (telefone.length >= 10 && telefone.length <= 13) {
    telefones.add(telefone);
    if (telefone.startsWith("55") && telefone.length >= 12) telefones.add(telefone.slice(2));
    if (telefone.length <= 11) telefones.add(`55${telefone}`);
  }
  return {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    telefones: [...telefones],
    documento: documento.length === 11 || documento.length === 14 ? documento : null,
  };
}

/** Reabrir vale para ganho ou perdido fora do arquivo, num pipeline que ainda recebe negócios. */
export function problemaDaReabertura(negocio: { archivedAt: Date | null; status: string }, pipelineArquivado: boolean): string | null {
  if (negocio.archivedAt) return NEGOCIO_ARQUIVADO;
  if (negocio.status === "open") return "Este negócio já está aberto.";
  if (pipelineArquivado) return "Reative o pipeline antes de reabrir este negócio.";
  return null;
}

const SUFIXO_DA_COPIA = " (cópia)";
const LIMITE_DO_TITULO = 120;

/** Título da cópia: o original com " (cópia)", cortando o original para caber no limite do título. */
export function tituloDaCopia(titulo: string): string {
  return `${titulo.slice(0, LIMITE_DO_TITULO - SUFIXO_DA_COPIA.length).trimEnd()}${SUFIXO_DA_COPIA}`;
}

/**
 * A cópia fica na mesma etapa; só o funil com processo Solar a manda para a primeira
 * etapa, porque o processo cobra entrada pelo Atendimento e cria a tarefa dela.
 */
export function etapaDaCopia(
  etapas: readonly { id: string }[],
  etapaDoOriginal: string,
  processoSolarNaEtapa: boolean,
): string {
  if (!processoSolarNaEtapa) return etapaDoOriginal;
  return etapas[0]?.id ?? etapaDoOriginal;
}
