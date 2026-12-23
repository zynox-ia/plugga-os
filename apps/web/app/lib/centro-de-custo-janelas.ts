import type {
  CompraDoProjeto,
  CriarPedidoDeCompra,
  EntradaDoProjeto,
  MaterialDoProjeto,
  ObraDeCompra,
  RegistrarMovimentacao,
  SaidaDoProjeto,
} from "@plugga/shared";

import { decimalDigitado, diaLegivel, problemaDoPrazo, quantidadeDigitada } from "./compras.ts";
import { qtd } from "./estoque.ts";
import { problemaDoAnexo } from "./ficha-do-lancamento.ts";

/**
 * As janelas do Centro de custo (Figma 06L Registrar recebimento, 06M Devolver ao estoque, 06N Nova cotação, 06O Pedir compra e os
 * pop-ups 06P, 06Q e 06R): os textos e as conferências que rodam antes de a janela chamar a API. A regra de negócio de cada coisa
 * (recebimento, movimentação de estoque, cotação, pedido) é da API e dos contratos de `@plugga/shared`.
 */

export type Validado<T> = { corpo?: T; porCampo: Record<string, string> };

const maiuscula = (texto: string): string => (texto ? `${texto[0]!.toLocaleUpperCase("pt-BR")}${texto.slice(1)}` : texto);

/** Os problemas dos campos começam em minúscula (como as mensagens do resto do Financeiro); a tela mostra com a inicial maiúscula. */
export const comInicialMaiuscula = maiuscula;

const reais = (n: number, casasMinimas = 2, casasMaximas = 2): string =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: casasMinimas, maximumFractionDigits: casasMaximas }).replace(/\u00a0/g, " ");

/** Centavos de um decimal em texto ("2180.00"); sem valor, 0. */
const centavos = (decimal: string | null): number => (decimal ? Math.round(Number(decimal) * 100) : 0);

/**
 * O erro da API para a janela: o aviso de cada campo que a janela tem (o `itens.0.quantidade` do pedido vira `quantidade`) e, quando a falha não é de
 * nenhum deles (acesso negado, conflito de etapa, fora do ar), o texto geral que a janela mostra no alto.
 */
export function errosDaApi(erro: { mensagem: string; porCampo: Record<string, string> }, campos: readonly string[]): { porCampo: Record<string, string>; geral: string | null } {
  const porCampo: Record<string, string> = {};
  for (const [campo, problema] of Object.entries(erro.porCampo)) {
    const nome = campo.replace(/^itens\.\d+\./, "");
    if (campos.includes(nome) && !porCampo[nome]) porCampo[nome] = problema;
  }
  return { porCampo, geral: Object.keys(porCampo).length ? null : erro.mensagem };
}

/** O que a caixa de número aceita: algarismos e, nas quantidades, uma vírgula com até 3 casas. */
export function numeroEmDigitacao(texto: string, decimal: boolean): string {
  if (!decimal) return texto.replace(/\D/g, "").slice(0, 6);
  const [inteiro = "", ...resto] = texto.replace(/[^\d,]/g, "").split(",");
  const base = inteiro.slice(0, 9);
  return resto.length ? `${base},${resto.join("").slice(0, 3)}` : base;
}

// ---------------------------------------------------------------- registrar recebimento (06L)

/** "REC-0048 · Hotel Rio Negro": o subtítulo da janela. */
export const subtituloDoRecebimento = (entrada: Pick<EntradaDoProjeto, "codigo">, projetoNome: string): string => `${entrada.codigo} · ${projetoNome}`;

/** "Vence em 30/12/2026": a linha sob o nome da cobrança, no resumo. */
export const textoDoVencimento = (vencimento: string): string => `Vence em ${diaLegivel(vencimento)}`;

export const avisoDoRecebimentoRegistrado = (entrada: Pick<EntradaDoProjeto, "codigo">): string => `Recebimento de ${entrada.codigo} registrado.`;

// ---------------------------------------------------------------- devolver ao estoque (06M)

const UNIDADE_POR_EXTENSO: Readonly<Record<string, string>> = {
  un: "unidade",
  m: "metro",
  par: "par",
  kit: "kit",
  cx: "caixa",
  kg: "quilo",
  rolo: "rolo",
  lote: "lote",
  l: "litro",
};

/** "R$ 7,50 por metro": o custo médio de cada unidade do que saiu para o projeto (até 4 casas, sem arredondar o que a API guardou). */
export function custoPorUnidade(material: Pick<MaterialDoProjeto, "custoUnitario" | "unidade">): string {
  const custo = Number(material.custoUnitario);
  if (!(custo > 0)) return "Sem custo registrado";
  const unidade = material.unidade.trim();
  return `${reais(custo, 2, 4)} por ${UNIDADE_POR_EXTENSO[unidade.toLowerCase()] ?? unidade}`;
}

