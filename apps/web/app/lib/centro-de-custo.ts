import {
  alcancaTela,
  etapasDeCompra,
  gruposDaSaida,
  rotulosDaClasseDoProjeto,
  rotulosDaEtapaDeCompra,
  rotulosDaSituacaoDoProjeto,
  rotulosDoGrupoDaSaida,
  type ClasseDoProjeto,
  type Acesso,
  type CompanyKey,
  type EtapaDeCompra,
  type GrupoDaSaida,
  type ListarProjetosDoCentroResposta,
  type ProjetoDoCentro,
  type ProjetoDoCentroResumo,
  type SituacaoDoProjeto,
  type TotaisDoCentroDeCusto,
} from "@plugga/shared";

/**
 * Centro de custo por projeto (PLU-362): o modelo da tela, os cálculos que a tela faz sobre o que a API
 * entrega, os filtros e os endereços.
 *
 * A API (`GET /financeiro/centro-de-custo` e `GET /financeiro/centro-de-custo/:projetoId`, contrato em
 * `@plugga/shared`) manda o dinheiro como string decimal e o resumo de cada projeto já calculado. A tela
 * trabalha em centavos (inteiros), para as somas não acumularem erro; `projetoDoResumo` e `projetoDoContrato`
 * fazem a conversão, sem passar por ponto flutuante.
 *
 * A lista usa o resumo do servidor; as linhas (entradas, saídas, material e compras) só chegam no detalhe,
 * lido quando a ficha ou a página do projeto abre. Filtros e busca (inclusive por código) valem no servidor.
 */

export type { ClasseDoProjeto, GrupoDaSaida, SituacaoDoProjeto };

export type Entrada = {
  id: string;
  /** O código do lançamento (CR-0001). */
  codigo: string;
  descricao: string;
  /** "aaaa-mm-dd". */
  vencimento: string;
  /** Dia do recebimento, quando recebida. */
  recebidaEm: string | null;
  situacao: "recebida" | "a_receber" | "cancelada";
  valor: number;
  observacao?: string;
};

export type Saida = {
  id: string;
  /** O código do lançamento (CP-0001). */
  codigo: string;
  descricao: string;
  /** O fornecedor. */
  favorecido: string;
  /** O grupo pela natureza da categoria; sem categoria, "a classificar". */
  grupo: GrupoDaSaida;
  vencimento: string;
  pagaEm: string | null;
  situacao: "paga" | "a_pagar" | "cancelada";
  valor: number;
  /** De onde a conta nasceu: o pedido de compra do projeto, ou lançada no Financeiro. */
  origem: { tipo: "pedido_de_compra"; codigo: string } | { tipo: "avulsa" };
  observacao?: string;
};

export type SaidaDoEstoque = {
  id: string;
  /** O código do item do estoque (EST-0001). */
  item: string;
  nome: string;
  quantidade: number;
  unidade: string;
  /** Custo médio do item no dia da saída, em centavos por unidade (pode ter fração de centavo). */
  custoUnitario: number;
  /** Quantidade × custo, em centavos: é o que soma no resumo. */
  valor: number;
  /** "aaaa-mm-dd". */
  data: string;
  /** Quem registrou a saída no Estoque. */
  registradaPor: string | null;
};

export type CompraDoProjeto = {
  id: string;
  /** O código do pedido (PC-0001). */
  codigo: string;
  titulo: string;
  fornecedor: string | null;
  /** Uma das 7 etapas reais do pedido de compra (Pedido gerado → Concluído). */
  etapa: EtapaDeCompra;
  valor: number | null;
  /** Onde o custo do pedido aparece neste centro de custo, para não contar duas vezes. */
  custo: { tipo: "conta"; codigo: string } | { tipo: "estoque" } | { tipo: "ainda_sem_conta" };
};

export type ClienteDoProjeto = { id: string; nome: string };

/** Os números do projeto, em centavos, calculados pelo servidor. */
export type ResumoDoProjeto = {
  recebido: number;
  aReceber: number;
  pago: number;
  aPagar: number;
  material: number;
  /** O que já saiu: pago mais o material do estoque. */
  gasto: number;
  /** Recebido menos gasto: o que o projeto deu até hoje. */
  resultado: number;
  /** Contando o que falta receber e pagar. */
  resultadoPrevisto: number;
  /** Pago, a pagar e material: o que o projeto já comprometeu do orçamento. */
  comprometido: number;
  orcamento: { valor: number; percentual: number; estourou: boolean } | null;
};

