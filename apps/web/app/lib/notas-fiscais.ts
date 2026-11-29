import {
  ARQUIVO_DA_NOTA_MAX_BYTES as TETO_DO_ARQUIVO_DA_NOTA,
  formatoDoArquivoDaNota,
  INICIO_DO_ARQUIVO_DA_NOTA_BYTES as INICIO_DO_ARQUIVO,
  type CompanyKey,
  type CriarNota,
  type EditarNota,
  type EtapaDeLancamento,
  type ListaDasNotas,
  type ModeloDaNota,
  type NotaFiscal as NotaDaApi,
} from "@plugga/shared";

import { hojeEmManaus } from "./compras.ts";
import { lerIntervalo, type IntervaloLivre } from "./periodo-livre.ts";

/**
 * Notas fiscais (PLU-361), no navegador: o que a tela mostra e monta sobre a API de notas. A lista, o
 * resumo dos lados, a busca e as conferências de repetição são da API; aqui ficam os rótulos, o período,
 * o estado no endereço, a conversão da resposta no que os cards, a lista e a ficha leem, e a conferência
 * rápida do formulário (a mesma regra da API, para a pessoa ver o erro antes de enviar).
 *
 * Entradas = notas de receita, emitidas pela empresa para clientes; saídas = notas de despesa, recebidas
 * de fornecedores. O mesmo sentido de Lançamentos.
 */

export type TipoDaNota = "entrada" | "saida";
export const tiposDaNota: readonly TipoDaNota[] = ["entrada", "saida"];

export type FormatoDoArquivo = "pdf" | "xml";
export type ArquivoDaNota = { nome: string; formato: FormatoDoArquivo; tamanho: number };

/** Cliente (nas entradas) ou fornecedor (nas saídas). */
export type ContraparteDaNota = { id: string; nome: string; papel: "cliente" | "fornecedor"; cidade?: string | null; uf?: string | null };

/** O local da lista: "Cidade – UF"; sem UF, só a cidade; sem cidade, nada (a linha some). */
export const localDaContraparte = (c: Pick<ContraparteDaNota, "cidade" | "uf">): string => {
  const cidade = c.cidade?.trim();
  const uf = c.uf?.trim();
  return cidade ? (uf ? `${cidade} – ${uf}` : cidade) : "";
};

/** O lançamento que a nota acompanha (ou pode acompanhar): a cobrança (CR) de uma entrada ou a conta a pagar (CP) de uma saída. */
export type LancamentoParaNota = {
  id: string;
  codigo: string;
  empresa: CompanyKey;
  contraparteId: string | null;
  descricao: string;
  /** Decimal em texto ("1450.00"), como na API. */
  valor: string;
  vencimento: string;
  /** O rótulo da etapa ("NF emitida"). */
  situacao: string;
  /** O número da nota que já o acompanha: o lançamento só tem uma. */
  notaNumero: string | null;
};

export type NotaFiscal = {
  id: string;
  tipo: TipoDaNota;
  empresa: CompanyKey;
  modelo: ModeloDaNota;
  /** Só algarismos, sem zeros à esquerda ("1287"). */
  numero: string;
  serie: string | null;
  chaveDeAcesso: string | null;
  emitidaEm: string;
  valor: string;
  contraparte: ContraparteDaNota;
  lancamento: (Pick<LancamentoParaNota, "id" | "codigo" | "descricao" | "valor" | "vencimento" | "situacao">) | null;
  arquivo: ArquivoDaNota | null;
  /** O dia (AAAA-MM-DD, Manaus) em que foi registrada. */
  registradaEm: string;
  registradaPor: string;
  /** Presente quando a nota foi cancelada: ela fica na lista, fora dos totais e sem vínculo. */
  cancelada?: { em: string; motivo: string; por: string };
  /** O que a pessoa pode fazer com ela (a API decide: a gerência do Financeiro com a tela Fiscal). */
  pode: { corrigir: boolean; cancelar: boolean; excluir: boolean };
};

