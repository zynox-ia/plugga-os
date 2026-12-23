import { recusaDaApi } from "./recusa-da-api.ts";
import {
  etapasDoTipo,
  type AcaoDoLancamento,
  type CompanyKey,
  type ContaCorrente,
  type Lancamento,
  type NomeDaAcaoDoLancamento,
} from "@plugga/shared";

import { diaCurto, tamanhoDoArquivo } from "./compras.ts";
import { corpoDoRecebimento, corpoDoRegistroDaNf, textoDaAcao } from "./ficha-do-lancamento.ts";
import { prazoDoLancamento } from "./financeiro.ts";
import { diaDaPessoa, horaDaPessoa } from "./fuso.ts";
import { tituloEApoio } from "./lancamentos-tela.ts";

/**
 * As janelas da receita (cobrança) da tela de Lançamentos do Figma (02I a 02N): o selo da situação, a próxima etapa, as linhas Nota fiscal,
 * Boleto e Envio, os textos da faixa e as validações dos formulários. Tudo derivado do estado real que a API entrega.
 */

const EMPRESA_CURTA: Record<CompanyKey, string> = { plugga: "Plugga", waze: "Waze" };
export const empresaCurta = (empresa: CompanyKey): string => EMPRESA_CURTA[empresa];

const maiuscula = (texto: string): string => (texto ? `${texto[0]!.toLocaleUpperCase("pt-BR")}${texto.slice(1)}` : texto);

// ---------------------------------------------------------------- selo e etapas

export type SeloDaReceita = { rotulo: string; tom: "pendente" | "andamento" | "atrasada" | "concluida" | "cancelada" };

/** O selo do cabeçalho: Pendente (até receber, mesmo enviada: é o que o Figma 02M mostra e o que a lista diz), Em atraso, Recebida, Conciliada ou Cancelada. */
export function seloDaReceita(l: Pick<Lancamento, "etapa" | "cancelado" | "prazo">): SeloDaReceita {
  if (l.cancelado) return { rotulo: "Cancelada", tom: "cancelada" };
  if (l.etapa === "conciliada") return { rotulo: "Conciliada", tom: "concluida" };
  if (l.etapa === "recebida") return { rotulo: "Recebida", tom: "concluida" };
  if (l.prazo?.situacao === "vencido") return { rotulo: "Em atraso", tom: "atrasada" };
  return { rotulo: "Pendente", tom: "pendente" };
}

const posicaoDaEtapa = (l: Pick<Lancamento, "etapa">): number => etapasDoTipo.entrada.indexOf(l.etapa);

/** Cada etapa da cobrança está feita quando a etapa atual (ou onde o cancelamento parou) passou dela. */
export function etapasFeitasDaReceita(l: Pick<Lancamento, "etapa">): { nota: boolean; boleto: boolean; envio: boolean } {
  const i = posicaoDaEtapa(l);
  return { nota: i >= 1, boleto: i >= 2, envio: i >= 3 };
}

export type JanelaDaReceita = "nota" | "boleto" | "envio" | "recebimento";

const PROXIMA_ETAPA: Partial<Record<Lancamento["etapa"], { janela: JanelaDaReceita; acao: NomeDaAcaoDoLancamento; rotulo: string }>> = {
  gerada: { janela: "nota", acao: "registrar_nf", rotulo: "Registrar nota" },
  nf_emitida: { janela: "boleto", acao: "registrar_boleto", rotulo: "Anexar boleto" },
  boleto_gerado: { janela: "envio", acao: "registrar_envio", rotulo: "Registrar envio" },
  enviada: { janela: "recebimento", acao: "registrar_recebimento", rotulo: "Registrar recebimento" },
};

/** O botão principal do rodapé: a próxima etapa da cobrança, quando a API permite a ação a quem está na tela. */
export function proximaEtapaDaReceita(l: Pick<Lancamento, "etapa" | "cancelado" | "acoesPermitidas">): { janela: JanelaDaReceita; acao: NomeDaAcaoDoLancamento; rotulo: string } | null {
  if (l.cancelado) return null;
  const proxima = PROXIMA_ETAPA[l.etapa];
  return proxima && l.acoesPermitidas.includes(proxima.acao) ? proxima : null;
}

/** O cliente pode pagar antes do envio: na etapa Boleto a API aceita o recebimento, e o botão secundário abre a mesma janela do 02N. */
export const podeReceberAntesDoEnvio = (l: Pick<Lancamento, "etapa" | "cancelado" | "acoesPermitidas">): boolean =>
  !l.cancelado && l.etapa === "boleto_gerado" && l.acoesPermitidas.includes("registrar_recebimento");

/** Editar some depois do envio (Figma 02M): a cobrança enviada já está com o cliente. */
export const podeEditarAReceita = (l: Pick<Lancamento, "podeEditar" | "etapa" | "cancelado">): boolean =>
  l.podeEditar && !l.cancelado && l.etapa !== "enviada";

// ---------------------------------------------------------------- textos

/** O dia de calendário como "10 jan 2027". */
export const diaComAno = (dia: string): string => `${diaCurto(dia)} ${dia.slice(0, 4)}`;