export type ContagensDoProjeto = { entradas: number; saidas: number; material: number; compras: number };

/** O projeto como a lista o mostra: o cabeçalho, o resumo e as contagens. */
export type Projeto = {
  id: string;
  nome: string;
  /** Nulo no projeto interno. */
  cliente: ClienteDoProjeto | null;
  empresa: CompanyKey;
  classe: ClasseDoProjeto;
  /** O que é o projeto: "Energia solar", "Operação e manutenção"… */
  tipo: string;
  situacao: SituacaoDoProjeto;
  responsavel: string | null;
  /** "aaaa-mm-dd". */
  inicio: string | null;
  orcamento: number | null;
  resumo: ResumoDoProjeto;
  contagens: ContagensDoProjeto;
};

/** O projeto com as linhas das quatro abas, como o detalhe o entrega. */
export type ProjetoCompleto = Projeto & {
  /** Inativo não recebe entrada nem saída nova: a API recusa. */
  ativo: boolean;
  entradas: Entrada[];
  saidas: Saida[];
  material: SaidaDoEstoque[];
  compras: CompraDoProjeto[];
};

export const ROTULO_DA_SITUACAO: Readonly<Record<SituacaoDoProjeto, string>> = rotulosDaSituacaoDoProjeto;
export const ROTULO_DA_CLASSE: Readonly<Record<ClasseDoProjeto, string>> = rotulosDaClasseDoProjeto;

/** O nome do cliente na tela: o projeto interno não tem. */
export const SEM_CLIENTE = "Sem cliente";
export const nomeDoCliente = (p: Pick<Projeto, "cliente">): string => p.cliente?.nome ?? SEM_CLIENTE;

// ---------------------------------------------------------------- dinheiro e conversão do contrato

/** "1234.50" → 123450; "-12.3" → -1230; "7" → 700. Sem ponto flutuante: o contrato manda no máximo 2 casas. */
export function centavosDoDecimalDaApi(decimal: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimal);
  if (!m) throw new Error(`valor decimal inválido: ${decimal}`);
  const centavos = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -centavos : centavos;
}

const centavos = centavosDoDecimalDaApi;

function resumoDoContrato(p: ProjetoDoCentroResumo, orcamento: number | null): ResumoDoProjeto {
  const r = p.resumo;
  return {
    recebido: centavos(r.recebido),
    aReceber: centavos(r.aReceber),
    pago: centavos(r.pago),
    aPagar: centavos(r.aPagar),
    material: centavos(r.material),
    gasto: centavos(r.gasto),
    resultado: centavos(r.resultado),
    resultadoPrevisto: centavos(r.resultadoPrevisto),
    comprometido: centavos(r.comprometido),
    orcamento: orcamento !== null && r.orcamentoConsumido ? { valor: orcamento, percentual: r.orcamentoConsumido.percentual, estourou: r.orcamentoConsumido.estourou } : null,
  };
}

/** O projeto da lista, a partir do resumo da API. */
export function projetoDoResumo(p: ProjetoDoCentroResumo): Projeto {
  const orcamento = p.orcamento === null ? null : centavos(p.orcamento);
  return {
    id: p.id,
    nome: p.nome,
    cliente: p.cliente ? { id: p.cliente.id, nome: p.cliente.nome } : null,
    empresa: p.empresa,
    classe: p.classe,
    tipo: p.tipo,
    situacao: p.situacao,
    responsavel: p.responsavel?.nome ?? null,
    inicio: p.inicio,
    orcamento,
    resumo: resumoDoContrato(p, orcamento),
    contagens: { ...p.contagens },
  };
}

