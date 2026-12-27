import {
  formasDoLancamento,
  type AcaoDoLancamento,
  type AnexoDoLancamento,
  type ContaCorrente,
  type EtapaDeLancamento,
  type FormaDoLancamento,
  type Lancamento,
  type OpcoesDoFinanceiro,
} from "@plugga/shared";

import { hojeEmManaus, ROTULO_DA_EMPRESA, tamanhoDoArquivo } from "./compras.ts";
import { anexoComVersoes, ROTULO_DO_ANEXO } from "./ficha-do-lancamento.ts";

/**
 * Regras puras das janelas da despesa (Figma 02D a 02H): o selo, a faixa do vencimento, os textos, quais botões aparecem, o pagamento
 * com o comprovante obrigatório e a lista de anexos. Nada daqui lê a tela: tudo sai do lançamento que a API entregou.
 */

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-12-28" → "28 dez 2026". */
export function dataPorExtensoCurta(dia: string): string {
  const [ano, mes, d] = dia.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${d} ${MESES[mes - 1]} ${ano}`;
}

/** "2026-12-28" → "28 dez". */
export function diaEMes(dia: string): string {
  const [, mes, d] = dia.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${d} ${MESES[mes - 1]}`;
}

// ---------------------------------------------------------------- selo e faixa

export type SeloDaDespesa = { rotulo: string; tom: "aprovar" | "pendente" | "atrasada" | "concluida" | "cancelada" };

/** O selo do cabeçalho, derivado do estado real: cancelada, conciliada, paga, em atraso (vencida sem pagar), para aprovar ou pendente (aprovada). */
export function seloDaDespesa(l: Pick<Lancamento, "etapa" | "cancelado" | "prazo">): SeloDaDespesa {
  if (l.cancelado) return { rotulo: "Cancelada", tom: "cancelada" };
  if (l.etapa === "conciliada") return { rotulo: "Conciliada", tom: "concluida" };
  if (l.etapa === "paga") return { rotulo: "Paga", tom: "concluida" };
  if (l.prazo?.situacao === "vencido") return { rotulo: "Em atraso", tom: "atrasada" };
  if (l.etapa === "aberta") return { rotulo: "Para aprovar", tom: "aprovar" };
  return { rotulo: "Pendente", tom: "pendente" };
}

/** O lado direito da faixa do valor: "Vence em 7 dias" e "28 dez 2026" (ou, liquidada e cancelada, o que aconteceu). */
export function faixaDoVencimento(l: Pick<Lancamento, "cancelado" | "liquidadoEm" | "vencimento" | "prazo">): { destaque: string; apoio: string } {
  const data = dataPorExtensoCurta(l.vencimento);
  if (l.cancelado) return { destaque: "Cancelada", apoio: `Vencia em ${data}` };
  if (l.liquidadoEm) return { destaque: `Paga em ${dataPorExtensoCurta(l.liquidadoEm)}`, apoio: `Vencimento ${data}` };
  if (!l.prazo) return { destaque: "Sem prazo", apoio: data };
  const { dias } = l.prazo;
  if (l.prazo.situacao === "vencido") return { destaque: `Venceu há ${plural(-dias, "dia", "dias")}`, apoio: data };
  if (l.prazo.situacao === "vence_hoje") return { destaque: "Vence hoje", apoio: data };
  return { destaque: dias === 1 ? "Vence amanhã" : `Vence em ${plural(dias, "dia", "dias")}`, apoio: data };
}

/** O vencimento na linha de apoio dos pop-ups: "vence em 28 dez", "vence hoje", "venceu em 14 dez". */
export function vencimentoNoApoio(l: Pick<Lancamento, "vencimento" | "prazo">): string {
  if (l.prazo?.situacao === "vence_hoje") return "vence hoje";
  if (l.prazo?.situacao === "vencido") return `venceu em ${diaEMes(l.vencimento)}`;
  return `vence em ${diaEMes(l.vencimento)}`;
}

/** O título é a descrição da despesa (o Figma 02D), com o favorecido como reserva. */
export const tituloDaDespesa = (l: Pick<Lancamento, "descricao" | "favorecido">): string => l.descricao.trim() || l.favorecido.nome;

