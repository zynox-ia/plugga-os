import { Prisma } from "@prisma/client";
import {
  COTACOES_RECENTES,
  mascararDadoDePagamento,
  somenteDigitos,
  type CriarFornecedor,
  type DesempenhoDoFornecedor,
  type EditarFornecedor,
  type Fornecedor,
  type FornecedorNaLista,
  type ListarFornecedoresQuery,
  type ResultadoDaCotacaoRecente,
} from "@plugga/shared";

/**
 * Regras do cadastro de fornecedores (PLU-326), puras: filtro de busca, nomes
 * dos campos para o evento e conversão da linha do banco no contrato.
 */

/**
 * Busca por nome, nome fantasia ou documento. O documento é comparado pelos
 * dígitos, então "12.345.678/0001-90" e "12345678000190" acham o mesmo; só entra
 * quando há dígitos suficientes para não casar com qualquer número no nome.
 */
export function filtroDaBusca(busca: string | undefined): Prisma.FornecedorWhereInput {
  if (!busca) return {};
  const termo = busca.trim();
  const digitos = somenteDigitos(termo);
  const ou: Prisma.FornecedorWhereInput[] = [
    { nome: { contains: termo, mode: "insensitive" } },
    { nomeFantasia: { contains: termo, mode: "insensitive" } },
  ];
  if (digitos.length >= 3) ou.push({ documento: { contains: digitos } });
  return { OR: ou };
}

export function filtroDaSituacao(situacao: ListarFornecedoresQuery["situacao"]): Prisma.FornecedorWhereInput {
  if (situacao === "ativos") return { ativo: true };
  if (situacao === "inativos") return { ativo: false };
  return {};
}

/** Nomes dos campos enviados, para o evento: nunca os valores. */
export function camposInformados(input: CriarFornecedor | EditarFornecedor): string[] {
  return Object.entries(input)
    .filter(([, valor]) => valor !== undefined)
    .map(([campo]) => campo)
    .sort();
}

export const INCLUDE_DO_FORNECEDOR = {
  criadoPor: { select: { id: true, name: true } },
  atualizadoPor: { select: { id: true, name: true } },
  _count: { select: { cotacoes: true } },
} satisfies Prisma.FornecedorInclude;

export type LinhaDoFornecedor = Prisma.FornecedorGetPayload<{ include: typeof INCLUDE_DO_FORNECEDOR }>;

const pessoa = (usuario: { id: string; name: string } | null) => (usuario ? { id: usuario.id, nome: usuario.name } : null);

export function paraFornecedor(linha: LinhaDoFornecedor): Fornecedor {
  return {
    id: linha.id,
    nome: linha.nome,
    nomeFantasia: linha.nomeFantasia,
    documento: linha.documento,
    categoria: linha.categoria,
    contatoNome: linha.contatoNome,
    telefone: linha.telefone,
    email: linha.email,
    cep: linha.cep,
    logradouro: linha.logradouro,
    numero: linha.numero,
    complemento: linha.complemento,
    bairro: linha.bairro,
    cidade: linha.cidade,
    uf: linha.uf,
    formasDePagamento: linha.formasDePagamento,
    // Nunca o completo na leitura: só a revelação auditada devolve o valor.
    chavePixMascarada: mascararDadoDePagamento(linha.chavePix),
    dadosBancariosMascarados: mascararDadoDePagamento(linha.dadosBancarios),
    observacoes: linha.observacoes,
    ativo: linha.ativo,
    cotacoes: linha._count.cotacoes,
    criadoPor: pessoa(linha.criadoPor),
    atualizadoPor: pessoa(linha.atualizadoPor),
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
  };
}

export function paraItemDaLista(linha: LinhaDoFornecedor, resumo: ResumoDasCotacoes): FornecedorNaLista {
  const completo = paraFornecedor(linha);
  return {
    id: completo.id,
    nome: completo.nome,
    nomeFantasia: completo.nomeFantasia,
    documento: completo.documento,
    categoria: completo.categoria,
    contatoNome: completo.contatoNome,
    telefone: completo.telefone,
    email: completo.email,
    formasDePagamento: completo.formasDePagamento,
    cotacoes: completo.cotacoes,
    cidade: completo.cidade,
    uf: completo.uf,
    ativo: completo.ativo,
    updatedAt: completo.updatedAt,
    ...resumo,
  };
}

// ---------------------------------------------------------------- desempenho (PLU-334)