/** O projeto com as linhas, a partir do detalhe da API. */
export function projetoDoContrato(p: ProjetoDoCentro): ProjetoCompleto {
  return {
    ...projetoDoResumo(p),
    ativo: p.ativo,
    entradas: p.entradas.map((e) => ({
      id: e.id,
      codigo: e.codigo,
      descricao: e.descricao,
      vencimento: e.vencimento,
      recebidaEm: e.recebidaEm,
      situacao: e.situacao,
      valor: centavos(e.valor),
      ...(e.observacao ? { observacao: e.observacao } : {}),
    })),
    saidas: p.saidas.map((s) => ({
      id: s.id,
      codigo: s.codigo,
      descricao: s.descricao,
      favorecido: s.favorecido,
      grupo: s.grupo,
      vencimento: s.vencimento,
      pagaEm: s.pagaEm,
      situacao: s.situacao,
      valor: centavos(s.valor),
      origem: s.origem,
      ...(s.observacao ? { observacao: s.observacao } : {}),
    })),
    material: p.material.map((m) => ({
      id: m.id,
      item: m.item,
      nome: m.nome,
      quantidade: Number(m.quantidade),
      unidade: m.unidade,
      custoUnitario: Number(m.custoUnitario) * 100,
      valor: centavos(m.valor),
      data: m.data,
      registradaPor: m.registradaPor,
    })),
    compras: p.compras.map((c) => ({
      id: c.id,
      codigo: c.codigo,
      titulo: c.titulo,
      fornecedor: c.fornecedor,
      etapa: c.etapa,
      valor: c.valor === null ? null : centavos(c.valor),
      custo: c.custo,
    })),
  };
}

/**
 * O que a pessoa pode CRIAR a partir do Centro de custo. Ler as entradas e as saídas dos projetos é da tela Centro de
 * custo (B1); criar é de Contas a receber (nova entrada) e de Contas a pagar (nova saída e nova despesa), como em
 * Lançamentos, e a API confere cada uma. Sem nenhuma das duas, a tela não oferece ação nenhuma.
 */
export type AcoesDoCentroDeCusto = { entrada: boolean; saida: boolean };
export const acoesDoCentroDeCusto = (acesso: Acesso | undefined): AcoesDoCentroDeCusto => ({
  entrada: alcancaTela(acesso, "financeiro.receber"),
  saida: alcancaTela(acesso, "financeiro.pagar"),
});
/** O projeto inativo não aceita criação: a API recusa, então nenhuma ação aparece nele. */
export const acoesDoProjeto = (acoes: AcoesDoCentroDeCusto, projetoAtivo: boolean): AcoesDoCentroDeCusto =>
  projetoAtivo ? acoes : { entrada: false, saida: false };

/** Os quatro cartões do topo, em centavos. */
export type TotaisDosProjetos = { recebido: number; aReceber: number; gasto: number; aPagar: number; resultado: number; acimaDoOrcamento: number };

export function totaisDoContrato(t: TotaisDoCentroDeCusto): TotaisDosProjetos {
  return {
    recebido: centavos(t.recebido),
    aReceber: centavos(t.aReceber),
    gasto: centavos(t.gasto),
    aPagar: centavos(t.aPagar),
    resultado: centavos(t.resultado),
    acimaDoOrcamento: t.acimaDoOrcamento,
  };
}

export type ListaDeProjetos = { hoje: string; projetos: Projeto[]; total: number; totais: TotaisDosProjetos; clientes: ClienteDoProjeto[] };

export function listaDoContrato(r: ListarProjetosDoCentroResposta): ListaDeProjetos {
  return { hoje: r.hoje, projetos: r.itens.map(projetoDoResumo), total: r.total, totais: totaisDoContrato(r.totais), clientes: r.clientes.map((c) => ({ id: c.id, nome: c.nome })) };
}

// ---------------------------------------------------------------- grupos das saídas

const NOTA_DO_GRUPO: Readonly<Record<GrupoDaSaida, string>> = {
  material: "Comprado direto para o projeto",
  mao_de_obra: "Funcionários e ajudantes",
  servicos: "Projetos, laudos e empreiteiros",
  locacao: "Andaimes, guindaste, ferramentas",
  impostos: "ART, taxas da distribuidora",
  outras: "Demais despesas do projeto",
  a_classificar: "Ainda sem categoria no plano de contas",
};