/** O subtítulo do desktop ("CP-0012 · Despesa da Waze Energia · Elétrica Norte") e o do celular ("Elétrica Norte · Waze Energia"). */
export function subtitulosDaDespesa(l: Pick<Lancamento, "codigo" | "empresa" | "favorecido">): { desktop: string; celular: string } {
  const empresa = ROTULO_DA_EMPRESA[l.empresa];
  return { desktop: `${l.codigo} · Despesa da ${empresa} · ${l.favorecido.nome}`, celular: `${l.favorecido.nome} · ${empresa}` };
}

/** A conta com o banco: nome do cadastro do banco da conta ("Banco do Brasil"), ou o nome da conta quando o banco não foi cadastrado. */
export function bancoDoLancamento(l: Pick<Lancamento, "contaCorrente">, opcoes: Pick<OpcoesDoFinanceiro, "contasCorrentes"> | null): { nome: string; banco: string | null; conta: { nome: string; banco?: string | null } } | null {
  if (!l.contaCorrente) return null;
  const cadastro = opcoes?.contasCorrentes.find((c) => c.id === l.contaCorrente!.id);
  const conta = { nome: l.contaCorrente.nome, banco: cadastro?.banco ?? null };
  return { nome: conta.banco?.trim() || conta.nome, banco: conta.banco, conta };
}

// ---------------------------------------------------------------- botões

export type BotoesDaDespesa = {
  /** Recusar (para aprovar) ou Cancelar despesa (já aprovada); nulo sem a ação. */
  recusar: { rotulo: string } | null;
  editar: boolean;
  aprovar: boolean;
  pagar: boolean;
  /** Só quando não há Editar (despesa paga): a correção do valor tem o próprio botão. */
  corrigirValor: boolean;
};

/** Os botões do rodapé, pelo que a API permite a esta pessoa agora. `temOpcoes` falso (leitura falhou) desliga o Editar e o Corrigir valor (as duas janelas precisam dos cadastros). */
export function botoesDaDespesa(l: Pick<Lancamento, "etapa" | "cancelado" | "acoesPermitidas" | "podeEditar"> & { podeEditarProjeto?: boolean | undefined }, temOpcoes: boolean): BotoesDaDespesa {
  const nenhum: BotoesDaDespesa = { recusar: null, editar: false, aprovar: false, pagar: false, corrigirValor: false };
  if (l.cancelado) return nenhum;
  const pode = (a: Lancamento["acoesPermitidas"][number]) => l.acoesPermitidas.includes(a);
  const editar = l.podeEditar && temOpcoes;
  return {
    // Na ainda não aprovada o botão é a recusa (ação própria, com motivo); na aprovada, o cancelamento.
    recusar: pode(l.etapa === "aberta" ? "recusar" : "cancelar") ? { rotulo: l.etapa === "aberta" ? "Recusar" : "Cancelar despesa" } : null,
    editar,
    aprovar: pode("aprovar"),
    pagar: pode("registrar_pagamento"),
    // Na despesa paga (a que a edição completa não alcança) o botão é o Editar parcial: Valor, com o motivo da correção, e o Centro de custo (regra B3).
    corrigirValor: !l.podeEditar && temOpcoes && (pode("corrigir_valor") || l.podeEditarProjeto === true),
  };
}

/** A recusa da despesa aberta usa a lista de motivos. A despesa aprovada usa a janela de cancelamento. */
export const pedeMotivoNoBotaoVermelho = (etapa: EtapaDeLancamento): boolean => etapa === "aberta";

export const TEXTOS_DA_RECUSA = { titulo: "Recusar esta despesa?", acao: "Recusar", acaoEmCurso: "Recusando…" } as const;
export const TEXTOS_DO_CANCELAMENTO = { titulo: "Cancelar esta despesa?", acao: "Cancelar despesa", acaoEmCurso: "Cancelando…" } as const;