export type CotacaoParaDesempenho = {
  valor: Prisma.Decimal;
  valorFrete: Prisma.Decimal | null;
  prazoEntregaDias: number | null;
  createdAt: Date;
  /** A cotação é a escolhida do pedido. */
  escolhida: boolean;
  /** O pedido foi aprovado (chegou ao Pagamento), ainda que cancelado depois. */
  pedidoAprovado: boolean;
  pedidoConcluido: boolean;
  concluidoEm: Date | null;
  /** O pedido está em Cotações ou Aprovação, sem cancelamento: a disputa não acabou. */
  emAnalise: boolean;
};

/** O que as duas leituras (lista e desempenho) pedem de cada cotação. */
export const SELECT_DA_COTACAO = {
  id: true,
  fornecedorId: true,
  valor: true,
  valorFrete: true,
  prazoEntregaDias: true,
  createdAt: true,
  pedido: { select: { cotacaoSelecionadaId: true, aprovadoEm: true, etapa: true, concluidoEm: true, canceladoEm: true } },
} satisfies Prisma.CotacaoDeCompraSelect;

export function paraCotacao(linha: Prisma.CotacaoDeCompraGetPayload<{ select: typeof SELECT_DA_COTACAO }>): CotacaoParaDesempenho {
  const { pedido } = linha;
  return {
    valor: linha.valor,
    valorFrete: linha.valorFrete,
    prazoEntregaDias: linha.prazoEntregaDias,
    createdAt: linha.createdAt,
    escolhida: pedido.cotacaoSelecionadaId === linha.id,
    pedidoAprovado: pedido.aprovadoEm !== null,
    pedidoConcluido: pedido.etapa === "concluido",
    concluidoEm: pedido.concluidoEm,
    emAnalise: pedido.canceladoEm === null && (pedido.etapa === "cotacoes" || pedido.etapa === "aprovacao_compra"),
  };
}

const civilEmManaus = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "numeric", month: "2-digit", day: "2-digit" });
export const anoEMesEmManaus = (quando: Date): { ano: number; mes: number } => {
  const [ano, mes] = civilEmManaus.format(quando).split("-");
  return { ano: Number(ano), mes: Number(mes) };
};

/** Soma por mês (janeiro = 0) do que foi concluído no ano; mês sem compra fica nulo, nunca zero. */
function compradoPorMes(cotacoes: readonly CotacaoParaDesempenho[], ano: number): (Prisma.Decimal | null)[] {
  const meses: (Prisma.Decimal | null)[] = Array.from({ length: 12 }, () => null);
  for (const c of cotacoes) {
    if (!venceu(c) || !c.pedidoConcluido || !c.concluidoEm) continue;
    const quando = anoEMesEmManaus(c.concluidoEm);
    if (quando.ano !== ano) continue;
    meses[quando.mes - 1] = (meses[quando.mes - 1] ?? new Prisma.Decimal(0)).add(c.valor).add(c.valorFrete ?? 0);
  }
  return meses;
}

const somaDosMeses = (meses: readonly (Prisma.Decimal | null)[]): string | null => {
  const comCompra = meses.filter((m): m is Prisma.Decimal => m !== null);
  return comCompra.length ? comCompra.reduce((a, b) => a.add(b), new Prisma.Decimal(0)).toFixed(2) : null;
};

function prazoMedio(cotacoes: readonly CotacaoParaDesempenho[]): number | null {
  const prazos = cotacoes.flatMap((c) => (c.prazoEntregaDias === null ? [] : [c.prazoEntregaDias]));
  return prazos.length === 0 ? null : Math.round((prazos.reduce((a, b) => a + b, 0) / prazos.length) * 10) / 10;
}

export type ResumoDasCotacoes = Pick<FornecedorNaLista, "compradoNoAno" | "prazoMedioDeEntregaDias" | "vitorias" | "cotacoesRecentes">;

/** Os números do card e da lista, das cotações de um fornecedor. */
export function resumoDasCotacoes(cotacoes: readonly CotacaoParaDesempenho[], ano: number): ResumoDasCotacoes {
  const recentes = [...cotacoes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, COTACOES_RECENTES);
  return {
    compradoNoAno: somaDosMeses(compradoPorMes(cotacoes, ano)),
    prazoMedioDeEntregaDias: prazoMedio(cotacoes),
    vitorias: cotacoes.filter(venceu).length,
    cotacoesRecentes: recentes.map((c): ResultadoDaCotacaoRecente => (venceu(c) ? "venceu" : c.emAnalise ? "em_analise" : "nao_venceu")),
  };
}

