import {
  ARQUIVO_DA_NOTA_MAX_BYTES,
  LIMITE_DA_LEITURA_DO_XML,
  MOTIVO_DA_NOTA_EXCLUIDA_SEM_MOTIVO,
  alcancaTela,
  formatoDoArquivoDaNota,
  INICIO_DO_ARQUIVO_DA_NOTA_BYTES,
  lerXmlDaNota,
  type Acesso,
  type ColunaDaListaDeNotas,
  type CompanyKey,
  type DadosDaNfe,
  type FormatoDoArquivoDaNota,
  type SituacaoDaListaDeNotas,
  type TipoDeLancamento,
  podeNoRecurso,
} from "@plugga/shared";

import { chaveDoMotivo, papelNoFinanceiro } from "./financeiro.rules";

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
    registraEntradas: podeNoRecurso(acesso, "financeiro.fiscal", "criar") || podeNoRecurso(acesso, "financeiro.receber", "editar"),
    registraSaidas: podeNoRecurso(acesso, "financeiro.fiscal", "criar"),
    gerencia: podeNoRecurso(acesso, "financeiro.fiscal", "editar") && papelNoFinanceiro(acesso).gerente,
  };
}

export const veLado = (papel: PapelNasNotas, tipo: TipoDeLancamento): boolean => (tipo === "entrada" ? papel.entradas : papel.saidas);
export const registraLado = (papel: PapelNasNotas, tipo: TipoDeLancamento): boolean => (tipo === "entrada" ? papel.registraEntradas : papel.registraSaidas);

// ---------------------------------------------------------------- lista

/**
 * O que cada situação da lista pede da nota (Figma 05A): "todas" traz a viva e a cancelada; "canceladas", só a cancelada; "sem lançamento"
 * e "sem arquivo", só a viva (a cancelada já perdeu o vínculo, e a falta dele ou do arquivo não é pendência de quem foi cancelada). A
 * excluída nunca aparece.
 */
export type CondicaoDaSituacaoDasNotas = { estados: readonly ("viva" | "cancelada")[]; semLancamento: boolean; semArquivo: boolean };

export function condicaoDaSituacaoDasNotas(situacao: SituacaoDaListaDeNotas): CondicaoDaSituacaoDasNotas {
  switch (situacao) {
    case "todas": return { estados: ["viva", "cancelada"], semLancamento: false, semArquivo: false };
    case "canceladas": return { estados: ["cancelada"], semLancamento: false, semArquivo: false };
    case "sem_lancamento": return { estados: ["viva"], semLancamento: true, semArquivo: false };
    case "sem_arquivo": return { estados: ["viva"], semLancamento: false, semArquivo: true };
  }
}

/** A coluna do banco (o número como inteiro, para 9 vir antes de 10) e o sentido, na ordem de desempate. */
export type CriterioDeOrdemDasNotas = { coluna: "emitida_em" | "numero" | "valor"; sentido: "ASC" | "DESC" };

/**
 * A ordem da lista: a coluna escolhida no sentido pedido e, para duas notas iguais nela, as outras colunas do mais recente ao mais antigo,
 * de modo que a página seguinte nunca repete nem pula uma nota. O desempate final (o id) fica com quem monta o SQL.
 */
export function ordemDasNotas(ordenar: ColunaDaListaDeNotas, ordem: "asc" | "desc"): CriterioDeOrdemDasNotas[] {
  const coluna = { emissao: "emitida_em", numero: "numero", valor: "valor" }[ordenar] as CriterioDeOrdemDasNotas["coluna"];
  const sentido = ordem === "asc" ? "ASC" : "DESC";
  const resto = (["emitida_em", "numero"] as const).filter((c) => c !== coluna);
  return [{ coluna, sentido }, ...resto.map((c) => ({ coluna: c, sentido: "DESC" as const }))];
}

/** O motivo da exclusão: opcional na tela (Figma 05H), com o texto padrão quando não vem. */
export const motivoDaExclusao = (motivo: string | undefined): string => motivo?.trim() || MOTIVO_DA_NOTA_EXCLUIDA_SEM_MOTIVO;