/** A ordem e o nome dos grupos das saídas (os do servidor). */
export const GRUPOS_DA_SAIDA: readonly { id: GrupoDaSaida; rotulo: string; nota: string }[] = gruposDaSaida.map((id) => ({ id, rotulo: rotulosDoGrupoDaSaida[id], nota: NOTA_DO_GRUPO[id] }));

// ---------------------------------------------------------------- cálculos

const SAIDA_CONTA = (s: Saida) => s.situacao !== "cancelada";

const soma = (valores: number[]) => valores.reduce((total, v) => total + v, 0);

export type GrupoDeSaidas = { grupo: GrupoDaSaida; rotulo: string; nota: string; total: number; percentual: number; saidas: Saida[] };

/** As saídas por grupo, na ordem de `GRUPOS_DA_SAIDA`; o total e o percentual não contam as canceladas. */
export function saidasPorGrupo(p: Pick<ProjetoCompleto, "saidas">): GrupoDeSaidas[] {
  const totalGeral = soma(p.saidas.filter(SAIDA_CONTA).map((s) => s.valor));
  return GRUPOS_DA_SAIDA.flatMap(({ id, rotulo, nota }) => {
    const saidas = p.saidas.filter((s) => s.grupo === id);
    if (!saidas.length) return [];
    const total = soma(saidas.filter(SAIDA_CONTA).map((s) => s.valor));
    return [{ grupo: id, rotulo, nota, total, percentual: totalGeral ? Math.round((total / totalGeral) * 100) : 0, saidas }];
  });
}

/** Sem nada vinculado em nenhuma das quatro abas (as canceladas não contam). */
export const projetoVazio = (p: Pick<Projeto, "contagens">): boolean => !p.contagens.entradas && !p.contagens.saidas && !p.contagens.material && !p.contagens.compras;

// ---------------------------------------------------------------- filtros e endereços

/** Cards é a visão padrão (pedido do André em 27/11/2026); Lista é a tabela; Por cliente agrupa. */
export type VisaoDosProjetos = "cards" | "lista" | "clientes";
export type FiltrosDosProjetos = { visao: VisaoDosProjetos; empresa?: CompanyKey; cliente?: string; situacao?: SituacaoDoProjeto; busca?: string };

export const ROTA_DO_CENTRO_DE_CUSTO = "/financeiro/centro-de-custo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehIdDeProjeto = (valor: string | undefined): valor is string => valor !== undefined && UUID.test(valor);

/** Os parâmetros do endereço como o Next os entrega: o repetido (`?busca=a&busca=b`) vem como lista. */
export type ParametrosDoEndereco = Record<string, string | string[] | undefined>;

/** O primeiro valor do parâmetro: o repetido vale pelo primeiro, e a lista vazia é como se não viesse. */
export const primeiroDoParametro = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor);

/** Os filtros do endereço; o que não vale (empresa, cliente ou situação desconhecidos) é descartado. */
export function lerFiltrosDosProjetos(parametros: ParametrosDoEndereco): FiltrosDosProjetos {
  const valor = (nome: string) => primeiroDoParametro(parametros[nome]);
  const empresa = valor("empresa") === "plugga" || valor("empresa") === "waze" ? (valor("empresa") as CompanyKey) : undefined;
  const situacaoLida = valor("situacao");
  const situacao = situacaoLida && Object.hasOwn(ROTULO_DA_SITUACAO, situacaoLida) ? (situacaoLida as SituacaoDoProjeto) : undefined;
  const clienteLido = valor("cliente");
  const cliente = ehIdDeProjeto(clienteLido) ? clienteLido : undefined;
  const busca = valor("busca")?.trim().slice(0, 120) || undefined;
  const visao = valor("visao");
  return {
    visao: visao === "clientes" || visao === "lista" ? visao : "cards",
    ...(empresa ? { empresa } : {}),
    ...(cliente ? { cliente } : {}),
    ...(situacao ? { situacao } : {}),
    ...(busca ? { busca } : {}),
  };
}

/** A consulta da lista na API: a visão é só da tela. */
export function consultaDosProjetos(f: FiltrosDosProjetos): Record<string, string | undefined> {
  return { empresa: f.empresa, clienteId: f.cliente, situacao: f.situacao, busca: f.busca };
}