/** Janeiro a janeiro em Manaus (UTC-4, sem horário de verão): o recorte de `concluidoEm` do ano. */
export const intervaloDoAnoEmManaus = (ano: number) => ({ gte: new Date(`${ano}-01-01T00:00:00-04:00`), lt: new Date(`${ano + 1}-01-01T00:00:00-04:00`) });

export type CotacaoDoResumo = CotacaoParaDesempenho & { fornecedorId: string; categoria: FornecedorNaLista["categoria"]; nomeDoFornecedor: string };

/** O total do ano, a soma por categoria e quem mais vendeu (empate pelo nome), com a conta de `compradoNoAno`. */
export function somarCompradoNoAno(cotacoes: readonly CotacaoDoResumo[], ano: number) {
  const porFornecedor = new Map<string, CotacaoDoResumo[]>();
  for (const c of cotacoes) porFornecedor.set(c.fornecedorId, [...(porFornecedor.get(c.fornecedorId) ?? []), c]);
  const fornecedores = [...porFornecedor].flatMap(([id, dele]) => {
    const comprado = somaDosMeses(compradoPorMes(dele, ano));
    return comprado === null ? [] : [{ id, categoria: dele[0]!.categoria, nome: dele[0]!.nomeDoFornecedor, comprado: new Prisma.Decimal(comprado) }];
  });
  const categorias = new Map<FornecedorNaLista["categoria"], Prisma.Decimal>();
  for (const f of fornecedores) categorias.set(f.categoria, (categorias.get(f.categoria) ?? new Prisma.Decimal(0)).add(f.comprado));
  const maior = [...fornecedores].sort((a, b) => b.comprado.comparedTo(a.comprado) || a.nome.localeCompare(b.nome, "pt-BR"))[0];
  return {
    total: fornecedores.length ? fornecedores.reduce((soma, f) => soma.add(f.comprado), new Prisma.Decimal(0)).toFixed(2) : null,
    porCategoria: [...categorias].sort((a, b) => b[1].comparedTo(a[1])).map(([categoria, valor]) => ({ categoria, valor: valor.toFixed(2) })),
    maiorFornecedorId: maior?.id ?? null,
  };
}

/**
 * Venceu: a cotação escolhida de um pedido aprovado, do Pagamento em diante
 * (decisão do coordenador em 23/11/2026). Revisão ou cancelamento antes da
 * aprovação não contam; depois de aprovada, a vitória fica.
 */
export const venceu = (c: Pick<CotacaoParaDesempenho, "escolhida" | "pedidoAprovado">) => c.escolhida && c.pedidoAprovado;

/** O resultado da cotação no pedido, como a ficha do pedido mostra. */
export function resultadoDaCotacao(c: { escolhida: boolean; pedidoAprovado: boolean; pedidoCancelado: boolean; pedidoConcluido: boolean }): "venceu" | "escolhida" | "nao_venceu" {
  if (venceu(c)) return "venceu";
  // Escolhida e o pedido ainda andando (Cotações ou Aprovação): aguarda a aprovação.
  if (c.escolhida && !c.pedidoCancelado && !c.pedidoConcluido) return "escolhida";
  return "nao_venceu";
}

export function calcularDesempenho(cotacoes: readonly CotacaoParaDesempenho[], ano: number): DesempenhoDoFornecedor {
  const vitorias = cotacoes.filter(venceu);
  const comprado = vitorias
    .filter((c) => c.pedidoConcluido)
    .reduce((soma, c) => soma.add(c.valor).add(c.valorFrete ?? 0), new Prisma.Decimal(0));
  const meses = compradoPorMes(cotacoes, ano);
  const ultima = cotacoes.reduce<Date | null>((maior, c) => (!maior || c.createdAt > maior ? c.createdAt : maior), null);
  return {
    cotacoes: cotacoes.length,
    vitorias: vitorias.length,
    percentualDeVitorias: cotacoes.length === 0 ? null : Math.round((vitorias.length / cotacoes.length) * 1000) / 10,
    valorComprado: comprado.toFixed(2),
    prazoMedioDeEntregaDias: prazoMedio(cotacoes),
    ultimaCotacaoEm: ultima?.toISOString() ?? null,
    compradoNoAno: somaDosMeses(meses),
    compradoPorMes: meses.map((m) => m?.toFixed(2) ?? null),
  };
}