/** "CR-0016 · Receita da Plugga · Gestão dez/2026" (desktop) e "Gestão dez/2026 · Plugga" (celular), a linha sob o cliente. */
export function subtitulosDaReceita(l: Pick<Lancamento, "codigo" | "empresa" | "descricao" | "competencia" | "favorecido" | "tipo">): { desktop: string; celular: string } {
  const { apoio } = tituloEApoio(l);
  const empresa = empresaCurta(l.empresa);
  return {
    desktop: [l.codigo, `Receita da ${empresa}`, apoio].filter(Boolean).join(" · "),
    celular: [apoio, empresa].filter(Boolean).join(" · "),
  };
}

/** "CR-0016 · Receita da Plugga": o subtítulo das janelas de formulário. */
export const subtituloDoFormulario = (l: Pick<Lancamento, "codigo" | "empresa">): string => `${l.codigo} · Receita da ${empresaCurta(l.empresa)}`;

/** A faixa das janelas de formulário: o cliente, "Gestão dez/2026 · vence em 10 jan" e o valor. */
export function textosDaFaixa(l: Pick<Lancamento, "favorecido" | "descricao" | "competencia" | "tipo" | "vencimento">): { cliente: string; apoio: string } {
  const { apoio } = tituloEApoio(l);
  return { cliente: l.favorecido.nome, apoio: [apoio, `vence em ${diaCurto(l.vencimento)}`].filter(Boolean).join(" · ") };
}

/** O lado direito da faixa do valor: "Vence em 20 dias" e a data, ou como a cobrança terminou. */
export function ladoDaFaixa(l: Pick<Lancamento, "tipo" | "prazo" | "liquidadoEm" | "vencimento" | "cancelado" | "etapa">): { destaque: string; data: string } {
  if (l.cancelado) return { destaque: "Cancelada", data: `Vencia em ${diaComAno(l.vencimento)}` };
  if (l.liquidadoEm) return { destaque: l.etapa === "conciliada" ? "Conciliada" : "Recebida", data: diaComAno(l.liquidadoEm) };
  const prazo = prazoDoLancamento(l);
  return { destaque: maiuscula(prazo.relativo) || "Sem prazo", data: diaComAno(l.vencimento) };
}

/** Quando o envio foi registrado, no dia da pessoa: "hoje, 10:42", "ontem, 10:42" ou "21/11/2026, 10:42". */
export function quandoDoEnvio(iso: string, hoje: string): string {
  const dia = diaDaPessoa(iso);
  const ontem = new Date(`${hoje}T12:00:00Z`);
  ontem.setUTCDate(ontem.getUTCDate() - 1);
  const rotulo = dia === hoje ? "hoje" : dia === ontem.toISOString().slice(0, 10) ? "ontem" : dia.split("-").reverse().join("/");
  return `${rotulo}, ${horaDaPessoa(iso)}`;
}

/** A linha Envio feita: "E-mail · hoje, 10:42". */
export const textoDoEnvio = (envio: { canal: string; em: string }, hoje: string): string => `${envio.canal} · ${quandoDoEnvio(envio.em, hoje)}`;

/** O banco do boleto: o da conta corrente da cobrança (o `banco` do cadastro, ou o nome da conta); nulo sem conta. */
export function bancoDoBoleto(l: Pick<Lancamento, "contaCorrente">, contas: readonly Pick<ContaCorrente, "id" | "banco" | "nome">[] | undefined): string | null {
  if (!l.contaCorrente) return null;
  const conta = contas?.find((c) => c.id === l.contaCorrente!.id);
  return conta?.banco?.trim() || conta?.nome || l.contaCorrente.nome;
}

const anexoAtual = (l: Pick<Lancamento, "arquivos">, tipo: "boleto" | "nf") => l.arquivos.find((a) => a.tipo === tipo && !a.substituido) ?? null;

/** O que vai para o cliente (Figma 02L): a nota (o arquivo dela, se houver) e o boleto, com o que mostrar de cada. */
export function itensDoEnvio(l: Pick<Lancamento, "nf" | "arquivos">): { chave: "nota" | "boleto"; titulo: string; apoio: string }[] {
  const itens: { chave: "nota" | "boleto"; titulo: string; apoio: string }[] = [];
  if (l.nf) {
    itens.push(l.nf.arquivo
      ? { chave: "nota", titulo: l.nf.arquivo.nome, apoio: `Nota fiscal · ${tamanhoDoArquivo(l.nf.arquivo.tamanho)}` }
      : { chave: "nota", titulo: `Nota fiscal · Nº ${l.nf.numero}`, apoio: "Sem arquivo anexado" });
  }
  const boleto = anexoAtual(l, "boleto");
  if (boleto) itens.push({ chave: "boleto", titulo: boleto.nomePadronizado ?? boleto.nome, apoio: `Boleto · ${tamanhoDoArquivo(boleto.tamanhoBytes)}` });
  return itens;
}

export const boletoAtual = (l: Pick<Lancamento, "arquivos">) => anexoAtual(l, "boleto");

