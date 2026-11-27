import { validarNota, type CamposDaNota, type ContraparteDaNota, type CampoDaNota, type LancamentoParaNota, type NotaFiscal } from "./notas-fiscais.ts";

/**
 * Notas fiscais (PLU-361), protótipo: editar, cancelar e excluir uma nota, tudo em memória
 * e em regras puras. Editar usa as mesmas validações do cadastro; cancelar guarda o motivo e
 * tira a nota dos totais e do vínculo (ela fica na lista); excluir é para a nota registrada
 * por engano e a remove da lista.
 */

export const MOTIVO_DO_CANCELAMENTO_MAX = 500;

/** Cancelada não se edita nem se cancela de novo. */
export const podeAlterarNota = (nota: NotaFiscal): boolean => !nota.cancelada;

/** Os campos do formulário a partir da nota (o modo edição abre assim). */
export function camposDaNota(nota: NotaFiscal): CamposDaNota {
  return {
    tipo: nota.tipo,
    empresa: nota.empresa,
    numero: nota.numero,
    emitidaEm: nota.emitidaEm,
    valor: nota.valor,
    contraparteId: nota.contraparte.id,
    lancamento: nota.lancamento?.codigo ?? "",
    arquivo: nota.arquivo,
  };
}

/**
 * Valida a edição como o cadastro valida, mas sem contar a própria nota: o número e o lançamento
 * dela não acusam repetição contra si mesma. A nota editada mantém o id e o registro original.
 */
export function editarNota(
  notas: readonly NotaFiscal[],
  id: string,
  campos: CamposDaNota,
  contexto: { hoje: string; contrapartes: readonly ContraparteDaNota[]; lancamentos: readonly LancamentoParaNota[]; notas?: readonly NotaFiscal[] },
): { erros: Partial<Record<CampoDaNota, string>>; nota: NotaFiscal | null; recusa?: string } {
  const original = notas.find((n) => n.id === id);
  if (!original) return { erros: {}, nota: null, recusa: "A nota não existe mais." };
  if (!podeAlterarNota(original)) return { erros: {}, nota: null, recusa: "Uma nota cancelada não pode ser editada." };
  const { erros, nota } = validarNota(campos, {
    hoje: contexto.hoje,
    contrapartes: contexto.contrapartes,
    lancamentos: contexto.lancamentos,
    notas: notas.filter((n) => n.id !== id),
    registradaPor: original.registradaPor,
    novoId: id,
  });
  return { erros, nota: nota ? { ...nota, registradaEm: original.registradaEm } : null };
}

/** Cancela com o motivo (obrigatório): a nota segue na lista, marcada, e sai do vínculo com o lançamento. */
export function cancelarNota(nota: NotaFiscal, motivo: string, hoje: string, por: string): { nota: NotaFiscal | null; erro?: string } {
  if (nota.cancelada) return { nota: null, erro: "A nota já está cancelada." };
  const texto = motivo.trim();
  if (!texto) return { nota: null, erro: "Informe o motivo do cancelamento." };
  if (texto.length > MOTIVO_DO_CANCELAMENTO_MAX) return { nota: null, erro: `O motivo passa de ${MOTIVO_DO_CANCELAMENTO_MAX} caracteres.` };
  return { nota: { ...nota, lancamento: null, cancelada: { em: hoje, motivo: texto, por } } };
}

/** A lista sem a nota (id que não existe não muda nada). */
export const excluirNota = (notas: readonly NotaFiscal[], id: string): NotaFiscal[] => notas.filter((n) => n.id !== id);

/** Para onde o foco vai depois de excluir: a nota seguinte na tela, ou a anterior se era a última; nulo se não sobra nenhuma. */
export function proximaNotaAposExcluir(idsNaTela: readonly string[], id: string): string | null {
  const i = idsNaTela.indexOf(id);
  if (i === -1) return null;
  return idsNaTela[i + 1] ?? idsNaTela[i - 1] ?? null;
}
