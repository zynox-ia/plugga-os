import {
  etapasDeCompra,
  gruposDaSaida,
  type CompraDoProjeto,
  type EntradaDoProjeto,
  type EtapaDeCompra,
  type GrupoDaSaida,
  type MaterialDoProjeto,
  type ProjetoDoCentro,
  type SaidaDoProjeto,
} from "@plugga/shared";

/**
 * Regras puras dos Detalhes do projeto (Figma 06E a 06J): dinheiro em centavos, ordem e situação das contas, as faixas de cada aba, os
 * riscos dos gráficos, o anel do orçamento, o meio círculo do material e as etapas das compras. Nada daqui lê a tela nem a API: tudo sai
 * do projeto que `GET /financeiro/centro-de-custo/:id` entregou.
 */

// ---------------------------------------------------------------- dinheiro e datas

/** "1234.50" → 123450; "-12.3" → -1230; "7" → 700. Sem ponto flutuante: o contrato manda no máximo 2 casas. */
export function paraCentavos(decimal: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?\d*$/.exec(decimal.trim());
  if (!m) throw new Error(`valor decimal inválido: ${decimal}`);
  const total = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -total : total;
}

const FORMATO_INTEIRO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const FORMATO_COM_CENTAVOS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SEM_ESPACO_DURO = /\u00a0/g;

/**
 * Centavos em reais, como o Figma mostra: "R$ 21.800" quando fecha em reais cheios e "R$ 21.800,50" quando tem centavos.
 * O negativo leva o sinal de menos tipográfico antes do R$ ("− R$ 9.450").
 */
export function reais(centavos: number): string {
  const valor = Math.abs(centavos) / 100;
  const texto = (centavos % 100 === 0 ? FORMATO_INTEIRO : FORMATO_COM_CENTAVOS).format(valor).replace(SEM_ESPACO_DURO, " ");
  return centavos < 0 ? `− ${texto}` : texto;
}

