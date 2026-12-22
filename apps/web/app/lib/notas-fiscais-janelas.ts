import type { CompanyKey, OpcoesDasNotas } from "@plugga/shared";

import { diaCurto } from "./compras.ts";
import {
  centavosDaNota,
  ROTULO_DA_EMPRESA_NA_NOTA,
  ROTULO_DO_MODELO,
  type NotaFiscal,
  type TipoDaNota,
} from "./notas-fiscais.ts";
import { MOTIVO_DO_CANCELAMENTO_MAX } from "./notas-fiscais-acoes.ts";

/**
 * As janelas das notas fiscais (Figma 05D Adicionar, 05E Detalhes, 05F Vincular lançamento, 05G Cancelar e 05H Excluir): os textos e as
 * conferências que rodam antes de a janela chamar a API. A regra de negócio da nota (campos, validação, corpo do registro e da correção)
 * continua em `lib/notas-fiscais.ts`.
 */

const reais = (n: number): string => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");

/** "1042" em "NFS-e nº 1042": o título da janela de detalhes e o nome da nota nos avisos. */
export const tituloDaNota = (nota: Pick<NotaFiscal, "modelo" | "numero">): string => `${ROTULO_DO_MODELO[nota.modelo]} nº ${nota.numero}`;

/** "Plugga · série 1": a empresa da nota e a série, quando tem. */
export const subtituloDaNota = (nota: Pick<NotaFiscal, "empresa" | "serie">): string =>
  `${ROTULO_DA_EMPRESA_NA_NOTA[nota.empresa]}${nota.serie ? ` · série ${nota.serie}` : ""}`;

/** "21 dez 2026": o dia da emissão com o ano (a janela de detalhes escreve assim no selo). */
export const diaDaEmissaoComAno = (dia: string): string => `${diaCurto(dia)} ${dia.slice(0, 4)}`;

export const ROTULO_DO_LADO_DA_NOTA: Record<TipoDaNota, string> = { entrada: "Emitida", saida: "Recebida" };

/** O selo do topo dos detalhes: "Emitida" (de cliente) ou "Recebida" (de fornecedor); a cancelada diz que foi cancelada. */
export function seloDaNota(nota: Pick<NotaFiscal, "tipo" | "emitidaEm" | "cancelada">): { rotulo: string; tom: "emitida" | "recebida" | "cancelada"; dia: string } {
  const dia = diaDaEmissaoComAno(nota.emitidaEm);
  if (nota.cancelada) return { rotulo: "Cancelada", tom: "cancelada", dia };
  return { rotulo: ROTULO_DO_LADO_DA_NOTA[nota.tipo], tom: nota.tipo === "entrada" ? "emitida" : "recebida", dia };
}

/** "13261204881200010042" em "1326 1204 8812 0001 0042": a chave de acesso em grupos de quatro, como a nota a imprime. */
export const chaveEmGrupos = (chave: string): string => chave.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");

/** O que o botão de baixar diz: "Baixar PDF" ou "Baixar XML", conforme o arquivo da nota; nulo se não há arquivo. */
export const rotuloDoDownload = (nota: Pick<NotaFiscal, "arquivo">): string | null => (nota.arquivo ? `Baixar ${nota.arquivo.formato === "xml" ? "XML" : "PDF"}` : null);

export const quantosArquivos = (nota: Pick<NotaFiscal, "arquivo">): number => (nota.arquivo ? 1 : 0);

// ---------------------------------------------------------------- avisos que a página mostra

export const avisoDaNotaAdicionada = (nota: Pick<NotaFiscal, "numero">): string => `Nota nº ${nota.numero} adicionada.`;
export const avisoDaNotaCorrigida = (nota: Pick<NotaFiscal, "numero">): string => `Nota nº ${nota.numero} atualizada.`;
export const avisoDaNotaVinculada = (nota: Pick<NotaFiscal, "numero">, codigo: string): string => `Nota nº ${nota.numero} vinculada a ${codigo}.`;
export const avisoDaNotaCancelada = (nota: Pick<NotaFiscal, "numero">): string => `Nota nº ${nota.numero} cancelada.`;
export const avisoDaNotaExcluida = (nota: Pick<NotaFiscal, "numero">): string => `Nota nº ${nota.numero} excluída.`;

// ---------------------------------------------------------------- adicionar e editar

export const SUBTITULO_DE_ADICIONAR = "O XML preenche os campos sozinho";
export const TEXTO_DO_ARQUIVO_DA_NOTA = { titulo: "Arraste o XML ou o PDF da nota, ou clique para escolher", tituloNoCelular: "Arraste ou escolha o XML ou PDF", apoio: "PDF até 25 MB ou XML até 2 MB" } as const;

/** O subtítulo da edição: a nota que está sendo corrigida. */
export const subtituloDaEdicao = (nota: Pick<NotaFiscal, "modelo" | "numero" | "empresa" | "serie">): string => `${tituloDaNota(nota)} · ${subtituloDaNota(nota)}`;

/** "4.280,00": o valor decimal da API como o campo mostra (sem o "R$", que a máscara põe). */
export function valorNoCampo(valor: string): string {
  if (!/^\d+(?:\.\d{0,2})?$/.test(valor)) return "";
  const [inteiro = "0", fracao = ""] = valor.split(".");
  return `${BigInt(inteiro).toLocaleString("pt-BR")},${fracao.padEnd(2, "0")}`;
}