/** "EST-0021 · Cabo solar 6 mm²": o subtítulo das janelas do material. */
export const subtituloDoMaterial = (material: Pick<MaterialDoProjeto, "item" | "nome">): string => `${material.item} · ${material.nome}`;

/** A quantidade devolvida digitada: maior que zero, até 3 casas e não passa do que o projeto usa (o que saiu para ele menos o que já voltou). */
export function quantidadeDaDevolucao(texto: string, material: Pick<MaterialDoProjeto, "quantidade" | "unidade">): { quantidade: string | null; erro: string | null } {
  if (!texto.trim()) return { quantidade: null, erro: "Informe a quantidade devolvida." };
  const quantidade = quantidadeDigitada(texto);
  if (!quantidade) return { quantidade: null, erro: "Informe a quantidade, como 50 ou 12,5." };
  if (Number(quantidade) > Number(material.quantidade)) return { quantidade: null, erro: `Não passa de ${qtd(material.quantidade, material.unidade)}, o que o projeto usa.` };
  return { quantidade, erro: null };
}

const arredonda = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * "Fica no projeto" e "Fica no estoque" depois da devolução, calculados ao digitar: o que o projeto usa menos o devolvido, e o disponível do
 * estoque mais o devolvido. Com o campo vazio mostra como está hoje; com uma quantidade que não vale, travessão.
 */
export function depoisDaDevolucao(material: Pick<MaterialDoProjeto, "quantidade" | "disponivel" | "unidade">, textoDaQuantidade: string): { noProjeto: string; noEstoque: string } {
  const vazio = !textoDaQuantidade.trim();
  const { quantidade } = quantidadeDaDevolucao(textoDaQuantidade, material);
  if (!vazio && !quantidade) return { noProjeto: "—", noEstoque: "—" };
  const devolvida = quantidade ? Number(quantidade) : 0;
  return {
    noProjeto: qtd(arredonda(Number(material.quantidade) - devolvida), material.unidade),
    noEstoque: qtd(arredonda(Number(material.disponivel) + devolvida), material.unidade),
  };
}

/**
 * A devolução volta pelo custo médio do item, que a API usa sozinha: a janela só pede o custo quando o item nunca teve um (sem custo médio, a
 * API não tem de onde tirar).
 */
export function pedeOCustoDaDevolucao(material: Pick<MaterialDoProjeto, "custoMedioDoItem">): boolean {
  return !(Number(material.custoMedioDoItem) > 0);
}

/**
 * A entrada de origem "devolução" ligada ao projeto, que a API registra no estoque (`POST /suprimentos/estoque/movimentacoes`) e que abate o
 * material do projeto. O custo só vai quando o item nunca teve custo médio (`pedeOCustoDaDevolucao`).
 */
export function corpoDaDevolucao(
  c: { material: Pick<MaterialDoProjeto, "itemId" | "quantidade" | "unidade" | "custoMedioDoItem">; projetoId: string; quantidade: string; data: string; observacao: string; custo?: string },
  hoje: string,
): Validado<Extract<RegistrarMovimentacao, { tipo: "entrada" }>> {
  const porCampo: Record<string, string> = {};
  const { quantidade, erro } = quantidadeDaDevolucao(c.quantidade, c.material);
  if (erro) porCampo.quantidade = erro;
  if (!c.data) porCampo.data = "Informe o dia da devolução (dd/mm/aaaa).";
  else if (c.data > hoje) porCampo.data = "O dia não pode ser futuro.";
  const observacao = c.observacao.trim();
  if (observacao.length > 1000) porCampo.observacao = "Use até 1.000 caracteres.";
  const pedeCusto = pedeOCustoDaDevolucao(c.material);
  const custo = pedeCusto ? decimalDigitado(c.custo ?? "") : null;
  if (pedeCusto && (!custo || Number(custo) <= 0)) porCampo.custoUnitario = "Informe o custo unitário: este item nunca teve custo no estoque.";
  if (Object.keys(porCampo).length || !quantidade) return { porCampo };
  return {
    porCampo,
    corpo: { tipo: "entrada", itemId: c.material.itemId, data: c.data, quantidade, ...(custo ? { custoUnitario: custo } : {}), origem: { tipo: "devolucao", obraId: c.projetoId }, ...(observacao ? { observacao } : {}) },
  };
}

export const avisoDaDevolucao = (material: Pick<MaterialDoProjeto, "nome">, quantidade: string, unidade: string): string => `${qtd(quantidade, unidade)} de ${material.nome} voltaram ao estoque.`;

// ---------------------------------------------------------------- nova cotação (06N)