/** O endereço da lista; com `projeto`, a ficha dele aberta em modal por cima (endereço compartilhável). */
export function hrefDosProjetos(filtros: FiltrosDosProjetos, projeto?: string | null): string {
  const q = new URLSearchParams();
  if (filtros.visao !== "cards") q.set("visao", filtros.visao);
  if (filtros.empresa) q.set("empresa", filtros.empresa);
  if (filtros.cliente) q.set("cliente", filtros.cliente);
  if (filtros.situacao) q.set("situacao", filtros.situacao);
  if (filtros.busca) q.set("busca", filtros.busca);
  if (projeto) q.set("projeto", projeto);
  const s = q.toString();
  return s ? `${ROTA_DO_CENTRO_DE_CUSTO}?${s}` : ROTA_DO_CENTRO_DE_CUSTO;
}

export const hrefDoProjeto = (id: string): string => `${ROTA_DO_CENTRO_DE_CUSTO}/${encodeURIComponent(id)}`;

export const temFiltroNosProjetos = (f: FiltrosDosProjetos): boolean => Boolean(f.empresa || f.cliente || f.situacao || f.busca);

export type ClienteComProjetos = { cliente: ClienteDoProjeto; projetos: Projeto[]; empresas: CompanyKey[]; recebido: number; gasto: number; resultado: number };

/** O grupo dos projetos sem cliente (os internos) na visão por cliente. */
export const GRUPO_SEM_CLIENTE: ClienteDoProjeto = { id: "sem-cliente", nome: SEM_CLIENTE };

/**
 * Um cliente pode ter quantos projetos forem necessários: na visão por cliente, eles aparecem juntos, com a soma.
 * Os projetos sem cliente ficam num grupo "Sem cliente", sempre por último.
 */