/** O custo de cada unidade ("R$ 7,50 cada"): de 2 a 4 casas, sem arredondar o que a API guardou. */
export function custoDaUnidade(custo: string): string {
  const n = Number(custo);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 }).replace(SEM_ESPACO_DURO, " ")} cada`;
}

/** "2026-12-30" → "30/12/2026". */
export const diaLegivel = (dia: string): string => dia.slice(0, 10).split("-").reverse().join("/");

/** "2026-12-28" → "28/12". */
export const diaEMes = (dia: string): string => dia.slice(5, 10).split("-").reverse().join("/");

/** "800" + "m" → "800 m"; "1250.5" → "1.250,5 m". Até 3 casas, sem zeros à direita. */
export function quantidadeLegivel(quantidade: string, unidade: string): string {
  const n = Number(quantidade);
  const texto = Number.isFinite(n) ? n.toLocaleString("pt-BR", { maximumFractionDigits: 3 }) : quantidade;
  return `${texto} ${unidade}`.trim();
}

const soma = (valores: readonly number[]): number => valores.reduce((total, v) => total + v, 0);

// ---------------------------------------------------------------- situação das contas

export type SituacaoDaLinha = { rotulo: string; tom: "pendente" | "atrasada" | "concluida" };

/** O selo da entrada ou da saída: "Pendente" (a vencer), "Atrasada" (vencida sem quitar) e "Recebida"/"Paga". */
export function situacaoDaConta(lado: "entrada" | "saida", conta: { situacao: EntradaDoProjeto["situacao"] | SaidaDoProjeto["situacao"]; vencimento: string }, hoje: string): SituacaoDaLinha {
  if (conta.situacao === "recebida" || conta.situacao === "paga") return { rotulo: lado === "entrada" ? "Recebida" : "Paga", tom: "concluida" };
  return conta.vencimento.slice(0, 10) < hoje ? { rotulo: "Atrasada", tom: "atrasada" } : { rotulo: "Pendente", tom: "pendente" };
}

const emAberto = (situacao: string): boolean => situacao === "a_receber" || situacao === "a_pagar";

/** Primeiro o que ainda está em aberto (o vencimento mais próximo no topo), depois o quitado (o mais recente no topo). A cancelada não aparece. */
function ordenarContas<T extends { situacao: string; vencimento: string; codigo: string }>(contas: readonly T[]): T[] {
  return contas
    .filter((c) => c.situacao !== "cancelada")
    .sort((a, b) => {
      const abertaA = emAberto(a.situacao);
      if (abertaA !== emAberto(b.situacao)) return abertaA ? -1 : 1;
      const dia = abertaA ? a.vencimento.localeCompare(b.vencimento) : b.vencimento.localeCompare(a.vencimento);
      return dia || a.codigo.localeCompare(b.codigo);
    });
}

export const entradasDaLista = (entradas: readonly EntradaDoProjeto[]): EntradaDoProjeto[] => ordenarContas(entradas);
export const saidasDaLista = (saidas: readonly SaidaDoProjeto[]): SaidaDoProjeto[] => ordenarContas(saidas);

/** A soma do que está marcado (as linhas que não estão na lista não entram). */
export function somaDaSelecao(linhas: readonly { id: string; valor: string }[], ids: readonly string[]): number {
  return soma(linhas.filter((l) => ids.includes(l.id)).map((l) => paraCentavos(l.valor)));
}

export const textoDaSelecao = (n: number): string => `${n} ${n === 1 ? "selecionada" : "selecionadas"}`;
export const contagemDeEntradas = (n: number): string => `${n} ${n === 1 ? "entrada" : "entradas"}`;
export const contagemDeSaidas = (n: number): string => `${n} ${n === 1 ? "saída" : "saídas"}`;

// ---------------------------------------------------------------- riscos dos gráficos

/** Cada risco tem 3 px de traço e 3 de vão (o desenho do Figma: um a cada 6,01 px). */
export const PASSO_DO_RISCO = 6.01;
export const LARGURA_DO_RISCO = 3;

/** Quantos riscos o gráfico tem na largura, com o primeiro e o último inteiros e o vão ajustado: 676 px → 113, como no Figma. */
export function quantosRiscosCabem(largura: number): number {
  if (!(largura > LARGURA_DO_RISCO)) return 0;
  return Math.round((largura - LARGURA_DO_RISCO) / PASSO_DO_RISCO) + 1;
}

/**
 * Reparte os riscos entre as partes, na proporção dos valores (maior resto). Parte com valor tem ao menos um risco, para não sumir do
 * gráfico, desde que haja riscos para todas. Valor negativo conta como zero. Sem valor nenhum, ninguém recebe risco.
 */
export function distribuirRiscos(valores: readonly number[], riscos: number): number[] {
  const limpos = valores.map((v) => (v > 0 ? v : 0));
  const total = soma(limpos);
  if (riscos <= 0 || total <= 0) return limpos.map(() => 0);
  const exatos = limpos.map((v) => (v / total) * riscos);
  const partes = exatos.map((x) => Math.floor(x));
  let faltam = riscos - soma(partes);
  const porResto = exatos.map((x, i) => ({ i, resto: x - Math.floor(x) })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of porResto) {
    if (faltam <= 0) break;
    if (limpos[i]! > 0) { partes[i]! += 1; faltam -= 1; }
  }
  // Quem tem valor e ficou sem risco pega um do maior.
  const comValor = limpos.filter((v) => v > 0).length;
  if (riscos >= comValor) {
    for (let i = 0; i < partes.length; i++) {
      if (limpos[i]! > 0 && partes[i] === 0) {
        const maior = partes.reduce((m, p, j) => (p > partes[m]! ? j : m), 0);
        partes[maior]! -= 1;
        partes[i] = 1;
      }
    }
  }
  return partes;
}

/** O gráfico da Visão geral: o gasto e o que sobrou do recebido (verde), ou o que falta se o gasto passou do recebido (vermelho). */
export function partesDoResultado(gasto: number, recebido: number): { gasto: number; sobra: number; falta: number } {
  const g = Math.max(0, gasto);
  const r = Math.max(0, recebido);
  return g <= r ? { gasto: g, sobra: r - g, falta: 0 } : { gasto: r, sobra: 0, falta: g - r };
}

// ---------------------------------------------------------------- anel do orçamento

export type AnelDoOrcamento = {
  /** O percentual do centro do anel (pode passar de 100). */
  percentual: number;
  estourou: boolean;
  /** Fatias do anel em % (0 a 100, somando no máximo 100): o que já saiu, o que falta pagar e, no resto, o livre. */
  saiu: number;
  aPagar: number;
  orcamento: number;
  gasto: number;
  aPagarValor: number;
  /** O que ainda cabe no orçamento (zero se estourou) e quanto passou dele. */
  livre: number;
  acima: number;
};

/** O anel do orçamento; nulo no projeto sem orçamento. O "já saiu" é o gasto (pago mais material) e o comprometido soma o a pagar. */
export function anelDoOrcamento(p: Pick<ProjetoDoCentro, "orcamento" | "resumo">): AnelDoOrcamento | null {
  if (p.orcamento === null) return null;
  const orcamento = paraCentavos(p.orcamento);
  if (orcamento <= 0) return null;
  const gasto = paraCentavos(p.resumo.gasto);
  const aPagar = paraCentavos(p.resumo.aPagar);
  const comprometido = paraCentavos(p.resumo.comprometido);
  const saiu = Math.min(100, (gasto / orcamento) * 100);
  const falta = Math.min(100 - saiu, (aPagar / orcamento) * 100);
  const percentual = p.resumo.orcamentoConsumido?.percentual ?? Math.round((comprometido / orcamento) * 100);
  return {
    percentual,
    estourou: p.resumo.orcamentoConsumido?.estourou ?? comprometido > orcamento,
    saiu,
    aPagar: falta,
    orcamento,
    gasto,
    aPagarValor: aPagar,
    livre: Math.max(0, orcamento - comprometido),
    acima: Math.max(0, comprometido - orcamento),
  };
}

// ---------------------------------------------------------------- vencimentos em aberto

export type Vencimento = { id: string; descricao: string; vencimento: string; valor: number };

/** O que ainda falta receber ou pagar, do vencimento mais próximo ao mais distante. */
export function proximosVencimentos(contas: readonly { id: string; descricao: string; vencimento: string; valor: string; situacao: string }[], limite = 4): { itens: Vencimento[]; total: number } {
  const abertas = contas
    .filter((c) => emAberto(c.situacao))
    .map((c) => ({ id: c.id, descricao: c.descricao, vencimento: c.vencimento, valor: paraCentavos(c.valor) }))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.descricao.localeCompare(b.descricao, "pt-BR"));
  return { itens: abertas.slice(0, limite), total: abertas.length };
}

// ---------------------------------------------------------------- Entradas

export type FaixaDeEntradas = { recebido: number; aReceber: number; contrato: number };

/**
 * "Recebido" (só o dinheiro que entrou, também o da parcial) e "de R$ X do contrato" (o recebido, o que falta e o desconto ou
 * imposto retido); a cancelada não conta.
 */
export function faixaDeEntradas(entradas: readonly EntradaDoProjeto[]): FaixaDeEntradas {
  const vivas = entradas.filter((e) => e.situacao !== "cancelada");
  // Na recebida o `valor` é o que entrou; na a receber é o saldo, e o que já entrou vem em `recebido`.
  const recebido = soma(vivas.map((e) => paraCentavos(e.situacao === "recebida" ? e.valor : (e.recebido ?? "0"))));
  const aReceber = soma(vivas.filter((e) => e.situacao === "a_receber").map((e) => paraCentavos(e.valor)));
  const abatido = soma(vivas.map((e) => paraCentavos(e.abatido ?? "0")));
  return { recebido, aReceber, contrato: recebido + aReceber + abatido };
}

// ---------------------------------------------------------------- Saídas

/** O nome curto do grupo, como a faixa e a legenda mostram. */
export const ROTULO_CURTO_DO_GRUPO: Readonly<Record<GrupoDaSaida, string>> = {
  material: "Material",
  mao_de_obra: "Mão de obra",
  servicos: "Serviços",
  locacao: "Locação",
  impostos: "Impostos",
  outras: "Outras",
  a_classificar: "A classificar",
};

/** A cor de cada grupo: as quatro do Figma e três neutras da paleta para os grupos que o desenho não mostra. */
export const COR_DO_GRUPO: Readonly<Record<GrupoDaSaida, string>> = {
  material: "#003333",
  mao_de_obra: "#00af88",
  servicos: "#91cac9",
  locacao: "#b4e4d2",
  impostos: "#596e6e",
  outras: "#afc2c2",
  a_classificar: "#cadcdb",
};

export type FaixaDeSaidas = { total: number; pagas: number; grupos: { grupo: GrupoDaSaida; rotulo: string; cor: string; valor: number }[] };

/** "Contas do projeto" (todas as vivas), o quanto já foi pago e o total de cada grupo (só os que têm valor), na ordem do contrato. */
export function faixaDeSaidas(saidas: readonly SaidaDoProjeto[]): FaixaDeSaidas {
  const vivas = saidas.filter((s) => s.situacao !== "cancelada");
  const grupos = gruposDaSaida
    .map((grupo) => ({ grupo, rotulo: ROTULO_CURTO_DO_GRUPO[grupo], cor: COR_DO_GRUPO[grupo], valor: soma(vivas.filter((s) => s.grupo === grupo).map((s) => paraCentavos(s.valor))) }))
    .filter((g) => g.valor > 0);
  return { total: soma(vivas.map((s) => paraCentavos(s.valor))), pagas: soma(vivas.filter((s) => s.situacao === "paga").map((s) => paraCentavos(s.valor))), grupos };
}

/** O que vai sob o nome da saída: a categoria da conta ("Material") ou, sem categoria, "A classificar". */
export const categoriaDaSaida = (s: Pick<SaidaDoProjeto, "categoria">): string => s.categoria?.nome ?? "A classificar";

// ---------------------------------------------------------------- Material

export type FatiaDoMaterial = { chave: string; nome: string; valor: number; percentual: number };

/** O material por item (o mesmo item retirado duas vezes soma), do maior ao menor; passando de 4, os menores viram "Outros". */
export function fatiasDoMaterial(material: readonly MaterialDoProjeto[], maximo = 4): { fatias: FatiaDoMaterial[]; total: number; itens: number } {
  const porItem = new Map<string, { nome: string; valor: number }>();
  for (const m of material) {
    const atual = porItem.get(m.itemId) ?? { nome: m.nome, valor: 0 };
    atual.valor += paraCentavos(m.valor);
    porItem.set(m.itemId, atual);
  }
  const total = soma([...porItem.values()].map((i) => i.valor));
  const ordenadas = [...porItem.entries()].map(([chave, i]) => ({ chave, nome: i.nome, valor: i.valor })).sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, "pt-BR"));
  const mostradas = ordenadas.length > maximo
    ? [...ordenadas.slice(0, maximo - 1), { chave: "outros", nome: "Outros", valor: soma(ordenadas.slice(maximo - 1).map((i) => i.valor)) }]
    : ordenadas;
  return { fatias: mostradas.map((f) => ({ ...f, percentual: total > 0 ? Math.round((f.valor / total) * 100) : 0 })), total, itens: porItem.size };
}

/** Os itens retirados, o mais recente primeiro. */
export const materialDaLista = (material: readonly MaterialDoProjeto[]): MaterialDoProjeto[] =>
  [...material].sort((a, b) => b.data.localeCompare(a.data) || a.nome.localeCompare(b.nome, "pt-BR"));

export const ROTULO_DA_SITUACAO_DO_ESTOQUE: Readonly<Record<MaterialDoProjeto["situacaoDoEstoque"], { rotulo: string; tom: "normal" | "alerta" | "perigo" }>> = {
  normal: { rotulo: "Normal", tom: "normal" },
  abaixo_do_minimo: { rotulo: "Abaixo do mínimo", tom: "alerta" },
  zerado: { rotulo: "Zerado", tom: "perigo" },
};

export type ArcoDoMeioCirculo = { d: string; indice: number };

const rad = (graus: number): number => (graus * Math.PI) / 180;

/**
 * O meio círculo do material: um arco por fatia, da esquerda (180°) à direita (360°), cada um com a largura do anel (`raioExterno` menos
 * `raioInterno`) e um vão entre eles. O centro do círculo é (`raioExterno`, `raioExterno`).
 */
export function arcosDoMeioCirculo(valores: readonly number[], raioExterno: number, raioInterno: number, vaoEmGraus = 1.2): ArcoDoMeioCirculo[] {
  const total = soma(valores.map((v) => Math.max(0, v)));
  if (total <= 0) return [];
  const cx = raioExterno;
  const cy = raioExterno;
  const ponto = (r: number, graus: number) => `${(cx + r * Math.cos(rad(graus))).toFixed(2)} ${(cy + r * Math.sin(rad(graus))).toFixed(2)}`;
  const vivos = valores.filter((v) => v > 0).length;
  let inicio = 180;
  const arcos: ArcoDoMeioCirculo[] = [];
  valores.forEach((v, indice) => {
    if (v <= 0) return;
    const fatia = (v / total) * 180;
    const vao = vivos > 1 ? Math.min(vaoEmGraus, fatia / 3) : 0;
    const a = inicio + vao / 2;
    const b = inicio + fatia - vao / 2;
    inicio += fatia;
    const grande = b - a > 180 ? 1 : 0;
    arcos.push({
      indice,
      d: `M ${ponto(raioExterno, a)} A ${raioExterno} ${raioExterno} 0 ${grande} 1 ${ponto(raioExterno, b)} L ${ponto(raioInterno, b)} A ${raioInterno} ${raioInterno} 0 ${grande} 0 ${ponto(raioInterno, a)} Z`,
    });
  });
  return arcos;
}

// ---------------------------------------------------------------- Compras

/** O nome curto de cada etapa, como o encadeado e a lista mostram. */
export const ROTULO_CURTO_DA_ETAPA_DA_COMPRA: Readonly<Record<EtapaDeCompra, string>> = {
  pedido_gerado: "Pedido",
  analise_estoque: "Estoque",
  cotacoes: "Cotações",
  aprovacao_compra: "Aprovação",
  pagamento: "Pagamento",
  retirada: "Retirada",
  concluido: "Concluído",
};

export type EtapaDoEncadeado = { etapa: EtapaDeCompra; rotulo: string; pedidos: number; valor: number };

/** As 7 etapas na ordem, com quantos pedidos estão em cada uma e quanto somam (pedido sem valor soma zero). */
export function etapasDasCompras(compras: readonly CompraDoProjeto[]): { etapas: EtapaDoEncadeado[]; total: number; pedidos: number } {
  const etapas = etapasDeCompra.map((etapa) => {
    const dela = compras.filter((c) => c.etapa === etapa);
    return { etapa, rotulo: ROTULO_CURTO_DA_ETAPA_DA_COMPRA[etapa], pedidos: dela.length, valor: soma(dela.map((c) => (c.valor === null ? 0 : paraCentavos(c.valor)))) };
  });
  return { etapas, total: soma(etapas.map((e) => e.valor)), pedidos: compras.length };
}

/** Quantos dos 7 traços da barra do pedido estão cheios: da primeira etapa até a atual. */
export const tracosDaEtapa = (etapa: EtapaDeCompra): number => etapasDeCompra.indexOf(etapa) + 1;

export const contagemDePedidos = (n: number): string => `${n} ${n === 1 ? "pedido" : "pedidos"}`;
export const contagemDeItens = (n: number): string => `${n} ${n === 1 ? "item" : "itens"}`;

/** "PC-0058 · Fornecedor a definir". */
export const subtituloDoPedido = (c: Pick<CompraDoProjeto, "codigo" | "fornecedor">): string => `${c.codigo} · ${c.fornecedor ?? "Fornecedor a definir"}`;

// ---------------------------------------------------------------- cabeçalho e arquivos

/** "Desde 12/08/2026"; sem data de início, nada. */
export const textoDoInicio = (inicio: string | null): string | null => (inicio ? `Desde ${diaLegivel(inicio)}` : null);

/** O nome do arquivo que o servidor deu ao download (`Content-Disposition`); sem ele, o padrão. */
export function nomeDoArquivoBaixado(cabecalho: string | null, padrao: string): string {
  const nome = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cabecalho ?? "")?.[1];
  try { return nome ? decodeURIComponent(nome) : padrao; } catch { return padrao; }
}

/** O endereço do projeto aberto por cima da lista (o mesmo que a página entende). */
export const enderecoDoProjeto = (id: string, aba?: AbaDoProjeto): string => `/financeiro/centro-de-custo?projeto=${encodeURIComponent(id)}${aba && aba !== "visao-geral" ? `&aba=${aba}` : ""}`;

export const abasDoProjeto = ["visao-geral", "entradas", "saidas", "material", "compras"] as const;
export type AbaDoProjeto = (typeof abasDoProjeto)[number];