export const ROTULO_DO_TIPO_DA_NOTA: Record<TipoDaNota, { lado: string; singular: string; contraparte: string; artigo: string }> = {
  entrada: { lado: "Entradas", singular: "nota de entrada", contraparte: "Cliente", artigo: "o cliente" },
  saida: { lado: "Saídas", singular: "nota de saída", contraparte: "Fornecedor", artigo: "o fornecedor" },
};

export const ROTULO_DO_MODELO: Record<ModeloDaNota, string> = { nfe: "NF-e", nfse: "NFS-e", outra: "Nota" };

const ROTULO_DA_ETAPA: Record<EtapaDeLancamento, string> = {
  aberta: "Aberta", aprovada: "Aprovada", paga: "Paga", gerada: "Gerada", nf_emitida: "NF emitida", boleto_gerado: "Boleto gerado",
  enviada: "Enviada", recebida: "Recebida", conciliada: "Conciliada",
};

/** A nota como a API manda, no formato que os cards, a lista e a ficha leem. */
export function notaDaApi(n: NotaDaApi): NotaFiscal {
  return {
    id: n.id,
    tipo: n.tipo,
    empresa: n.empresa,
    modelo: n.modelo,
    numero: n.numero,
    serie: n.serie,
    chaveDeAcesso: n.chaveDeAcesso,
    emitidaEm: n.emitidaEm,
    valor: n.valor,
    contraparte: { id: n.contraparte.id, nome: n.contraparte.nome, papel: n.contraparte.papel, ...(n.contraparte.cidade ? { cidade: n.contraparte.cidade } : {}), ...(n.contraparte.uf ? { uf: n.contraparte.uf } : {}) },
    lancamento: n.lancamento
      ? { id: n.lancamento.id, codigo: n.lancamento.codigo, descricao: n.lancamento.descricao, valor: n.lancamento.valor, vencimento: n.lancamento.vencimento, situacao: n.lancamento.cancelado ? "Cancelado" : ROTULO_DA_ETAPA[n.lancamento.etapa] }
      : null,
    arquivo: n.arquivo,
    registradaEm: hojeEmManaus(new Date(n.registrada.em)),
    registradaPor: n.registrada.por?.nome ?? "alguém da equipe",
    ...(n.cancelada ? { cancelada: { em: hojeEmManaus(new Date(n.cancelada.em)), motivo: n.cancelada.motivo, por: n.cancelada.por?.nome ?? "alguém da equipe" } } : {}),
    pode: n.pode,
  };
}

/** Os lançamentos que a API oferece ao formulário, no formato do menu. */
export const lancamentoParaNotaDaApi = (l: { id: string; codigo: string; empresa: CompanyKey; contraparteId: string | null; descricao: string; valor: string; vencimento: string; etapa: EtapaDeLancamento; notaNumero: string | null }): LancamentoParaNota => ({
  id: l.id, codigo: l.codigo, empresa: l.empresa, contraparteId: l.contraparteId, descricao: l.descricao, valor: l.valor, vencimento: l.vencimento, situacao: ROTULO_DA_ETAPA[l.etapa], notaNumero: l.notaNumero,
});

// ---------------------------------------------------------------- filtros

export const periodosDasNotas = ["mes", "mes-anterior", "90d", "ano"] as const;
export type PeriodoDasNotas = (typeof periodosDasNotas)[number];
export const ROTULO_DO_PERIODO_DAS_NOTAS: Record<PeriodoDasNotas, string> = {
  mes: "Este mês",
  "mes-anterior": "Mês passado",
  "90d": "Últimos 90 dias",
  ano: "Este ano",
};

/** `intervalo` é o período personalizado (De e Até livres) e vale mais que o atalho `periodo`. */
export type FiltrosDasNotas = { empresa?: CompanyKey; periodo?: PeriodoDasNotas; intervalo?: IntervaloLivre; busca?: string };