export function projetosPorCliente(projetos: readonly Projeto[]): ClienteComProjetos[] {
  const grupos = new Map<string, ClienteComProjetos>();
  for (const p of projetos) {
    const cliente = p.cliente ?? GRUPO_SEM_CLIENTE;
    const g = grupos.get(cliente.id) ?? { cliente, projetos: [], empresas: [], recebido: 0, gasto: 0, resultado: 0 };
    g.projetos.push(p);
    if (!g.empresas.includes(p.empresa)) g.empresas.push(p.empresa);
    g.recebido += p.resumo.recebido;
    g.gasto += p.resumo.gasto;
    g.resultado += p.resumo.resultado;
    grupos.set(cliente.id, g);
  }
  const semCliente = (g: ClienteComProjetos) => (g.cliente.id === GRUPO_SEM_CLIENTE.id ? 1 : 0);
  return [...grupos.values()].sort((a, b) => semCliente(a) - semCliente(b) || b.projetos.length - a.projetos.length || a.cliente.nome.localeCompare(b.cliente.nome, "pt-BR"));
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** Centavos → "R$ 1.234,56" (negativo com o sinal de menos tipográfico). */
export function reais(centavos: number): string {
  const texto = BRL.format(Math.abs(centavos) / 100);
  return centavos < 0 ? `− ${texto}` : texto;
}

const BRL_INTEIRO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
/** Valor para a nota pequena de um cartão: sem centavos a partir de R$ 1.000 (o número grande do cartão tem os centavos). */
export function reaisNaNota(centavos: number): string {
  if (Math.abs(centavos) < 100_000) return reais(centavos);
  const texto = BRL_INTEIRO.format(Math.abs(centavos) / 100);
  return centavos < 0 ? `− ${texto}` : texto;
}

/** Uma linha de nota: a `base` sempre aparece; o `extra` só onde há largura (some no celular). */
export type LinhaDeNota = { base: string; extra?: string };
export type NotasDoResumo = { recebido: LinhaDeNota[]; gasto: LinhaDeNota[]; resultado: LinhaDeNota[] };

/**
 * As notas do Recebido, do Gasto e do Resultado. Recebido e Gasto têm UMA linha, simétricas: o que falta
 * receber / pagar, ou "nada a receber" / "nada a pagar". O Resultado tem até duas.
 */
export function notasDoResumo(r: Pick<ResumoDoProjeto, "aPagar" | "aReceber" | "resultadoPrevisto">): NotasDoResumo {
  return {
    recebido: [{ base: r.aReceber ? `+ ${reaisNaNota(r.aReceber)} a receber` : "nada a receber" }],
    gasto: [{ base: r.aPagar ? `+ ${reaisNaNota(r.aPagar)} a pagar` : "nada a pagar" }],
    resultado: [{ base: "recebido − gasto" }, ...(r.aReceber || r.aPagar ? [{ base: `previsto ${reaisNaNota(r.resultadoPrevisto)}` }] : [])],
  };
}

/** As mesmas notas para os quatro cartões do topo da lista (os totais dos projetos mostrados). */
export function notasDosTotais(t: { aReceber: number; aPagar: number }): NotasDoResumo {
  return {
    recebido: [{ base: t.aReceber ? `+ ${reaisNaNota(t.aReceber)} a receber` : "nada a receber" }],
    gasto: [{ base: "pago e material" }, ...(t.aPagar ? [{ base: `+ ${reaisNaNota(t.aPagar)} a pagar` }] : [])],
    resultado: [{ base: "recebido − gasto" }],
  };
}

/** "2026-11-18" → "18/11/2026". */
export const dataCurta = (iso: string): string => iso.split("-").reverse().join("/");

// ---------------------------------------------------------------- barra do orçamento (no estilo da barra do Estoque)

export type BarraDoOrcamento = {
  /** Percentuais do trilho (0 a 100). */
  saiu: number;
  /** Até onde vai o comprometido (o que saiu mais o a pagar); o trecho entre `saiu` e `comprometido` é hachurado. */
  comprometido: number;
  /** Onde fica o traço do limite do orçamento. */
  limite: number;
  tom: "normal" | "atencao" | "estourado";
  legenda: string;
  rotulo: string;
};

/** A partir de 90% do orçamento comprometido, a barra fica em atenção. */
export const ATENCAO_DO_ORCAMENTO = 90;

/**
 * A barra do orçamento: sólido o que já saiu (pago e material do estoque),
 * hachurado o comprometido que ainda não saiu (a pagar) e o traço no limite do
 * orçamento. O trilho vai um pouco além do orçamento (15%) para o traço não
 * ficar colado na ponta e o estouro aparecer depois dele.
 */
export function barraDoOrcamento(r: ResumoDoProjeto): BarraDoOrcamento | null {
  if (!r.orcamento) return null;
  const { valor, percentual, estourou } = r.orcamento;
  const escala = Math.max(valor * 1.15, r.comprometido);
  const pct = (centavos: number) => Math.round((centavos / escala) * 1000) / 10;
  const tom = estourou ? "estourado" : percentual >= ATENCAO_DO_ORCAMENTO ? "atencao" : "normal";
  const legenda = estourou ? `Orçamento ${reais(valor)} · ${reais(r.comprometido - valor)} acima` : `Orçamento ${reais(valor)} · ${percentual}% consumido`;
  const rotulo = `${legenda}: ${reais(r.gasto)} já saiu${r.aPagar ? ` e ${reais(r.aPagar)} a pagar` : ""}`;
  return { saiu: pct(r.gasto), comprometido: pct(r.comprometido), limite: pct(valor), tom, legenda, rotulo };
}

// ---------------------------------------------------------------- próximos vencimentos do projeto

export type VencimentoDoProjeto = {
  id: string;
  codigo: string;
  descricao: string;
  tipo: "entrada" | "saida";
  valor: number;
  vencimento: string;
  /** Dias até o vencimento (negativo: vencida). */
  dias: number;
  prazo: string;
  tom: "perigo" | "alerta" | "neutro";
};

const diaUtc = (iso: string) => { const [a, m, d] = iso.split("-").map(Number) as [number, number, number]; return Date.UTC(a, m - 1, d); };

/** "vence hoje", "vence amanhã", "vence em 7 dias", "vencida há 2 dias" (no feminino: a conta, a cobrança). */
export function prazoDoVencimento(dias: number): { prazo: string; tom: VencimentoDoProjeto["tom"] } {
  if (dias < 0) return { prazo: `vencida há ${-dias} ${dias === -1 ? "dia" : "dias"}`, tom: "perigo" };
  if (dias === 0) return { prazo: "vence hoje", tom: "alerta" };
  if (dias === 1) return { prazo: "vence amanhã", tom: "neutro" };
  return { prazo: `vence em ${dias} dias`, tom: "neutro" };
}

/**
 * O que falta receber e pagar no projeto, do vencimento mais antigo ao mais
 * distante (as vencidas primeiro). Cancelado, recebido e pago não entram.
 */
export function vencimentosDoProjeto(p: Pick<ProjetoCompleto, "entradas" | "saidas">, hoje: string): VencimentoDoProjeto[] {
  const base = diaUtc(hoje);
  const linha = (l: { id: string; codigo: string; descricao: string; valor: number; vencimento: string }, tipo: VencimentoDoProjeto["tipo"]): VencimentoDoProjeto => {
    const dias = Math.round((diaUtc(l.vencimento) - base) / 86_400_000);
    return { id: `${tipo}-${l.id}`, codigo: l.codigo, descricao: l.descricao, tipo, valor: l.valor, vencimento: l.vencimento, dias, ...prazoDoVencimento(dias) };
  };
  return [
    ...p.entradas.filter((e) => e.situacao === "a_receber").map((e) => linha(e, "entrada")),
    ...p.saidas.filter((s) => s.situacao === "a_pagar").map((s) => linha(s, "saida")),
  ].sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.codigo.localeCompare(b.codigo));
}

