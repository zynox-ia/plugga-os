import {
  ARQUIVO_DA_NOTA_MAX_BYTES,
  LIMITE_DA_LEITURA_DO_XML,
  alcancaTela,
  dadosDaNfe,
  formatoDoArquivoDaNota,
  type Acesso,
  type CompanyKey,
  type DadosDaNfe,
  type FormatoDoArquivoDaNota,
  type TipoDeLancamento,
} from "@plugga/shared";

import { papelNoFinanceiro } from "./financeiro.rules";

/**
 * Regras puras das notas fiscais (PLU-361): quem alcança o quê, a conferência do arquivo, as
 * diferenças de uma correção e as mensagens. Sem banco nem relógio implícito.
 */

// ---------------------------------------------------------------- acesso

export type PapelNasNotas = {
  /** Vê as notas de entrada: a tela Fiscal ou Contas a receber. */
  entradas: boolean;
  /** Vê as notas de saída: a tela Fiscal ou Contas a pagar. */
  saidas: boolean;
  /** Registra nota de entrada: a tela Fiscal, ou Contas a receber (a ficha da cobrança cria a nota). */
  registraEntradas: boolean;
  /** Registra nota de saída: só a tela Fiscal. */
  registraSaidas: boolean;
  /** Corrige, cancela e exclui: a gerência do Financeiro com a tela Fiscal (é o que o RLS confere). */
  gerencia: boolean;
};

export function papelNasNotas(acesso: Acesso | undefined): PapelNasNotas {
  if (!acesso) return { entradas: false, saidas: false, registraEntradas: false, registraSaidas: false, gerencia: false };
  const fiscal = alcancaTela(acesso, "financeiro.fiscal");
  const receber = alcancaTela(acesso, "financeiro.receber");
  const pagar = alcancaTela(acesso, "financeiro.pagar");
  return {
    entradas: fiscal || receber,
    saidas: fiscal || pagar,
    registraEntradas: fiscal || receber,
    registraSaidas: fiscal,
    gerencia: fiscal && papelNoFinanceiro(acesso).gerente,
  };
}

export const veLado = (papel: PapelNasNotas, tipo: TipoDeLancamento): boolean => (tipo === "entrada" ? papel.entradas : papel.saidas);
export const registraLado = (papel: PapelNasNotas, tipo: TipoDeLancamento): boolean => (tipo === "entrada" ? papel.registraEntradas : papel.registraSaidas);

// ---------------------------------------------------------------- campos

export const problemaDaDataDaNota = (emitidaEm: string, hoje: string): string | null =>
  emitidaEm > hoje ? "A data de emissão não pode ser depois de hoje." : null;

/** O antes e o depois dos campos que mudaram, em texto: é o que o histórico da correção guarda. */
export function diferencasDosCampos(
  antes: Readonly<Record<string, string | null>>,
  depois: Readonly<Record<string, string | null>>,
): Record<string, { de: string | null; para: string | null }> {
  const mudou: Record<string, { de: string | null; para: string | null }> = {};
  for (const campo of Object.keys(depois)) {
    const de = antes[campo] ?? null;
    const para = depois[campo] ?? null;
    if (de !== para) mudou[campo] = { de, para };
  }
  return mudou;
}

/**
 * Do boleto em diante a nota sustenta uma cobrança já emitida: cancelá-la ou excluí-la deixaria o
 * boleto, o envio ou o recebimento sem a nota que os origina.
 */
export const etapaImpedeBaixaDaNota = (etapa: string): boolean => ["boleto_gerado", "enviada", "recebida", "conciliada"].includes(etapa);

export const ROTULO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze Energia" };
const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

export function mensagemDoNumeroRepetido(repetida: { tipo: TipoDeLancamento; empresa: CompanyKey; numero: string; emitidaEm: string; contraparte: string; registradaPor: string | null }): string {
  const empresa = ROTULO_DA_EMPRESA[repetida.empresa];
  return repetida.tipo === "entrada"
    ? `A ${empresa} já tem a nota de entrada nº ${repetida.numero}, emitida em ${diaLegivel(repetida.emitidaEm)} para ${repetida.contraparte}.`
    : `A nota nº ${repetida.numero} de ${repetida.contraparte} já está registrada na ${empresa}, emitida em ${diaLegivel(repetida.emitidaEm)}.`;
}

// ---------------------------------------------------------------- arquivo

export type ConferenciaDoArquivo = {
  formato: FormatoDoArquivoDaNota | null;
  tipo: "application/pdf" | "application/xml" | null;
  /** Acima de 25 MB. */
  grande: boolean;
  /** O que o XML da NF-e diz; nulo se o arquivo não é um XML de NF-e (ou passa do limite de leitura). */
  dados: DadosDaNfe | null;
  /** O que não bate entre o arquivo e o que foi informado, por campo da nota. */
  problemas: { campo: string; problema: string }[];
};

/**
 * Confere o arquivo pelo conteúdo, nunca pelo nome: PDF ou XML, até 25 MB. O XML de NF-e é lido
 * (até 2 MB) com o leitor seguro do pacote compartilhado e cruzado com o que foi informado: a chave
 * de acesso (quando informada) e o número têm de ser os da nota. Um XML que não é de NF-e (uma NFS-e
 * municipal) é guardado sem cruzamento.
 */
export function conferirArquivoDaNota(
  conteudo: Buffer,
  _nomeOriginal: string,
  informado: { numero: string; chaveDeAcesso: string | null },
): ConferenciaDoArquivo {
  const vazio = { formato: null, tipo: null, grande: false, dados: null, problemas: [] };
  if (conteudo.length === 0) return vazio;
  if (conteudo.length > ARQUIVO_DA_NOTA_MAX_BYTES) return { ...vazio, grande: true };
  const formato = formatoDoArquivoDaNota(conteudo.subarray(0, 64));
  if (formato === null) return vazio;
  if (formato === "pdf") return { ...vazio, formato, tipo: "application/pdf" };
  const dados = conteudo.length <= LIMITE_DA_LEITURA_DO_XML ? dadosDaNfe(conteudo.toString("utf8")) : null;
  const problemas: { campo: string; problema: string }[] = [];
  if (dados) {
    if (informado.chaveDeAcesso && dados.chave && dados.chave !== informado.chaveDeAcesso) {
      problemas.push({ campo: "chaveDeAcesso", problema: "A chave de acesso do XML é diferente da informada." });
    }
    if (dados.numero && dados.numero !== informado.numero) {
      problemas.push({ campo: "numero", problema: `O número do XML (${dados.numero}) é diferente do informado.` });
    }
  }
  return { ...vazio, formato, tipo: "application/xml", dados, problemas };
}

/** O que o XML diz de CNPJ e a empresa da nota não confere: aviso no histórico, nunca recusa (a nota pode ser da matriz ou de filial). */
export function avisosDoXml(dados: DadosDaNfe | null, tipo: TipoDeLancamento, cnpjDaEmpresa: string | null): string[] {
  if (!dados || !cnpjDaEmpresa) return [];
  if (tipo === "entrada") {
    return dados.emitenteDocumento && dados.emitenteDocumento !== cnpjDaEmpresa ? ["O CNPJ do emitente do XML não é o da empresa da nota."] : [];
  }
  return dados.destinatarioDocumento && dados.destinatarioDocumento !== cnpjDaEmpresa ? ["O CNPJ do destinatário do XML não é o da empresa da nota."] : [];
}