const doisDigitos = (n: number) => String(n).padStart(2, "0");
const diaIso = (d: Date) => `${d.getUTCFullYear()}-${doisDigitos(d.getUTCMonth() + 1)}-${doisDigitos(d.getUTCDate())}`;
const partes = (dia: string) => dia.split("-").map(Number) as [number, number, number];

/** "AAAA-MM-DD" mais (ou menos) `dias`. */
export function somarDias(dia: string, dias: number): string {
  const [ano, mes, d] = partes(dia);
  return diaIso(new Date(Date.UTC(ano, mes - 1, d + dias)));
}

/** De e até (inclusive) do período, em dias de Manaus. */
export function intervaloDasNotas(periodo: PeriodoDasNotas, hoje: string): { de: string; ate: string } {
  const [ano, mes] = partes(hoje);
  if (periodo === "mes") return { de: diaIso(new Date(Date.UTC(ano, mes - 1, 1))), ate: hoje };
  if (periodo === "mes-anterior") return { de: diaIso(new Date(Date.UTC(ano, mes - 2, 1))), ate: diaIso(new Date(Date.UTC(ano, mes - 1, 0))) };
  if (periodo === "90d") return { de: somarDias(hoje, -89), ate: hoje };
  return { de: `${ano}-01-01`, ate: hoje };
}

/** "000.001.287" → "1287": o número só tem algarismos, sem zeros à esquerda. */
export const numeroNormalizado = (texto: string): string => texto.replace(/\D/g, "").replace(/^0+/, "");

export const temFiltroNasNotas = (f: FiltrosDasNotas): boolean => Boolean(f.empresa || f.periodo || f.intervalo || f.busca?.trim());

/** Quantas notas cada pedido à API traz: a tela pede mais por "Ver mais". */
export const NOTAS_POR_PEDIDO = 100;

/**
 * Os parâmetros do pedido da lista à API: o lado, a empresa, o intervalo de emissão (o personalizado vale mais
 * que o atalho) e a busca. Valores vazios ficam de fora.
 */
export function consultaDasNotas(lado: TipoDaNota, filtros: FiltrosDasNotas, hoje: string, deslocamento = 0): Record<string, string> {
  const intervalo = filtros.intervalo ?? (filtros.periodo ? intervaloDasNotas(filtros.periodo, hoje) : null);
  const consulta: Record<string, string> = { lado, limite: String(NOTAS_POR_PEDIDO) };
  if (filtros.empresa) consulta.empresa = filtros.empresa;
  if (intervalo) { consulta.de = intervalo.de; consulta.ate = intervalo.ate; }
  const busca = filtros.busca?.trim();
  if (busca) consulta.busca = busca;
  if (deslocamento > 0) consulta.deslocamento = String(deslocamento);
  return consulta;
}

/** Sem acento nem caixa, para a busca por nome. */
const semAcento = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * A nota recém-salva passa nos filtros da tela? Se não passar, a tela os tira para ela aparecer. A busca por número ou nome
 * é da API; aqui é uma aproximação (o número contém os algarismos, o nome contém o texto).
 */
export function notaApareceNosFiltros(nota: NotaFiscal, filtros: FiltrosDasNotas, hoje: string): boolean {
  if (filtros.empresa && nota.empresa !== filtros.empresa) return false;
  const intervalo = filtros.intervalo ?? (filtros.periodo ? intervaloDasNotas(filtros.periodo, hoje) : null);
  if (intervalo && (nota.emitidaEm < intervalo.de || nota.emitidaEm > intervalo.ate)) return false;
  const busca = filtros.busca?.trim();
  if (!busca) return true;
  const digitos = numeroNormalizado(busca);
  return (digitos !== "" && nota.numero.includes(digitos)) || semAcento(nota.contraparte.nome).includes(semAcento(busca));
}

/**
 * O que o menu de cliente ou fornecedor passa a oferecer depois de uma busca: o que casou com ela (as referenciadas, dos lançamentos,
 * só dão o nome). Se a busca falhou, a oferta fica VAZIA e a falha é avisada: a lista antiga era de outro termo.
 */