// ---------------------------------------------------------------- identidade da ficha

/** "João Ferreira" → "JF"; "Clínica Vida Plena" → "CV". Para o círculo de quem não tem avatar. */
export function iniciais(nome: string): string {
  return nome.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((parte) => parte[0]!.toLocaleUpperCase("pt-BR")).join("");
}

/** A barra do item de material: a parte do item no custo do material do projeto. */
export function usoDoMaterial(m: Pick<SaidaDoEstoque, "valor">, totalDoMaterial: number): { percentual: number; barra: number; texto: string } {
  const percentual = totalDoMaterial ? Math.round((m.valor / totalDoMaterial) * 100) : 0;
  return { percentual, barra: percentual, texto: "do custo do material" };
}

/** A etapa do pedido na linha das 7 etapas: a posição (1 a 7), o rótulo e se já terminou. */
export function etapaDaCompra(c: Pick<CompraDoProjeto, "etapa">): { posicao: number; total: number; rotulo: string; concluida: boolean } {
  return { posicao: etapasDeCompra.indexOf(c.etapa) + 1, total: etapasDeCompra.length, rotulo: rotulosDaEtapaDeCompra[c.etapa], concluida: c.etapa === "concluido" };
}

/** Quantos pedidos em cada estado, para a vitrine das Compras: concluídos, ainda até as cotações e o resto em andamento. */
export function contagemDasCompras(compras: readonly Pick<CompraDoProjeto, "etapa">[]): { concluidos: number; emAndamento: number; emCotacao: number } {
  const ateAsCotacoes = (e: EtapaDeCompra) => etapasDeCompra.indexOf(e) <= etapasDeCompra.indexOf("cotacoes");
  const abertas = compras.filter((c) => c.etapa !== "concluido");
  return {
    concluidos: compras.length - abertas.length,
    emCotacao: abertas.filter((c) => ateAsCotacoes(c.etapa)).length,
    emAndamento: abertas.filter((c) => !ateAsCotacoes(c.etapa)).length,
  };
}

/** O anel do orçamento: o que saiu e o comprometido em % do orçamento (até 100 no anel), o tom e quanto ainda está livre. */
export function anelDoOrcamento(r: ResumoDoProjeto): { saiu: number; comprometido: number; tom: BarraDoOrcamento["tom"]; livre: number } | null {
  if (!r.orcamento) return null;
  const { valor, percentual, estourou } = r.orcamento;
  const pct = (centavos: number) => Math.min(100, Math.round((centavos / valor) * 1000) / 10);
  const tom = estourou ? "estourado" : percentual >= ATENCAO_DO_ORCAMENTO ? "atencao" : "normal";
  return { saiu: pct(r.gasto), comprometido: pct(r.comprometido), tom, livre: Math.max(0, valor - r.comprometido) };
}