/** "PC-0058 · String box": o subtítulo da janela da cotação. */
export const subtituloDaCompra = (compra: Pick<CompraDoProjeto, "codigo" | "titulo">): string => `${compra.codigo} · ${compra.titulo}`;

/** O total da cotação: o valor mais o frete, em reais ("R$ 2.300,00"). Campo vazio ou que não é valor conta como zero. */
export function totalDaCotacao(valor: string, frete: string): string {
  return reais((centavos(decimalDigitado(valor)) + centavos(decimalDigitado(frete))) / 100);
}

/** Os dias úteis do prazo: só os algarismos digitados, até 3. */
export const diasDoPrazoDigitados = (texto: string): string => texto.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3);

/** "1 dia útil" / "5 dias úteis". */
export const rotuloDosDiasUteis = (dias: string): string => (Number(dias) === 1 ? "dia útil" : "dias úteis");

export type CamposDaCotacao = { fornecedorId: string; valor: string; frete: string; prazo: string; condicoes: string; arquivo: File | null };

/** Os campos de texto da cotação como a API os lê (o arquivo vai à parte, no multipart). */
export type CotacaoParaEnviar = { fornecedorId: string; valor: string; valorFrete?: string; prazoEntregaDias?: string; condicoesPagamento?: string };

export function corpoDaCotacao(c: CamposDaCotacao): Validado<CotacaoParaEnviar> {
  const porCampo: Record<string, string> = {};
  if (!c.fornecedorId) porCampo.fornecedorId = "Escolha o fornecedor.";
  const valor = decimalDigitado(c.valor);
  if (!valor || Number(valor) <= 0) porCampo.valor = "Informe o valor, como 2.180,00.";
  const frete = c.frete.trim() ? decimalDigitado(c.frete) : null;
  if (c.frete.trim() && frete === null) porCampo.valorFrete = "Informe o frete, como 120,00, ou deixe vazio.";
  const dias = c.prazo ? Number(c.prazo) : null;
  if (dias !== null && (!Number.isInteger(dias) || dias < 1 || dias > 365)) porCampo.prazoEntregaDias = "Informe de 1 a 365 dias úteis.";
  const condicoes = c.condicoes.trim();
  if (condicoes.length > 500) porCampo.condicoesPagamento = "Use até 500 caracteres.";
  if (!c.arquivo) porCampo.arquivo = "Anexe a cotação (PDF, JPG ou PNG).";
  else {
    const problema = problemaDoAnexo(c.arquivo);
    if (problema) porCampo.arquivo = problema;
  }
  if (Object.keys(porCampo).length || !valor) return { porCampo };
  return {
    porCampo,
    corpo: { fornecedorId: c.fornecedorId, valor, ...(frete ? { valorFrete: frete } : {}), ...(dias !== null ? { prazoEntregaDias: String(dias) } : {}), ...(condicoes ? { condicoesPagamento: condicoes } : {}) },
  };
}

/** O multipart da cotação: os campos como texto e o arquivo em `arquivo`. */
export function formularioDaCotacao(corpo: CotacaoParaEnviar, arquivo: File): FormData {
  const form = new FormData();
  for (const [campo, valor] of Object.entries(corpo)) if (valor !== undefined) form.set(campo, valor);
  form.set("arquivo", arquivo);
  return form;
}

export const avisoDaCotacaoRegistrada = (compra: Pick<CompraDoProjeto, "codigo">): string => `Cotação do pedido ${compra.codigo} registrada.`;

/** O endereço do cadastro de fornecedores de Suprimentos, onde se cria o fornecedor novo (o Centro de custo não cadastra). */
export const ENDERECO_DOS_FORNECEDORES = "/suprimentos/fornecedores";
/** A tela que a pessoa precisa alcançar para abrir o endereço acima. */
export const TELA_DOS_FORNECEDORES = "suprimentos.fornecedores";

// ---------------------------------------------------------------- pedir compra (06O)

/** O que o estoque tem e o mínimo, para o resumo: "Mínimo de 20 un" ou "Sem estoque mínimo definido". */
export function apoioDoDisponivel(material: Pick<MaterialDoProjeto, "minimo" | "unidade">): string {
  return material.minimo !== null && Number(material.minimo) > 0 ? `Mínimo de ${qtd(material.minimo, material.unidade)}` : "Sem estoque mínimo definido";
}

/** A quantidade que o campo já traz: o que falta para voltar ao mínimo, ou vazio quando o estoque não está abaixo dele. */
export function quantidadeSugerida(material: Pick<MaterialDoProjeto, "minimo" | "disponivel">): string {
  if (material.minimo === null) return "";
  const falta = arredonda(Number(material.minimo) - Math.max(Number(material.disponivel), 0));
  return falta > 0 ? falta.toLocaleString("pt-BR", { maximumFractionDigits: 3 }) : "";
}