/** "12.390,00" em "12390.00": o que o campo mostra, no decimal da API ("" se vazio ou fora do formato). */
export function valorDoCampo(texto: string): string {
  const limpo = texto.replace(/^R\$\s*/, "").trim();
  if (!/^\d{1,3}(?:\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(limpo)) return "";
  const [inteiro = "0", fracao = "00"] = limpo.replace(/\./g, "").split(",");
  return `${inteiro.replace(/^0+(?=\d)/, "")}.${fracao}`;
}

/** O rótulo do lançamento no campo do formulário: "CR-0002 · R$ 12.390,00". */
export const rotuloDoLancamentoNoCampo = (l: { codigo: string; valor: string }): string => `${l.codigo} · ${reais(Number(l.valor))}`;

// ---------------------------------------------------------------- vincular lançamento

export type LancamentoDasOpcoes = OpcoesDasNotas["lancamentos"][number];

export const ETAPAS_JA_RECEBIDAS: readonly LancamentoDasOpcoes["etapa"][] = ["recebida", "conciliada", "paga"];

export const mesmoValorDaNota = (nota: Pick<NotaFiscal, "valor">, l: Pick<LancamentoDasOpcoes, "valor">): boolean => centavosDaNota(nota.valor) === centavosDaNota(l.valor);

/**
 * Os lançamentos que a nota pode acompanhar: os da mesma empresa, sem nota ainda, com o de mesmo valor na frente e, depois, os que vencem
 * primeiro. As opções da API já vêm do mesmo sentido e do mesmo cliente (a tela pede com `contraparteId`).
 */
export function lancamentosParaVincular(lancamentos: readonly LancamentoDasOpcoes[], nota: Pick<NotaFiscal, "valor" | "empresa">): LancamentoDasOpcoes[] {
  return lancamentos
    .filter((l) => l.empresa === nota.empresa && l.notaNumero === null)
    .sort((a, b) => Number(mesmoValorDaNota(nota, b)) - Number(mesmoValorDaNota(nota, a)) || a.vencimento.localeCompare(b.vencimento) || a.codigo.localeCompare(b.codigo));
}

const semAcento = (texto: string): string => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** A busca da janela: o código ou a descrição contém o texto (sem acento nem caixa). */
export function filtrarLancamentos<T extends Pick<LancamentoDasOpcoes, "codigo" | "descricao">>(lancamentos: readonly T[], texto: string): T[] {
  const termo = semAcento(texto.trim());
  if (!termo) return [...lancamentos];
  return lancamentos.filter((l) => semAcento(l.codigo).includes(termo) || semAcento(l.descricao).includes(termo));
}

/** "CR-0023 · vence em 5 jan": o código e o prazo; a opção já recebida diz quando foi recebida (ou, sem a data, que venceu em tal dia). */
export function apoioDoLancamento(l: Pick<LancamentoDasOpcoes, "codigo" | "vencimento" | "etapa"> & { liquidadoEm?: string | null }, hoje: string): string {
  const dia = diaCurto(l.vencimento);
  if (l.liquidadoEm) return `${l.codigo} · ${l.etapa === "paga" ? "pago" : "recebido"} em ${diaCurto(l.liquidadoEm)}`;
  if (ETAPAS_JA_RECEBIDAS.includes(l.etapa)) return `${l.codigo} · recebido · venceu em ${dia}`;
  return `${l.codigo} · ${l.vencimento < hoje ? "venceu" : "vence"} em ${dia}`;
}

/** O texto da nota na faixa da janela: "NFS-e nº 1038 · emitida em 14 dez". */
export const apoioDaNotaNaFaixa = (nota: Pick<NotaFiscal, "modelo" | "numero" | "emitidaEm" | "tipo">): string =>
  `${tituloDaNota(nota)} · ${nota.tipo === "entrada" ? "emitida" : "recebida"} em ${diaCurto(nota.emitidaEm)}`;

/** O motivo que a correção guarda quando só o vínculo muda (a API exige motivo na correção). */
export const motivoDaVinculacao = (codigo: string): string => `Vinculada ao lançamento ${codigo}.`;

// ---------------------------------------------------------------- cancelar

export const TAMANHO_DO_MOTIVO_NO_CAMPO = 120;

/** O motivo do cancelamento: o texto limpo (espaços corridos viram um) e o problema, se houver. Nada fixo: a pessoa escolhe ou cria. */
export function motivoDoCancelamento(texto: string): { motivo?: string; erro?: string } {
  const motivo = texto.trim().replace(/\s+/g, " ");
  if (!motivo) return { erro: "Escolha o motivo na lista ou digite um novo e use “Criar motivo”." };
  if (motivo.length > MOTIVO_DO_CANCELAMENTO_MAX) return { erro: `Use até ${MOTIVO_DO_CANCELAMENTO_MAX} caracteres.` };
  return { motivo };
}

/** As duas linhas do pop-up (o Figma quebra onde está): a nota sai dos totais e se solta do lançamento (a que não tem lançamento não "se solta" de nada). */
export function linhasDoCancelamento(nota: Pick<NotaFiscal, "numero" | "lancamento">): { primeira: string; segunda: string } {
  return nota.lancamento
    ? { primeira: `A nº ${nota.numero} sai dos totais e se solta`, segunda: "do lançamento. Não dá para desfazer." }
    : { primeira: `A nº ${nota.numero} sai dos totais.`, segunda: "Não dá para desfazer." };
}

export const linhasDaExclusao = (nota: Pick<NotaFiscal, "numero">): { primeira: string; segunda: string } =>
  ({ primeira: `A nº ${nota.numero} some da lista. Use só`, segunda: "se ela foi registrada por engano." });

/** Empresa da nota (só para quem monta o campo de empresa). */
export const EMPRESAS_DAS_NOTAS: readonly CompanyKey[] = ["plugga", "waze"];
