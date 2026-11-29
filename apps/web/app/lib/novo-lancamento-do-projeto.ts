import type { CompanyKey, CriarCobranca, FormaDoLancamento } from "@plugga/shared";

import { corpoDaCobranca, cobrancaExistente, type CamposDaCobranca } from "./cobranca-manual.ts";
import { ROTULO_DA_EMPRESA } from "./compras.ts";
import { competenciaLegivel } from "./financeiro.ts";
import { corpoDaNovaContaAPagar, type CamposDaContaAPagar } from "./ficha-do-lancamento.ts";

/**
 * Nova entrada e Nova saída da ficha do projeto no Centro de custo (PLU-362, F7): a cobrança e a conta a pagar do
 * Financeiro, criadas já com o projeto. A validação e o corpo do POST vêm dos formulários de Lançamentos
 * (`corpoDaCobranca`, `corpoDaNovaContaAPagar`); aqui só entra o que muda: empresa e cliente vêm do projeto, e o
 * projeto é obrigatório.
 */

/** O que o formulário precisa saber do projeto: o id, a empresa e (na entrada) o cliente, que o projeto interno não tem. */
export type ProjetoParaLancar = { id: string; empresa: CompanyKey; cliente?: { id: string; nome: string } | null };

// ---------------------------------------------------------------- nova entrada (cobrança)

export type CamposDaNovaEntrada = {
  categoriaId: string;
  /** "aaaa-mm". */
  competencia: string;
  descricao: string;
  /** Como a pessoa digitou ("1.234,56"). */
  valor: string;
  vencimento: string;
  observacao: string;
};

export const novaEntradaVazia = (competencia: string): CamposDaNovaEntrada => ({ categoriaId: "", competencia, descricao: "", valor: "", vencimento: "", observacao: "" });

export type Validado<T> = { corpo?: T; porCampo: Record<string, string> };

/** O corpo do `POST /financeiro/cobrancas` com o projeto; o cliente e a empresa são os do projeto. */
export function corpoDaNovaEntrada(c: CamposDaNovaEntrada, projeto: ProjetoParaLancar, hoje: string): Validado<CriarCobranca> {
  const campos: CamposDaCobranca = {
    empresa: projeto.empresa, clientId: projeto.cliente?.id ?? "", competencia: c.competencia, categoriaId: c.categoriaId, contaCorrenteId: "",
    descricao: c.descricao, valor: c.valor, vencimento: c.vencimento, ucIds: [], observacao: c.observacao, projetoId: projeto.id,
  };
  const { corpo, porCampo } = corpoDaCobranca(campos);
  if (!projeto.cliente) porCampo.clientId = "o projeto não tem cliente para cobrar.";
  if (c.vencimento && c.vencimento < hoje) porCampo.vencimento = "o vencimento não pode ser antes de hoje.";
  return Object.keys(porCampo).length || !corpo ? { porCampo } : { corpo, porCampo };
}

/** O 409 da cobrança repetida (uma por cliente, empresa e competência), no tom do formulário; outro erro, nulo. */
export function mensagemDaCobrancaRepetida(corpoDaResposta: unknown, projeto: ProjetoParaLancar, competencia: string): string | null {
  const existente = cobrancaExistente(corpoDaResposta);
  if (!existente) return null;
  return `Já existe a cobrança ${existente.codigo} de ${projeto.cliente?.nome ?? "este cliente"} em ${competenciaLegivel(competencia)} na ${ROTULO_DA_EMPRESA[projeto.empresa]}.`;
}

// ---------------------------------------------------------------- nova saída (conta a pagar)

export type CamposDaNovaSaida = {
  /** O projeto escolhido (obrigatório); na ficha do projeto já vem preenchido. */
  projetoId: string;
  fornecedorId: string;
  categoriaId: string;
  contaCorrenteId: string;
  forma: FormaDoLancamento | "";
  descricao: string;
  /** Decimal em reais, como o campo de moeda entrega ("1234.56"), ou como a pessoa digitou. */
  valor: string;
  vencimento: string;
  observacao: string;
};

export const novaSaidaVazia = (projetoId = ""): CamposDaNovaSaida => ({ projetoId, fornecedorId: "", categoriaId: "", contaCorrenteId: "", forma: "boleto", descricao: "", valor: "", vencimento: "", observacao: "" });

/**
 * O corpo do `POST /financeiro/lancamentos` (conta a pagar) com o projeto; a empresa é a do projeto. A categoria,
 * opcional em Lançamentos (CC14), é obrigatória aqui: é ela que põe a saída no grupo certo do centro de custo.
 */
export function corpoDaNovaSaida(c: CamposDaNovaSaida, projeto: ProjetoParaLancar | null): Validado<Record<string, unknown>> {
  const campos: CamposDaContaAPagar = {
    empresa: projeto?.empresa ?? null, fornecedorId: c.fornecedorId, categoriaId: c.categoriaId, contaCorrenteId: c.contaCorrenteId, descricao: c.descricao,
    valor: c.valor, vencimento: c.vencimento, forma: c.forma, observacao: c.observacao, projetoId: projeto?.id ?? "",
  };
  const { corpo, porCampo } = corpoDaNovaContaAPagar(campos);
  // Sem projeto não há empresa: o que falta é o projeto, não a empresa.
  delete porCampo.empresa;
  if (!projeto) porCampo.projetoId = "escolha o projeto.";
  if (!c.categoriaId) porCampo.categoriaId = projeto ? "escolha a categoria." : "escolha o projeto primeiro.";
  if (!projeto && porCampo.contaCorrenteId) porCampo.contaCorrenteId = "escolha o projeto primeiro.";
  return Object.keys(porCampo).length || !corpo ? { porCampo } : { corpo, porCampo };
}

// ---------------------------------------------------------------- erros

const ROTULO_DO_CAMPO_FIXO: Readonly<Record<string, string>> = { projetoId: "Projeto", empresa: "Empresa", clientId: "Cliente" };

/**
 * A mensagem do alerta do formulário. Um erro de campo que o formulário não mostra como campo (o projeto, a empresa e
 * o cliente vêm travados da ficha) não teria onde aparecer: entra no texto do alerta, com o nome do campo.
 */
export function mensagemDoFormulario(erro: { mensagem: string; porCampo: Readonly<Record<string, string>> }, camposSemEntrada: readonly string[]): string {
  const soltos = camposSemEntrada.filter((campo) => erro.porCampo[campo]).map((campo) => `${ROTULO_DO_CAMPO_FIXO[campo] ?? campo}: ${erro.porCampo[campo]}`);
  if (!soltos.length) return erro.mensagem;
  const comEntrada = Object.keys(erro.porCampo).some((campo) => !camposSemEntrada.includes(campo));
  return [comEntrada ? "Confira os campos destacados." : null, ...soltos].filter(Boolean).join(" ");
}