/** O título do pedido de reposição, o mesmo que o Estoque usa ao abrir o pedido de um item: "Reposição de estoque: EST-0058 · Disjuntor". */
export const tituloDoPedidoDeReposicao = (material: Pick<MaterialDoProjeto, "item" | "nome">): string => `Reposição de estoque: ${material.item} · ${material.nome}`.slice(0, 200);

export type OpcaoDeCentroDeCusto = { value: string; label: string };

/**
 * Os projetos que o pedido aceita como centro de custo: as obras ativas da mesma empresa do projeto de onde se pede (o pedido e a obra têm de ser
 * da mesma empresa). O projeto escolhido vem primeiro e com o tipo ("Hotel Rio Negro · Energia solar").
 */
export function opcoesDeCentroDeCusto(obras: readonly Pick<ObraDeCompra, "id" | "empresa" | "nome">[], projeto: { id: string; nome: string; tipo: string }): OpcaoDeCentroDeCusto[] {
  const dele = obras.find((o) => o.id === projeto.id);
  const doProjeto: OpcaoDeCentroDeCusto = { value: projeto.id, label: `${projeto.nome} · ${projeto.tipo}` };
  const outros = obras
    .filter((o) => o.id !== projeto.id && (!dele || o.empresa === dele.empresa))
    .map((o) => ({ value: o.id, label: o.nome }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  return [doProjeto, ...outros];
}

/** O valor do "Sem responsável" no campo de seleção (o menu não aceita opção vazia). */
export const SEM_RESPONSAVEL = "sem-responsavel";

export type CamposDoPedido = { quantidade: string; entrega: string; obraId: string; responsavelId: string; observacao: string };

/**
 * O pedido de compra de reposição do projeto (`POST /suprimentos/compras/pedidos`): um item, ligado ao item do estoque, com destino no projeto.
 * A empresa é a da obra escolhida; a API confere que o item de estoque é da mesma empresa.
 */
export function corpoDoPedido(
  c: CamposDoPedido & { material: Pick<MaterialDoProjeto, "item" | "nome" | "itemId" | "unidade">; obras: readonly Pick<ObraDeCompra, "id" | "empresa">[] },
  hoje: string,
): Validado<CriarPedidoDeCompra> {
  const porCampo: Record<string, string> = {};
  const quantidade = quantidadeDigitada(c.quantidade);
  if (!quantidade) porCampo.quantidade = c.quantidade.trim() ? "Informe a quantidade, como 30 ou 12,5." : "Informe a quantidade a pedir.";
  const problemaDaEntrega = problemaDoPrazo(c.entrega, hoje);
  if (problemaDaEntrega) porCampo.prazoEntregaDesejado = problemaDaEntrega;
  const obra = c.obras.find((o) => o.id === c.obraId);
  if (!c.obraId) porCampo.obraId = "Escolha o centro de custo.";
  else if (!obra) porCampo.obraId = "O projeto não está entre os ativos; escolha outro.";
  const observacao = c.observacao.trim();
  if (observacao.length > 4000) porCampo.descricao = "Use até 4.000 caracteres.";
  if (Object.keys(porCampo).length || !quantidade || !obra) return { porCampo };
  return {
    porCampo,
    corpo: {
      empresa: obra.empresa,
      titulo: tituloDoPedidoDeReposicao(c.material),
      ...(observacao ? { descricao: observacao } : {}),
      destino: "obra",
      obraId: obra.id,
      itens: [{ descricao: c.material.nome, quantidade, unidade: c.material.unidade, itemDeEstoqueId: c.material.itemId }],
      prazoEntregaDesejado: c.entrega,
      responsavelId: c.responsavelId && c.responsavelId !== SEM_RESPONSAVEL ? c.responsavelId : null,
    },
  };
}

export const avisoDoPedidoAberto = (numero: number): string => `Pedido PC-${String(numero).padStart(4, "0")} aberto para o projeto.`;

// ---------------------------------------------------------------- cancelamentos (06P, 06Q e 06R)

/** Cancelar a entrada, a despesa e o pedido não pergunta o motivo: o corpo da ação é só o nome dela (a API guarda o texto padrão). */
export const CORPO_DO_CANCELAMENTO = { acao: "cancelar" } as const;

export const avisoDaEntradaCancelada = (entrada: Pick<EntradaDoProjeto, "codigo">): string => `Entrada ${entrada.codigo} cancelada.`;
export const avisoDaDespesaCancelada = (saida: Pick<SaidaDoProjeto, "codigo">): string => `Despesa ${saida.codigo} cancelada.`;
export const avisoDoPedidoCancelado = (compra: Pick<CompraDoProjeto, "codigo">): string => `Pedido ${compra.codigo} cancelado.`;