/** O número do clipe do rodapé: os anexos atuais do lançamento mais o arquivo da nota, que fica no cadastro de Notas fiscais. */
export const totalDeAnexosDaReceita = (l: Pick<Lancamento, "anexos" | "nf">): number => l.anexos + (l.nf?.arquivo ? 1 : 0);

// ---------------------------------------------------------------- registrar envio

/** Os canais por onde o cliente recebeu a nota e o boleto; "Outro" abre um campo de texto. */
export const CANAIS_DE_ENVIO = ["E-mail", "WhatsApp", "Entregue em mãos", "Outro"] as const;
export type CanalDeEnvio = (typeof CANAIS_DE_ENVIO)[number];

/** O canal do envio (texto livre de até 60 caracteres na API): o escolhido, ou, em "Outro", o que a pessoa digitou. */
export function corpoDoEnvio(c: { canal: CanalDeEnvio; outro: string }): { corpo?: Extract<AcaoDoLancamento, { acao: "registrar_envio" }>; porCampo: Record<string, string> } {
  const texto = c.canal === "Outro" ? c.outro : c.canal;
  const problema = textoDaAcao(texto, 60, "Diga por onde foi enviada.");
  if (problema) return { porCampo: { canal: problema } };
  return { porCampo: {}, corpo: { acao: "registrar_envio", canal: texto.trim() } };
}

// ---------------------------------------------------------------- registrar nota e recebimento

export { corpoDoRecebimento, corpoDoRegistroDaNf };

/** "4280.00" em "4.280,00", o valor que os campos mostram por padrão. */
export const valorParaOCampo = (valor: string): string => Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const MODELOS_DA_NOTA = [
  { valor: "nfse", rotulo: "NFS-e" },
  { valor: "nfe", rotulo: "NF-e" },
  { valor: "outra", rotulo: "Outra" },
] as const;

/** A mensagem da falha de uma ação: o aviso do campo que a API apontou, ou o geral. */
export const mensagemDaFalha = (erro: { mensagem: string; porCampo: Record<string, string> }): string => Object.values(erro.porCampo)[0] ?? erro.mensagem;

/** Os campos com erro embaixo nas janelas de Registrar recebimento (a de Lançamentos e a do Centro de custo). */
const CAMPOS_DO_RECEBIMENTO = ["recebidoEm", "valor", "contaCorrenteId", "comprovante"] as const;

/** A recusa do recebimento: cada frase no seu campo e, se o comprovante já subiu, o aviso no alto de que ele ficou salvo. */
export function recusaDoRecebimento(erro: { mensagem: string; porCampo: Record<string, string> }, temComprovante: boolean): { porCampo: Record<string, string>; falha: string | null } {
  const { porCampo, geral } = recusaDaApi(erro, CAMPOS_DO_RECEBIMENTO);
  return { porCampo, falha: [geral, temComprovante ? "O comprovante já ficou anexado à cobrança." : null].filter(Boolean).join(" ") || null };
}

/** Os erros sem o do campo que a pessoa acabou de mexer. */
export const semOCampo = (erros: Record<string, string>, campo: string): Record<string, string> => Object.fromEntries(Object.entries(erros).filter(([c]) => c !== campo));

// ---------------------------------------------------------------- bancos do recebimento

export type ContaDoCartao = Pick<ContaCorrente, "id" | "nome" | "banco" | "agencia" | "numero">;

/**
 * Os cartões de banco (Figma 02N): até três contas como cartões e, se houver mais, as demais atrás do quarto cartão, "Outro · ver contas".
 * Com quatro contas ou menos, todas viram cartões. A conta preselecionada (a da cobrança) vem primeiro; o resto segue pela ordem recebida.
 */
export function cartoesDeBanco<T extends { id: string }>(contas: readonly T[], preselecionada: string | null): { cartoes: T[]; outras: T[] } {
  const ordenadas = [...contas].sort((a, b) => Number(b.id === preselecionada) - Number(a.id === preselecionada));
  if (ordenadas.length <= 4) return { cartoes: ordenadas, outras: [] };
  return { cartoes: ordenadas.slice(0, 3), outras: ordenadas.slice(3) };
}

/** A conta que abre selecionada: a da cobrança, se ainda estiver entre as contas; senão nenhuma (a pessoa escolhe). */
export const contaPadraoDoRecebimento = (l: Pick<Lancamento, "contaCorrente">, contas: readonly { id: string }[]): string =>
  l.contaCorrente && contas.some((c) => c.id === l.contaCorrente!.id) ? l.contaCorrente.id : "";

// ---------------------------------------------------------------- arquivos

const MAXIMO_DO_ARQUIVO_MB = 25;
export const TEXTO_DO_ARQUIVO = {
  nota: "Opcional · PDF até 25 MB ou XML até 2 MB",
  boleto: `PDF, JPG ou PNG até ${MAXIMO_DO_ARQUIVO_MB} MB`,
  comprovante: `Opcional · PDF, JPG ou PNG até ${MAXIMO_DO_ARQUIVO_MB} MB`,
} as const;