export const LIMITE_DE_MOTIVOS_DE_CANCELAMENTO_DAS_NOTAS = 30;

/**
 * Os motivos de cancelamento oferecidos na janela "Cancelar nota": recebe os textos do mais recente ao mais antigo e devolve até 30, sem
 * repetição (a grafia que vale é a do uso mais recente) e sem o texto padrão da exclusão, que não é motivo digitado por ninguém.
 */
export function motivosDeCancelamentoDistintos(textos: readonly (string | null)[], limite: number = LIMITE_DE_MOTIVOS_DE_CANCELAMENTO_DAS_NOTAS): string[] {
  const vistos = new Set<string>([chaveDoMotivo(MOTIVO_DA_NOTA_EXCLUIDA_SEM_MOTIVO)]);
  const motivos: string[] = [];
  for (const texto of textos) {
    const limpo = texto?.replace(/\s+/g, " ").trim();
    if (!limpo) continue;
    const chave = chaveDoMotivo(limpo);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    motivos.push(limpo);
    if (motivos.length >= limite) break;
  }
  return motivos;
}

// ---------------------------------------------------------------- arquivos em lote

/** Os tipos de arquivo que o formato pedido leva ao .zip: "todos" leva PDF e XML; os outros, só o formato. */
export const tiposDeArquivoDoZip = (formato: "todos" | "pdf" | "xml"): string[] =>
  formato === "pdf" ? ["application/pdf"] : formato === "xml" ? ["application/xml"] : ["application/pdf", "application/xml"];

