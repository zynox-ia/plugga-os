import {
  ANEXO_DO_LANCAMENTO_MAX_BYTES,
  etapasDoTipo,
  rotulosDaEtapaDeLancamento,
  VALOR_MAXIMO_DO_LANCAMENTO,
  type AcaoDoLancamento,
  type AnexoDoLancamento,
  type CompanyKey,
  type EtapaDeLancamento,
  type FormaDoLancamento,
  type Lancamento,
  type NomeDaAcaoDoLancamento,
  type OpcoesDoFinanceiro,
  type TipoDeAnexo,
} from "@plugga/shared";

import { decimalDigitado } from "./compras.ts";
import { diaDaPessoa } from "./fuso.ts";

export const ROTULO_DA_FORMA: Record<FormaDoLancamento, string> = {
  pix: "PIX",
  boleto: "Boleto",
  cartao_credito: "Cartão de crédito",
  transferencia: "Transferência",
  debito_automatico: "Débito automático",
};

// ---------------------------------------------------------------- nova conta a pagar e edição

export type CamposDaContaAPagar = {
  empresa: CompanyKey | null;
  fornecedorId: string;
  categoriaId: string;
  contaCorrenteId: string;
  descricao: string;
  /** Como a pessoa digitou ("1.234,56"). */
  valor: string;
  vencimento: string;
  forma: FormaDoLancamento | "";
  observacao: string;
  /** O projeto (centro de custo); vazio é "sem projeto" (PLU-362). */
  projetoId: string;
};

export const contaAPagarVazia = (): CamposDaContaAPagar => ({ empresa: null, fornecedorId: "", categoriaId: "", contaCorrenteId: "", descricao: "", valor: "", vencimento: "", forma: "boleto", observacao: "", projetoId: "" });