export function ofertaDaBusca(resposta: { ok: true; dados: { contrapartes: ContraparteDaNota[]; referenciadas?: ContraparteDaNota[] } } | { ok: false; erro: unknown }): { ids: string[]; conhecidas: ContraparteDaNota[]; falhou: boolean } {
  if (!resposta.ok) return { ids: [], conhecidas: [], falhou: true };
  const { contrapartes, referenciadas = [] } = resposta.dados;
  return { ids: contrapartes.map((c) => c.id), conhecidas: [...contrapartes, ...referenciadas], falhou: false };
}

/**
 * O que a tela guarda da leitura da lista: a lista da API (com o resumo dos lados), as notas no formato da tela e o erro da última leitura.
 * `chave` diz de que pedido é: o filtro (lado, empresa, período, busca) mais a sequência (a releitura depois de salvar). Toda resposta
 * (leitura ou "Ver mais") leva a chave do pedido e só vale se for a que a tela quer AGORA (`vigente`): uma resposta atrasada de um filtro que
 * a pessoa já deixou não reassenta a lista antiga nem apaga o erro do filtro novo.
 */
export type LeituraDasNotas = { chave: string | null; lista: ListaDasNotas | null; notas: NotaFiscal[]; erro: string | null };

/**
 * O que a tela guarda depois de uma leitura da lista. Deu certo: o que chegou. Falhou sob um filtro novo (lado, empresa, período, busca):
 * a lista anterior era de OUTRO filtro e não pode seguir na tela, então sai junto com o resumo (a tela mostra "—") e o erro aparece, com
 * "Tentar de novo". Falhou a atualização por baixo (depois de salvar, cancelar ou excluir), que é do mesmo filtro: a lista fica como está
 * (com a chave nova, para o "Ver mais" seguinte valer). Resposta de uma chave que não é a vigente é descartada.
 */
export function depoisDaLeitura(
  atual: LeituraDasNotas,
  resultado: { ok: true; chave: string; lista: ListaDasNotas; notas: NotaFiscal[] } | { ok: false; chave: string; mensagem: string },
  silenciosa: boolean,
  vigente: string,
): LeituraDasNotas {
  if (resultado.chave !== vigente) return atual;
  if (resultado.ok) return { chave: resultado.chave, lista: resultado.lista, notas: resultado.notas, erro: null };
  return silenciosa ? { ...atual, chave: resultado.chave } : { chave: resultado.chave, lista: null, notas: [], erro: resultado.mensagem };
}

/**
 * "Ver mais": as notas que chegaram entram depois das que a tela já tem, sem repetir; a lista nova leva o total e o resumo de agora. Só vale se
 * o pedido, a leitura de agora e a chave vigente são da mesma chave; senão a resposta (que ficou para trás) é descartada.
 */
export function depoisDaMaisNotas(atual: LeituraDasNotas, resposta: { chave: string; lista: ListaDasNotas; novas: readonly NotaFiscal[] }, vigente: string): LeituraDasNotas {
  if (resposta.chave !== vigente || atual.chave !== vigente) return atual;
  return { chave: atual.chave, lista: resposta.lista, notas: [...atual.notas, ...resposta.novas.filter((n) => !atual.notas.some((a) => a.id === n.id))], erro: null };
}

export const quantasNotas = (n: number, tipo?: TipoDaNota): string =>
  `${n === 0 ? "Nenhuma" : n} ${n === 0 || n === 1 ? "nota" : "notas"}${tipo ? ` de ${tipo === "entrada" ? "entrada" : "saída"}` : ""}`;

/** Soma em centavos (BigInt), para comparar valores sem erro de ponto flutuante. */
export const centavosDaNota = (valor: string): bigint => {
  const [inteiro = "0", fracao = ""] = valor.split(".");
  const sinal = inteiro.startsWith("-") ? -1n : 1n;
  return sinal * (BigInt(inteiro.replace("-", "") || "0") * 100n + BigInt((fracao + "00").slice(0, 2)));
};