const semCaracteresDeCaminho = (texto: string) => texto.replace(/[\\/:*?"<>|\r\n]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);

/** "aaaa-mm-dd · NF nº 1287 · Nome.pdf", o nome do arquivo da nota dentro do .zip (sem barra nem o que o sistema de arquivos não aceita). */
export function nomeDoArquivoDaNotaNoZip(n: { emitidaEm: string; numero: string; contraparte: string; tipoDoArquivo: string }): string {
  return `${n.emitidaEm} · NF nº ${n.numero} · ${semCaracteresDeCaminho(n.contraparte) || "Sem nome"}.${n.tipoDoArquivo === "application/pdf" ? "pdf" : "xml"}`;
}

// ---------------------------------------------------------------- travas

/**
 * A ORDEM ÚNICA DAS TRAVAS de tudo o que registra, corrige, vincula, cancela ou exclui uma nota (PLU-361). Quem precisa de mais de uma
 * as pega sempre nesta ordem, para duas operações nunca esperarem uma pela outra:
 *   1. a identidade fiscal da nota (o número, depois a chave de acesso): trava consultiva do Postgres, por transação;
 *   2. a linha da nota (`FOR UPDATE`), quando ela já existe;
 *   3. a(s) linha(s) da(s) cobrança(s) (`FOR UPDATE`), em ordem crescente de id: é o gatilho do banco quem as pega, sob a trava,
 *      para conferir o estado e mover a etapa.
 * Registrar pela ficha (que trava a cobrança para planejar a ação) pega a identidade ANTES da cobrança. Corrigir e trocar o arquivo
 * calculam a identidade que a nota terá de uma leitura prévia, travam a identidade, depois a nota, e conferem sob o lock que a nota não
 * mudou nesse meio tempo (se mudou, recusam com "a nota mudou": quem espera por uma trava nunca segura uma anterior na ordem). Cancelar
 * e excluir pegam a nota (não há identidade nova) e deixam a cobrança para o gatilho.
 */
export type IdentidadeFiscal = { empresa: string; tipo: TipoDeLancamento; modelo: string; serie: string | null; fornecedorId: string | null; numero: string };

/** O número: o mesmo para a mesma empresa, tipo, modelo, série, emitente (o fornecedor, na saída) e número. */
export const chaveDaTravaDaIdentidade = (n: IdentidadeFiscal): string =>
  `nota-fiscal.${n.empresa}.${n.tipo}.${n.modelo}.${n.serie ?? ""}.${n.tipo === "saida" ? (n.fornecedorId ?? "") : ""}.${n.numero}`;

/** A chave de acesso, única no país. */
export const chaveDaTravaDaChaveDeAcesso = (chave: string): string => `nota-fiscal.chave.${chave}`;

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
 * boleto, o envio ou o recebimento sem a nota que os origina. A cobrança cancelada já não sustenta nada.
 */
export const etapaImpedeBaixaDaNota = (etapa: string, cancelado: boolean): boolean =>
  !cancelado && ["boleto_gerado", "enviada", "recebida", "conciliada"].includes(etapa);

/** Por que a nota não sai do lançamento, na língua de cada lado: na conta a pagar não há boleto nem envio. */
export const porQueANotaNaoSai = (tipo: TipoDeLancamento): string =>
  tipo === "saida" ? "já foi paga e conciliada com o extrato" : "já passou da etapa da NF (boleto, envio ou recebimento)";

export const ROTULO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze Energia" };
const diaLegivel = (dia: string) => dia.split("-").reverse().join("/");

export function mensagemDoNumeroRepetido(repetida: { tipo: TipoDeLancamento; empresa: CompanyKey; numero: string; emitidaEm: string; contraparte: string; registradaPor: string | null }): string {
  const empresa = ROTULO_DA_EMPRESA[repetida.empresa];
  return repetida.tipo === "entrada"
    ? `A ${empresa} já emitiu a nota nº ${repetida.numero}, em ${diaLegivel(repetida.emitidaEm)}, para ${repetida.contraparte}.`
    : `A nota nº ${repetida.numero} de ${repetida.contraparte} já está registrada na ${empresa}, emitida em ${diaLegivel(repetida.emitidaEm)}.`;
}

// ---------------------------------------------------------------- arquivo

/** O que o XML de NF-e diz da nota: número, série e chave. É o que se guarda para conferir correções e trocas depois. */
export type IdentidadeDoXml = { numero: string; serie: string; chave: string };

export type ConferenciaDoArquivo = {
  formato: FormatoDoArquivoDaNota | null;
  tipo: "application/pdf" | "application/xml" | null;
  /** PDF acima de 25 MB. */
  grande: boolean;
  /** XML acima dos 2 MB do leitor: não se guarda o que não se lê. */
  xmlGrande: boolean;
  /** O que o XML da NF-e diz; nulo se o arquivo é PDF ou um XML que não é de NF-e. */
  dados: DadosDaNfe | null;
  identidade: IdentidadeDoXml | null;
  /** O que impede o arquivo: não bate com o informado, ou se declara NF-e e não dá para ler. */
  problemas: { campo: string; problema: string }[];
  /** O que não impede, mas fica no histórico: um XML que não é de NF-e foi guardado sem conferência. */
  avisos: string[];
};

export const PROBLEMA_DO_XML_ILEGIVEL = "O XML se declara NF-e, mas não foi possível lê-lo (sem o número, a série ou a chave). Envie o XML original da NF-e ou o PDF.";
export const PROBLEMA_DO_XML_MALFORMADO = "O XML está malformado, tem DTD ou passa dos limites de leitura. Envie o XML original da nota ou o PDF.";
export const AVISO_DO_XML_DE_OUTRO_TIPO = "O XML não é de NF-e: não foi conferido com o número, a série e a chave informados.";

/**
 * O número, a série e a chave que o XML diz, contra os da nota. A série e a chave só contradizem quando a nota as tem; com
 * `serieObrigatoria` (a nota já guarda o XML de NF-e e a série dele), apagar a série também é contradizer.
 */
export function cruzarComANota(
  xml: IdentidadeDoXml,
  nota: { numero: string; serie: string | null; chaveDeAcesso: string | null },
  opcoes: { serieObrigatoria?: boolean } = {},
): { campo: string; problema: string }[] {
  const problemas: { campo: string; problema: string }[] = [];
  if (xml.numero !== nota.numero) problemas.push({ campo: "numero", problema: `O número do XML (${xml.numero}) é diferente do da nota (${nota.numero}).` });
  if (opcoes.serieObrigatoria && !nota.serie) problemas.push({ campo: "serie", problema: `O XML da NF-e é da série ${xml.serie}: a série da nota não se apaga.` });
  else if (nota.serie && xml.serie !== nota.serie) problemas.push({ campo: "serie", problema: `A série do XML (${xml.serie}) é diferente da da nota (${nota.serie}).` });
  if (nota.chaveDeAcesso && xml.chave !== nota.chaveDeAcesso) problemas.push({ campo: "chaveDeAcesso", problema: "A chave de acesso do XML é diferente da da nota." });
  return problemas;
}

/**
 * Confere o arquivo pelo conteúdo, nunca pelo nome: PDF até 25 MB ou XML até 2 MB (o que o leitor lê). O
 * XML cuja raiz é de NF-e tem de ser lido e bater com a nota (número, série e chave); o que tem raiz de NF-e e
 * não se lê (sem número, série ou chave), e o que está malformado, são recusados, para não passar por municipal. A classificação é pela estrutura do
 * documento inteiro, não pelos primeiros bytes. Sem `informado` (troca e correção), o cruzamento fica para a gravação,
 * sob o lock da nota. O XML de outro tipo (NFS-e municipal, por exemplo)
 * é guardado sem cruzar nada, com aviso.
 */
export function conferirArquivoDaNota(
  conteudo: Buffer,
  _nomeOriginal: string,
  informado: { numero: string; serie: string | null; chaveDeAcesso: string | null } | null,
): ConferenciaDoArquivo {
  const vazio: ConferenciaDoArquivo = { formato: null, tipo: null, grande: false, xmlGrande: false, dados: null, identidade: null, problemas: [], avisos: [] };
  if (conteudo.length === 0) return vazio;
  if (conteudo.length > ARQUIVO_DA_NOTA_MAX_BYTES) return { ...vazio, grande: true };
  // Só a triagem pelos primeiros bytes (BOM, espaços e a primeira marca); quem decide o que o XML é, é o leitor.
  const formato = formatoDoArquivoDaNota(conteudo.subarray(0, INICIO_DO_ARQUIVO_DA_NOTA_BYTES));
  if (formato === null) return vazio;
  if (formato === "pdf") return { ...vazio, formato, tipo: "application/pdf" };
  if (conteudo.length > LIMITE_DA_LEITURA_DO_XML) return { ...vazio, formato, tipo: "application/xml", xmlGrande: true };
  const leitura = lerXmlDaNota(conteudo.toString("utf8"));
  if (leitura.situacao === "outro") return { ...vazio, formato, tipo: "application/xml", avisos: [AVISO_DO_XML_DE_OUTRO_TIPO] };
  if (leitura.situacao === "malformado") return { ...vazio, formato, tipo: "application/xml", problemas: [{ campo: "arquivo", problema: PROBLEMA_DO_XML_MALFORMADO }] };
  if (leitura.situacao === "nfe_ilegivel") return { ...vazio, formato, tipo: "application/xml", problemas: [{ campo: "arquivo", problema: PROBLEMA_DO_XML_ILEGIVEL }] };
  const { dados } = leitura;
  const identidade: IdentidadeDoXml = { numero: dados.numero!, serie: dados.serie!, chave: dados.chave! };
  return { ...vazio, formato, tipo: "application/xml", dados, identidade, problemas: informado ? cruzarComANota(identidade, informado) : [] };
}

/** O que o XML diz de CNPJ e a empresa da nota não confere: aviso no histórico, nunca recusa (a nota pode ser da matriz ou de filial). */
export function avisosDoXml(dados: DadosDaNfe | null, tipo: TipoDeLancamento, cnpjDaEmpresa: string | null): string[] {
  if (!dados || !cnpjDaEmpresa) return [];
  if (tipo === "entrada") {
    return dados.emitenteDocumento && dados.emitenteDocumento !== cnpjDaEmpresa ? ["O CNPJ do emitente do XML não é o da empresa da nota."] : [];
  }
  return dados.destinatarioDocumento && dados.destinatarioDocumento !== cnpjDaEmpresa ? ["O CNPJ do destinatário do XML não é o da empresa da nota."] : [];
}