export function camposDoLancamento(l: Lancamento): CamposDaContaAPagar {
  return {
    empresa: l.empresa,
    fornecedorId: l.favorecido.id,
    // Sem categoria (CC14), o formulário abre com a categoria em branco para classificar.
    categoriaId: l.categoria?.id ?? "",
    contaCorrenteId: l.contaCorrente?.id ?? "",
    descricao: l.descricao,
    valor: Number(l.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    vencimento: l.vencimento,
    forma: l.forma ?? "",
    observacao: l.observacao ?? "",
    projetoId: l.projeto?.id ?? "",
  };
}

/** Os projetos ativos da empresa, por nome. O projeto atual do lançamento continua na lista mesmo inativo (o menu não pode escondê-lo). */
export function projetosDaEmpresa(opcoes: Pick<OpcoesDoFinanceiro, "projetos">, empresa: CompanyKey | null, atual?: { id: string; nome: string } | null): { id: string; nome: string }[] {
  if (!empresa) return [];
  const lista = (opcoes.projetos ?? []).filter((p) => p.empresa === empresa).map((p) => ({ id: p.id, nome: p.nome }));
  if (atual && !lista.some((p) => p.id === atual.id)) lista.push(atual);
  return lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Categorias de despesa ativas da empresa, na ordem do código ("2.01.01", "2.01.02"…). */
export function categoriasDaSaida(opcoes: Pick<OpcoesDoFinanceiro, "categorias">, empresa: CompanyKey | null, atual?: string) {
  if (!empresa) return [];
  return opcoes.categorias
    .filter((c) => c.empresa === empresa && c.tipo === "despesa" && (c.ativa || c.id === atual))
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

export const contasDaEmpresa = (opcoes: Pick<OpcoesDoFinanceiro, "contasCorrentes">, empresa: CompanyKey | null, atual?: string) =>
  empresa ? opcoes.contasCorrentes.filter((c) => c.empresa === empresa && (c.ativa || c.id === atual)) : [];

/** Na digitação e no colar, o campo de valor guarda só dígitos, ponto e vírgula ("abc1.234,56" → "1.234,56"). */
export const valorEmDigitacao = (texto: string): string => texto.replace(/[^\d.,]/g, "");

/**
 * Valida a nova conta a pagar e monta o corpo do POST. Os erros vêm com o nome
 * do campo da API, para casar com os erros que ela devolve.
 */
export function corpoDaNovaContaAPagar(c: CamposDaContaAPagar): { corpo?: Record<string, unknown>; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  if (!c.empresa) porCampo.empresa = "Escolha a empresa (Plugga ou Waze Energia).";
  if (!c.fornecedorId) porCampo.fornecedorId = "Escolha o fornecedor ou favorecido.";
  if (!c.descricao.trim()) porCampo.descricao = "Descreva o que pagar.";
  else if (c.descricao.trim().length > 200) porCampo.descricao = "Use até 200 caracteres.";
  if (!c.contaCorrenteId) porCampo.contaCorrenteId = c.empresa ? "Escolha a conta corrente." : "Escolha a empresa primeiro.";
  const valor = decimalDigitado(c.valor);
  if (!valor || Number(valor) <= 0) porCampo.valor = "Informe o valor, como 1.234,56.";
  else if (Number(valor) > Number(VALOR_MAXIMO_DO_LANCAMENTO)) porCampo.valor = "O valor passa do máximo permitido.";
  if (!c.vencimento) porCampo.vencimento = "Informe o vencimento (dd/mm/aaaa).";
  if (!c.forma) porCampo.forma = "Escolha a forma de pagamento.";
  if (Object.keys(porCampo).length) return { porCampo };
  return {
    porCampo,
    corpo: {
      // A categoria é opcional (CC14): sem ela, a conta fica para classificar depois.
      empresa: c.empresa, fornecedorId: c.fornecedorId, ...(c.categoriaId ? { categoriaId: c.categoriaId } : {}), contaCorrenteId: c.contaCorrenteId,
      descricao: c.descricao.trim(), valor, vencimento: c.vencimento, forma: c.forma,
      ...(c.observacao.trim() ? { observacao: c.observacao.trim() } : {}),
      ...(c.projetoId ? { projetoId: c.projetoId } : {}),
    },
  };
}

/**
 * Edição antes de pagar: só o que mudou vai no PATCH. Empresa e valor não se
 * editam aqui (o valor muda pela ação "Corrigir valor", com motivo).
 */
export function corpoDaEdicao(antes: CamposDaContaAPagar, depois: CamposDaContaAPagar, projetoMuda = true): { corpo: Record<string, unknown>; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  if (!depois.descricao.trim()) porCampo.descricao = "Descreva o que pagar.";
  else if (depois.descricao.trim().length > 200) porCampo.descricao = "Use até 200 caracteres.";
  if (!depois.vencimento) porCampo.vencimento = "Informe o vencimento (dd/mm/aaaa).";
  // A conta que nasceu sem categoria (a da compra, CC14) se edita sem ela; a que tinha não fica sem.
  if (!depois.categoriaId && antes.categoriaId) porCampo.categoriaId = "Escolha a categoria.";
  if (!depois.contaCorrenteId) porCampo.contaCorrenteId = "Escolha a conta corrente.";
  if (!depois.forma) porCampo.forma = "Escolha a forma de pagamento.";
  const corpo: Record<string, unknown> = {};
  for (const campo of ["fornecedorId", "categoriaId", "contaCorrenteId", "vencimento", "forma"] as const) {
    if (depois[campo] !== antes[campo]) corpo[campo] = depois[campo];
  }
  if (depois.descricao.trim() !== antes.descricao.trim()) corpo.descricao = depois.descricao.trim();
  if (depois.observacao.trim() !== antes.observacao.trim()) corpo.observacao = depois.observacao.trim() || null;
  // Sem projeto vai como null: é assim que a API tira o vínculo. Onde o projeto não muda (`projetoMuda` falso), nunca vai: a API recusaria o salvamento inteiro.
  if (projetoMuda && depois.projetoId !== antes.projetoId) corpo.projetoId = depois.projetoId || null;
  return { corpo, porCampo };
}

/**
 * Por que o projeto não muda na edição (a conta da compra herda o do pedido; o cancelado e a transferência não trocam), ou nulo
 * se ele muda. A API diz isso em `podeEditarProjeto`; sem o campo (contrato antigo), o campo segue livre.
 */
export function motivoDoProjetoEmLeitura(l: Pick<Lancamento, "podeEditarProjeto" | "origem" | "cancelado">): string | null {
  if (l.podeEditarProjeto !== false) return null;
  if (l.origem.tipo === "pedido_de_compra") return "O projeto desta conta vem do pedido de compra e não muda.";
  return l.cancelado ? "O projeto de um lançamento cancelado não muda." : "O projeto não muda neste lançamento.";
}

/** Na saída aprovada, fornecedor, conta, forma e vencimento só mudam pela Gerente do Financeiro (regra da API). */
export const camposTravadosNaAprovada = (l: Pick<Lancamento, "tipo" | "etapa">, gerente: boolean): boolean => l.tipo === "saida" && l.etapa === "aprovada" && !gerente;

/**
 * A ficha do lançamento (PLU-336/337): a trilha de etapas e os anexos. O que
 * falta (`pendencias`) e a linha do tempo (`linhaDoTempo`) vêm prontos da API.
 */

export type PassoDaTrilha = { etapa: EtapaDeLancamento; rotulo: string; estado: "feito" | "atual" | "futuro" | "cancelado" };

/** As etapas do tipo, marcadas até a atual. No cancelado, a atual é onde parou. */
export function trilhaDoLancamento(l: Pick<Lancamento, "tipo" | "etapa" | "cancelado">): PassoDaTrilha[] {
  const etapas = etapasDoTipo[l.tipo];
  const atual = etapas.indexOf(l.etapa);
  return etapas.map((etapa, i) => ({
    etapa,
    rotulo: rotulosDaEtapaDeLancamento[etapa],
    estado: i < atual ? "feito" : i === atual ? (l.cancelado ? "cancelado" : "atual") : "futuro",
  }));
}

/** A 390 px a trilha vira "2 de 4 · Aprovada", com a próxima etapa. */
export function resumoDaTrilhaDoLancamento(l: Pick<Lancamento, "tipo" | "etapa" | "cancelado">): { posicao: number; total: number; atual: string; proxima: string | null } {
  const etapas = etapasDoTipo[l.tipo];
  const i = etapas.indexOf(l.etapa);
  const proxima = !l.cancelado && i + 1 < etapas.length ? rotulosDaEtapaDeLancamento[etapas[i + 1]!] : null;
  return { posicao: i + 1, total: etapas.length, atual: l.cancelado ? `Cancelada em ${rotulosDaEtapaDeLancamento[l.etapa]}` : rotulosDaEtapaDeLancamento[l.etapa], proxima };
}

const diaLegivelDoIso = (dia: string) => dia.slice(0, 10).split("-").reverse().join("/");

/**
 * Agrupa a linha do tempo da API por dia de Manaus, na ordem em que ela vem (do
 * mais recente): "Hoje" e "Ontem" pelo nome, os demais como 21/11/2026.
 */
export function eventosPorDia<T extends { em: string }>(eventos: readonly T[], hoje: string): { dia: string; rotulo: string; itens: T[] }[] {
  const ontem = new Date(`${hoje}T12:00:00Z`);
  ontem.setUTCDate(ontem.getUTCDate() - 1);
  const diaDeOntem = ontem.toISOString().slice(0, 10);
  const grupos = new Map<string, T[]>();
  for (const evento of eventos) {
    const dia = diaDaPessoa(evento.em);
    grupos.set(dia, [...(grupos.get(dia) ?? []), evento]);
  }
  return [...grupos.entries()].map(([dia, itens]) => ({ dia, rotulo: dia === hoje ? "Hoje" : dia === diaDeOntem ? "Ontem" : diaLegivelDoIso(dia), itens }));
}

// ---------------------------------------------------------------- anexos

export const ROTULO_DO_ANEXO: Record<TipoDeAnexo, string> = { comprovante: "Comprovante", nf: "Nota fiscal", boleto: "Boleto", documento: "Documento" };

/** Comprovante, NF e boleto: um atual por lançamento; o novo substitui o atual, que fica no histórico. */
export const anexoComVersoes = (tipo: TipoDeAnexo): boolean => tipo !== "documento";

export type GrupoDeAnexo = { chave: string; tipo: TipoDeAnexo; atual: AnexoDoLancamento | null; anteriores: AnexoDoLancamento[] };

/**
 * A aba Anexos: comprovante, NF e boleto, cada um com as versões substituídas
 * (do mais recente ao mais antigo), e depois os documentos, cada um por si.
 */
export function anexosDaFicha(arquivos: readonly AnexoDoLancamento[]): GrupoDeAnexo[] {
  const grupos: GrupoDeAnexo[] = [];
  for (const tipo of ["comprovante", "nf", "boleto", "documento"] as const) {
    const doTipo = arquivos.filter((a) => a.tipo === tipo).sort((a, b) => b.enviado.em.localeCompare(a.enviado.em));
    if (!anexoComVersoes(tipo)) {
      for (const a of doTipo) grupos.push({ chave: a.id, tipo, atual: a, anteriores: [] });
      continue;
    }
    if (!doTipo.length) continue;
    const atual = doTipo.find((a) => !a.substituido) ?? null;
    grupos.push({ chave: tipo, tipo, atual, anteriores: doTipo.filter((a) => a !== atual) });
  }
  return grupos;
}

const TIPOS_DE_ARQUIVO = ["application/pdf", "image/jpeg", "image/png"];

/** Confere tipo e tamanho antes do envio; a API confere de novo pelo conteúdo. */
export function problemaDoAnexo(arquivo: { type: string; size: number } | undefined): string | null {
  if (!arquivo) return "Escolha o arquivo.";
  if (!TIPOS_DE_ARQUIVO.includes(arquivo.type)) return "Envie PDF, JPG ou PNG.";
  if (arquivo.size > ANEXO_DO_LANCAMENTO_MAX_BYTES) return `O arquivo passa de ${ANEXO_DO_LANCAMENTO_MAX_BYTES / 1024 / 1024} MB.`;
  return null;
}

/**
 * O arquivo da NF é o da nota (PLU-361): PDF até 25 MB, ou XML até 2 MB (o que a API lê e cruza com o número e a chave). Confere tipo,
 * extensão e tamanho antes do envio; a API confere de novo pelo conteúdo.
 */
export function problemaDoArquivoDaNf(arquivo: { type: string; name: string; size: number } | undefined): string | null {
  if (!arquivo) return "Escolha o arquivo.";
  const ehXml = /^(?:text|application)\/xml$/.test(arquivo.type) || (arquivo.type === "" && /\.xml$/i.test(arquivo.name));
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.type !== "application/pdf" && !ehXml) return "Envie o PDF (DANFE) ou o XML da nota.";
  if (ehXml && arquivo.size > 2 * 1024 * 1024) return "O XML passa de 2 MB.";
  if (arquivo.size > ANEXO_DO_LANCAMENTO_MAX_BYTES) return "O arquivo passa de 25 MB.";
  return null;
}

// ---------------------------------------------------------------- ações da etapa (PLU-337)

/** O botão principal do rodapé em cada etapa, quando a API permite a ação. */
export function acaoPrincipal(l: Pick<Lancamento, "etapa" | "cancelado" | "acoesPermitidas">): { acao: NomeDaAcaoDoLancamento; rotulo: string } | null {
  if (l.cancelado) return null;
  const porEtapa: Partial<Record<EtapaDeLancamento, { acao: NomeDaAcaoDoLancamento; rotulo: string }>> = {
    aberta: { acao: "aprovar", rotulo: "Aprovar" },
    aprovada: { acao: "registrar_pagamento", rotulo: "Registrar pagamento" },
    gerada: { acao: "registrar_nf", rotulo: "Registrar NF" },
    nf_emitida: { acao: "registrar_boleto", rotulo: "Registrar boleto" },
    boleto_gerado: { acao: "registrar_envio", rotulo: "Registrar envio" },
    enviada: { acao: "registrar_recebimento", rotulo: "Registrar recebimento" },
  };
  const principal = porEtapa[l.etapa];
  return principal && l.acoesPermitidas.includes(principal.acao) ? principal : null;
}

/** Canais do envio e da cobrança (texto livre na API, até 60 caracteres). */
export const CANAIS_DE_CONTATO = ["E-mail", "WhatsApp", "Telefone", "Correio"] as const;

type Validado<T> = { corpo?: T; porCampo: Record<string, string> };
const diaValido = (dia: string, hoje: string, rotulo: string): string | null =>
  !dia ? `Informe o dia ${rotulo} (dd/mm/aaaa).` : dia > hoje ? "O dia não pode ser futuro." : null;

/**
 * Pagamento da saída aprovada: forma, conta e dia (não futuro), com o comprovante
 * obrigatório (o atual já anexado ou um arquivo novo, que a tela anexa antes).
 */
export function corpoDoPagamento(c: { forma: FormaDoLancamento | ""; contaCorrenteId: string; pagoEm: string; temComprovante: boolean }, hoje: string): Validado<Extract<AcaoDoLancamento, { acao: "registrar_pagamento" }>> {
  const porCampo: Record<string, string> = {};
  if (!c.forma) porCampo.forma = "Escolha a forma de pagamento.";
  if (!c.contaCorrenteId) porCampo.contaCorrenteId = "Escolha a conta corrente.";
  const dia = diaValido(c.pagoEm, hoje, "do pagamento");
  if (dia) porCampo.pagoEm = dia;
  if (!c.temComprovante) porCampo.comprovante = "Anexe o comprovante do pagamento.";
  if (Object.keys(porCampo).length || !c.forma) return { porCampo };
  return { porCampo, corpo: { acao: "registrar_pagamento", forma: c.forma, contaCorrenteId: c.contaCorrenteId, pagoEm: c.pagoEm } };
}

/**
 * Registrar a NF da cobrança (PLU-361): a NF é uma nota do cadastro de Notas fiscais, vinculada a esta cobrança. Número da nota
 * (só algarismos, até 9; "000.410" vira "410"), emissão (não futura), valor e modelo. A série e a chave de acesso são opcionais e
 * ficam para a tela de Notas fiscais (ou para o XML).
 */
export function corpoDoRegistroDaNf(c: { numero: string; emitidaEm: string; valor: string; modelo: "nfe" | "nfse" | "outra" }, hoje: string): Validado<Extract<AcaoDoLancamento, { acao: "registrar_nf" }>> {
  const porCampo: Record<string, string> = {};
  const numero = c.numero.replace(/\D/g, "").replace(/^0+/, "");
  if (!c.numero.trim()) porCampo.numero = "Informe o número da nota.";
  else if (/[^\d.\s]/.test(c.numero.trim())) porCampo.numero = "Use só algarismos no número, como 410.";
  else if (!numero) porCampo.numero = "O número da nota começa em 1.";
  else if (numero.length > 9) porCampo.numero = "O número da nota tem até 9 algarismos.";
  const dia = diaValido(c.emitidaEm, hoje, "de emissão");
  if (dia) porCampo.emitidaEm = dia.replace("O dia não pode ser futuro.", "A emissão não pode ser depois de hoje.");
  const v = valorValido(c.valor);
  if ("problema" in v) porCampo.valor = v.problema;
  if (Object.keys(porCampo).length || !("valor" in v)) return { porCampo };
  return { porCampo, corpo: { acao: "registrar_nf", numero, emitidaEm: c.emitidaEm, valor: v.valor, modelo: c.modelo } };
}

/**
 * Recebimento da entrada: conta, dia (não futuro) e o valor recebido. `saldoEsperado` é o saldo que a pessoa vê: a API recusa se ele mudou
 * (outra pessoa recebeu). O valor menor que o saldo a API recusa até a tela perguntar o que é a diferença.
 */
export function corpoDoRecebimento(c: { contaCorrenteId: string; recebidoEm: string; valor: string; saldoEsperado?: string | undefined }, hoje: string): Validado<Extract<AcaoDoLancamento, { acao: "registrar_recebimento" }>> {
  const porCampo: Record<string, string> = {};
  if (!c.contaCorrenteId) porCampo.contaCorrenteId = "Escolha a conta corrente.";
  const dia = diaValido(c.recebidoEm, hoje, "do recebimento");
  if (dia) porCampo.recebidoEm = dia;
  const v = valorValido(c.valor);
  if ("problema" in v) porCampo.valor = v.problema;
  if (Object.keys(porCampo).length || !("valor" in v)) return { porCampo };
  return { porCampo, corpo: { acao: "registrar_recebimento", contaCorrenteId: c.contaCorrenteId, recebidoEm: c.recebidoEm, valor: v.valor, ...(c.saldoEsperado ? { saldoEsperado: c.saldoEsperado } : {}) } };
}

/** O valor digitado ("1.234,56") em decimal, ou o problema. */
function valorValido(texto: string): { valor: string } | { problema: string } {
  const valor = decimalDigitado(texto);
  if (!valor || Number(valor) <= 0) return { problema: "Informe o valor, como 1.234,56." };
  if (Number(valor) > Number(VALOR_MAXIMO_DO_LANCAMENTO)) return { problema: "O valor passa do máximo permitido." };
  return { valor };
}

/** Corrigir o valor antes de liquidar: o novo valor, diferente do atual, e o motivo, que vai à linha do tempo. */
export function corpoDaCorrecao(c: { valor: string; motivo: string }, atual: string): Validado<Extract<AcaoDoLancamento, { acao: "corrigir_valor" }>> {
  const porCampo: Record<string, string> = {};
  const v = valorValido(c.valor);
  if ("problema" in v) porCampo.valor = v.problema;
  else if (Number(v.valor) === Number(atual)) porCampo.valor = "O valor é o mesmo de agora.";
  if (!c.motivo.trim()) porCampo.motivo = "Diga por que o valor mudou.";
  else if (c.motivo.trim().length > 500) porCampo.motivo = "Use até 500 caracteres.";
  if (Object.keys(porCampo).length || !("valor" in v)) return { porCampo };
  return { porCampo, corpo: { acao: "corrigir_valor", valor: v.valor, motivo: c.motivo.trim() } };
}

/**
 * O valor de que a correção parte: na cobrança recebida, o recebido, que é o que a API corrige
 * (recebida a menor, dá para voltar ao nominal); no resto, o valor do lançamento.
 */
export const valorAtualDaCorrecao = (l: Pick<Lancamento, "tipo" | "etapa" | "valor"> & { marcos: { recebido: { valor: string } | null } }): string =>
  l.tipo === "entrada" && l.etapa === "recebida" ? (l.marcos.recebido?.valor ?? l.valor) : l.valor;

/** Na cobrança com o boleto gerado ou já enviada, corrigir o valor pede antes o boleto novo. */
export const boletoNovoNaCorrecao = (l: Pick<Lancamento, "tipo" | "etapa">): boolean => l.tipo === "entrada" && (l.etapa === "boleto_gerado" || l.etapa === "enviada");

/** Texto obrigatório de até `max` caracteres (número da NF, canal). */
export function textoDaAcao(texto: string, max: number, falta: string): string | null {
  if (!texto.trim()) return falta;
  return texto.trim().length > max ? `Use até ${max} caracteres.` : null;
}