// ---------------------------------------------------------------- arquivo

export const ARQUIVO_DA_NOTA_MAX_BYTES = TETO_DO_ARQUIVO_DA_NOTA;

/** O formato pelo conteúdo, não pelo nome (a mesma regra da API). */
export const formatoPeloConteudo = formatoDoArquivoDaNota;

/** Quantos bytes do começo do arquivo o navegador lê para decidir o formato: os mesmos que a API lê. */
export const INICIO_DO_ARQUIVO_DA_NOTA_BYTES = INICIO_DO_ARQUIVO;
export const lerInicioDoArquivo = async (arquivo: Blob): Promise<Uint8Array> => new Uint8Array(await arquivo.slice(0, INICIO_DO_ARQUIVO_DA_NOTA_BYTES).arrayBuffer());

export function problemaDoArquivo(arquivo: { tamanho: number; formato: FormatoDoArquivo | null } | null): string | null {
  if (!arquivo) return null;
  if (arquivo.tamanho === 0) return "O arquivo está vazio.";
  if (arquivo.tamanho > ARQUIVO_DA_NOTA_MAX_BYTES) return "O arquivo passa de 25 MB.";
  if (!arquivo.formato) return "Anexe o PDF (DANFE) ou o XML da nota. Este arquivo não é nenhum dos dois.";
  if (arquivo.formato === "xml" && arquivo.tamanho > 2 * 1024 * 1024) return "O XML passa de 2 MB. Envie o XML original da NF-e ou o PDF.";
  return null;
}

// ---------------------------------------------------------------- formulário

export type CamposDaNota = {
  tipo: TipoDaNota;
  empresa: CompanyKey | "";
  numero: string;
  emitidaEm: string;
  /** Decimal em texto, como o CurrencyField devolve ("2640.00"); vazio é "". */
  valor: string;
  contraparteId: string;
  /** O id do lançamento ("" é sem vínculo). */
  lancamento: string;
  /** O formato vem do conteúdo; nulo quando não é PDF nem XML. */
  arquivo: (Omit<ArquivoDaNota, "formato"> & { formato: FormatoDoArquivo | null }) | null;
  /** O que o XML da NF-e diz e o formulário não mostra: vai junto, para a nota nascer completa. */
  modelo?: ModeloDaNota;
  serie?: string;
  chaveDeAcesso?: string;
};

export type CampoDaNota = "empresa" | "numero" | "emitidaEm" | "valor" | "contraparteId" | "lancamento" | "arquivo";
/** A ordem dos campos no formulário: o foco vai para o primeiro com erro. */
export const ORDEM_DOS_CAMPOS: readonly CampoDaNota[] = ["arquivo", "empresa", "lancamento", "contraparteId", "numero", "emitidaEm", "valor"];

export const ROTULO_DA_EMPRESA_NA_NOTA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze Energia" };

/**
 * A conferência rápida do formulário, com as mesmas mensagens da API: obrigatórios, número, emissão, valor,
 * arquivo e o lançamento escolhido (mesma empresa e mesmo cliente ou fornecedor). Número repetido e lançamento que já
 * tem nota só a API sabe: voltam por campo na resposta.
 */