export const acaoDaRecusa = (motivo: string): Extract<AcaoDoLancamento, { acao: "recusar" }> => ({ acao: "recusar", motivo });
export function acaoDoEstorno(pagamentoVisto: string, texto: string): {
  corpo?: Extract<AcaoDoLancamento, { acao: "estornar_pagamento" }>;
  erro?: string;
} {
  const motivo = texto.trim();
  if (!motivo) return { erro: "Informe o motivo do estorno." };
  if (motivo.length > 500) return { erro: "Use até 500 caracteres." };
  return { corpo: { acao: "estornar_pagamento", motivo, pagamentoVisto } };
}

export const ACAO_DO_CANCELAMENTO: Extract<AcaoDoLancamento, { acao: "cancelar" }> = { acao: "cancelar" };

export function acaoDoCancelamento(dePedido: boolean, texto: string): typeof ACAO_DO_CANCELAMENTO | null {
  if (!dePedido) return ACAO_DO_CANCELAMENTO;
  const motivo = texto.trim();
  return motivo && motivo.length <= 500 ? { acao: "cancelar", motivo } : null;
}

/** O motivo escrito no campo: sem espaços repetidos nem nas pontas; até 500 caracteres (o limite da API). */
export function motivoDaRecusa(texto: string): { motivo?: string; erro?: string } {
  const motivo = texto.trim().replace(/\s+/g, " ");
  if (!motivo) return { erro: "Escolha o motivo na lista ou digite um novo e use “Criar motivo”." };
  if (motivo.length > 500) return { erro: "Use até 500 caracteres." };
  return { motivo };
}

// ---------------------------------------------------------------- registrar pagamento

/** As formas que a empresa aceita (as das opções); sem as opções, todas. */
export const formasParaPagar = (opcoes: Pick<OpcoesDoFinanceiro, "formasDePagamento"> | null): readonly FormaDoLancamento[] =>
  opcoes?.formasDePagamento?.length ? opcoes.formasDePagamento : formasDoLancamento;