export function validarCampos(campos: CamposDaNota, contexto: { hoje: string; lancamento: LancamentoParaNota | null }): Partial<Record<CampoDaNota, string>> {
  const erros: Partial<Record<CampoDaNota, string>> = {};
  const numero = numeroNormalizado(campos.numero);
  if (!campos.empresa) erros.empresa = "Escolha a empresa da nota.";

  if (!campos.numero.trim()) erros.numero = "Informe o número da nota.";
  else if (/[^\d.\s]/.test(campos.numero)) erros.numero = "Use só algarismos no número, como 1287.";
  else if (!numero) erros.numero = "O número da nota começa em 1.";
  else if (numero.length > 9) erros.numero = "O número da nota tem até 9 algarismos.";

  if (!campos.emitidaEm) erros.emitidaEm = "Informe a data de emissão.";
  else if (campos.emitidaEm > contexto.hoje) erros.emitidaEm = "A data de emissão não pode ser depois de hoje.";

  if (!campos.valor) erros.valor = "Informe o valor da nota.";
  else if (centavosDaNota(campos.valor) <= 0n) erros.valor = "O valor da nota precisa ser maior que zero.";

  if (!campos.contraparteId) erros.contraparteId = campos.tipo === "entrada" ? "Escolha o cliente da nota." : "Escolha o fornecedor que emitiu a nota.";

  const l = contexto.lancamento;
  if (campos.lancamento && l) {
    if (campos.empresa && l.empresa !== campos.empresa) erros.lancamento = "O lançamento precisa ser da mesma empresa e do mesmo sentido da nota.";
    else if (campos.contraparteId && l.contraparteId && l.contraparteId !== campos.contraparteId) erros.lancamento = `O lançamento é de outro ${campos.tipo === "entrada" ? "cliente" : "fornecedor"}.`;
    else if (l.notaNumero) erros.lancamento = `${l.codigo} já tem a nota nº ${l.notaNumero}.`;
  }

  const problema = problemaDoArquivo(campos.arquivo);
  if (problema) erros.arquivo = problema;
  return erros;
}

/** O que o formulário diz (sem arquivo: ele vai à parte, no multipart) no formato do registro da API. */
export function corpoDoRegistro(campos: CamposDaNota): CriarNota {
  return {
    tipo: campos.tipo,
    empresa: campos.empresa as CompanyKey,
    modelo: campos.modelo ?? (campos.tipo === "entrada" ? "nfse" : "nfe"),
    numero: numeroNormalizado(campos.numero),
    ...(campos.serie ? { serie: campos.serie } : {}),
    ...(campos.chaveDeAcesso ? { chaveDeAcesso: campos.chaveDeAcesso } : {}),
    emitidaEm: campos.emitidaEm,
    valor: campos.valor,
    contraparteId: campos.contraparteId,
    ...(campos.lancamento ? { lancamentoId: campos.lancamento } : {}),
  } as CriarNota;
}

/**
 * A correção: só o que mudou em relação à nota (a API guarda o antes e o depois de cada campo) e o motivo. Nulo se nada mudou
 * (e nenhum arquivo novo vai junto).
 */
export function corpoDaCorrecao(original: NotaFiscal, campos: CamposDaNota, motivo: string, comArquivoNovo = false): EditarNota | null {
  const mudancas: Record<string, unknown> = {};
  const numero = numeroNormalizado(campos.numero);
  if (numero !== original.numero) mudancas.numero = numero;
  if (campos.emitidaEm !== original.emitidaEm) mudancas.emitidaEm = campos.emitidaEm;
  if (centavosDaNota(campos.valor) !== centavosDaNota(original.valor)) mudancas.valor = campos.valor;
  if (campos.contraparteId !== original.contraparte.id) mudancas.contraparteId = campos.contraparteId;
  const lancamentoAtual = original.lancamento?.id ?? "";
  if (campos.lancamento !== lancamentoAtual) mudancas.lancamentoId = campos.lancamento || null;
  if (campos.modelo && campos.modelo !== original.modelo) mudancas.modelo = campos.modelo;
  if (campos.serie && campos.serie !== (original.serie ?? "")) mudancas.serie = campos.serie;
  if (campos.chaveDeAcesso && campos.chaveDeAcesso !== (original.chaveDeAcesso ?? "")) mudancas.chaveDeAcesso = campos.chaveDeAcesso;
  // Só o arquivo trocado: a API pede ao menos um campo na correção, e o número igual leva a troca.
  if (Object.keys(mudancas).length === 0) { if (!comArquivoNovo) return null; mudancas.numero = original.numero; }
  return { ...mudancas, motivo: motivo.trim() } as EditarNota;
}

/** O campo do formulário de cada campo da API (o lançamento e o cliente ou fornecedor mudam de nome). */
const CAMPO_DA_API: Record<string, CampoDaNota> = {
  empresa: "empresa", numero: "numero", emitidaEm: "emitidaEm", valor: "valor", contraparteId: "contraparteId", lancamentoId: "lancamento", arquivo: "arquivo",
};

/** Os problemas por campo que a API devolveu, nos campos do formulário; o resto (série, chave, motivo) vira o aviso geral. */
export function errosDoFormularioDaApi(porCampo: Record<string, string>): { campos: Partial<Record<CampoDaNota, string>>; geral: string | null } {
  const campos: Partial<Record<CampoDaNota, string>> = {};
  const outros: string[] = [];
  for (const [campo, problema] of Object.entries(porCampo)) {
    const doFormulario = CAMPO_DA_API[campo];
    if (doFormulario) campos[doFormulario] ??= problema;
    else outros.push(problema);
  }
  return { campos, geral: outros[0] ?? null };
}

export const avisoDoValor = (valor: string, lancamento: Pick<LancamentoParaNota, "valor"> | null): boolean =>
  Boolean(lancamento && valor && centavosDaNota(valor) > 0n && centavosDaNota(valor) !== centavosDaNota(lancamento.valor));

// ---------------------------------------------------------------- visão (Cards ou Lista)

/** As visões da tela, na ordem do seletor (a mesma de Lançamentos). */
export const visoesDasNotas = ["cards", "lista"] as const;
export type VisaoDasNotas = (typeof visoesDasNotas)[number];

/** A visão do endereço (?visao=cards|lista). A Lista é a padrão: valor ausente ou desconhecido volta a ela. */
export const visaoDasNotas = (valor: string | null | undefined): VisaoDasNotas => visoesDasNotas.find((v) => v === valor) ?? "lista";

/**
 * O que o endereço diz da tela: o lado (?lado=saidas), a visão (?visao=cards) e o período
 * personalizado (?de=…&ate=…), cada um com seu padrão quando falta ou não vale. A tela
 * lê isto na primeira vez e a cada mudança do endereço (navegação suave), sem remontar.
 */
export function estadoDoEnderecoDasNotas(parametros: { get(nome: string): string | null }): { lado: TipoDaNota; visao: VisaoDasNotas; intervalo: IntervaloLivre | null } {
  return {
    lado: parametros.get("lado") === "saidas" ? "saida" : "entrada",
    visao: visaoDasNotas(parametros.get("visao")),
    intervalo: lerIntervalo(parametros.get("de"), parametros.get("ate")),
  };
}

/**
 * A tela grava o endereço (history.replaceState) e a mesma mudança volta pelo useSearchParams. A fila guarda
 * as chaves gravadas que ainda vão voltar, para a sincronização não tratá-las como navegação de fora.
 * Gravar o que já está no endereço não faz o efeito rodar de novo: não entra na fila.
 */
export const enfileirarGravacao = (fila: readonly string[], atual: string, nova: string): string[] => (nova === atual ? [...fila] : [...fila, nova]);

/**
 * A chave que chegou é uma gravação da tela? Se sim, sai da fila com tudo o que veio antes dela; se não,
 * é navegação de fora e a fila obsoleta é descartada. `atual` é a query que o endereço tem agora: quando a
 * chave vista já é a atual, ela é a última palavra (A→B→A agrupado deixa [A, B, A] na fila) e vale a última
 * ocorrência; senão o endereço ainda vai andar e vale a primeira, para o resto da fila esperar.
 */
export function reconhecerGravacao(fila: readonly string[], chave: string, atual?: string): { propria: boolean; fila: string[] } {
  const achada = chave === atual ? fila.lastIndexOf(chave) : fila.indexOf(chave);
  return achada === -1 ? { propria: false, fila: [] } : { propria: true, fila: fila.slice(achada + 1) };
}