/** As contas correntes ativas da empresa do lançamento (a atual entra mesmo inativa, para não sumir da escolha). */
export function contasParaPagar(opcoes: Pick<OpcoesDoFinanceiro, "contasCorrentes"> | null, l: Pick<Lancamento, "empresa" | "contaCorrente">): ContaCorrente[] {
  if (!opcoes) return [];
  const atual = l.contaCorrente?.id;
  return opcoes.contasCorrentes.filter((c) => c.empresa === l.empresa && (c.ativa || c.id === atual)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}


export type SituacaoDoPagamento = {
  /** O corpo da ação, quando tudo está certo. */
  corpo?: { acao: "registrar_pagamento"; forma: FormaDoLancamento; contaCorrenteId: string; pagoEm: string };
  porCampo: Record<string, string>;
  /** O botão só liga com tudo preenchido e o comprovante. */
  podeEnviar: boolean;
  /** O campo que falta e deixa o botão desligado; o comprovante não entra, a área de anexo já diz que é obrigatório. */
  ajuda: string | null;
};

/** O pagamento: forma, banco, dia (não futuro) e o comprovante, que é obrigatório (o atual já anexado ou um arquivo novo). */
export function situacaoDoPagamento(c: { forma: FormaDoLancamento | ""; contaCorrenteId: string; pagoEm: string; temComprovante: boolean }, hoje: string): SituacaoDoPagamento {
  const porCampo: Record<string, string> = {};
  if (!c.pagoEm) porCampo.pagoEm = "Informe o dia do pagamento.";
  else if (c.pagoEm > hoje) porCampo.pagoEm = "O dia do pagamento não pode ser futuro.";
  if (!c.forma) porCampo.forma = "Escolha a forma de pagamento.";
  if (!c.contaCorrenteId) porCampo.contaCorrenteId = "Escolha o banco de onde saiu o pagamento.";
  if (!c.temComprovante) porCampo.comprovante = "Anexe o comprovante para registrar o pagamento.";
  const ajuda = porCampo.contaCorrenteId ?? porCampo.forma ?? porCampo.pagoEm ?? null;
  if (Object.keys(porCampo).length || !c.forma) return { porCampo, podeEnviar: false, ajuda };
  return { porCampo, podeEnviar: true, ajuda: null, corpo: { acao: "registrar_pagamento", forma: c.forma, contaCorrenteId: c.contaCorrenteId, pagoEm: c.pagoEm } };
}

/**
 * O que ficou gravado quando o pagamento falha: sem o comprovante novo, só a ação falhou; com ele, o arquivo já estava anexado ao
 * lançamento e a pessoa precisa saber disso para não achar que tudo se perdeu (nem enviar de novo).
 */
export function mensagemDaFalhaDoPagamento(comprovanteJaAnexado: boolean, motivo: string): string {
  const fim = motivo.trim().replace(/[.\s]*$/, "");
  return comprovanteJaAnexado
    ? `O comprovante foi anexado, mas o pagamento não foi registrado: ${fim.charAt(0).toLocaleLowerCase("pt-BR")}${fim.slice(1)}. Corrija e tente de novo (não precisa enviar o comprovante outra vez).`
    : `${fim}.`;
}

/** O dia de hoje em Manaus, o padrão do "Pago em". */
export const hojeParaPagar = (): string => hojeEmManaus();

// ---------------------------------------------------------------- anexos

const PRIORIDADE_DO_TIPO: Record<AnexoDoLancamento["tipo"], number> = { comprovante: 0, boleto: 1, nf: 2, documento: 3 };

/**
 * Os atuais primeiro (comprovante, boleto e NF antes dos documentos; do mais recente ao mais antigo em cada tipo) e, depois, as versões
 * substituídas, na mesma ordem. O primeiro da lista é o que abre na prévia.
 */
export function ordenarAnexos(arquivos: readonly AnexoDoLancamento[]): AnexoDoLancamento[] {
  const porTipoEData = (a: AnexoDoLancamento, b: AnexoDoLancamento) => PRIORIDADE_DO_TIPO[a.tipo] - PRIORIDADE_DO_TIPO[b.tipo] || b.enviado.em.localeCompare(a.enviado.em);
  return [...arquivos.filter((a) => !a.substituido).sort(porTipoEData), ...arquivos.filter((a) => a.substituido).sort(porTipoEData)];
}

/** Quantos arquivos atuais há (o número do clipe e do subtítulo). */
export const arquivosAtuais = (arquivos: readonly AnexoDoLancamento[]): number => arquivos.filter((a) => !a.substituido).length;

/** "Cabos e conectores · 2 arquivos". */
export function subtituloDosAnexos(titulo: string, atuais: number): string {
  return `${titulo} · ${atuais === 0 ? "nenhum arquivo" : plural(atuais, "arquivo", "arquivos")}`;
}

export const nomeDoAnexo = (a: Pick<AnexoDoLancamento, "nome" | "nomePadronizado">): string => a.nomePadronizado ?? a.nome;

/** "Boleto · 182 KB · 19 dez" (a versão substituída leva "versão anterior" no fim). */
export function metaDoAnexo(a: AnexoDoLancamento): string {
  const dia = diaEMes(hojeEmManaus(new Date(a.enviado.em)));
  return `${ROTULO_DO_ANEXO[a.tipo]} · ${tamanhoDoArquivo(a.tamanhoBytes)} · ${dia}${a.substituido ? " · versão anterior" : ""}`;
}

/** Substituir vale para o anexo atual de comprovante e boleto (documento não tem versões; a NF é do cadastro de notas), fora do cancelado. */
export const podeSubstituirAnexo = (a: Pick<AnexoDoLancamento, "tipo" | "substituido">, cancelado: boolean): boolean =>
  !cancelado && !a.substituido && anexoComVersoes(a.tipo) && a.tipo !== "nf";

/** O anexo que abre selecionado: o primeiro atual (ou, sem atuais, o primeiro da lista). */
export const anexoInicial = (arquivos: readonly AnexoDoLancamento[]): string | null => ordenarAnexos(arquivos)[0]?.id ?? null;

/** Depois de enviar, abre o anexo novo: o que não estava na lista de antes. */
export function anexoNovo(antes: readonly AnexoDoLancamento[], depois: readonly AnexoDoLancamento[]): string | null {
  const conhecidos = new Set(antes.map((a) => a.id));
  return ordenarAnexos(depois.filter((a) => !conhecidos.has(a.id) && !a.substituido))[0]?.id ?? null;
}
