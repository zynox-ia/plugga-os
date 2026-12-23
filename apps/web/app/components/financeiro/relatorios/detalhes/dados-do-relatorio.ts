import { agruparOutros, centavosDoDecimal, distribuirNosDoFluxo, percentualDaFatia, partesDoLado as partesDoLadoDoContrato, unidadeDasPartes, type FluxoDoRelatorio, type LadoDoResultado, type PontoDaSerie as PontoDaSerieDoContrato, type ResultadoDoRelatorio } from "@plugga/shared";

import type { Lado, Resultado } from "../../../../lib/relatorios.ts";

/**
 * Regras puras dos Detalhes do relatório (Figma 07D a 07F e 07O a 07Q): o dinheiro em centavos, os percentuais, o fluxo
 * "De onde veio → Para onde foi" (Sankey), as janelas do gráfico (semanas, meses, dias), as séries de cada modelo e a
 * paginação das folhas do relatório completo. Nada daqui lê a tela nem a API: tudo sai do resultado que a API entregou.
 */

// ---------------------------------------------------------------- dinheiro e percentuais

const INTEIRO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const COM_CENTAVOS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "R$ 114.150" (reais inteiros, como o Figma mostra); o negativo leva "− " na frente. */
export function reaisInteiros(centavos: number): string {
  const reais = Math.round(Math.abs(centavos) / 100);
  return `${centavos < 0 && reais > 0 ? "− " : ""}${INTEIRO.format(reais)}`;
}

/** "R$ 1.234,56", para o título que mostra o valor exato. */
export function reaisComCentavos(centavos: number): string {
  return `${centavos < 0 ? "− " : ""}${COM_CENTAVOS.format(Math.abs(centavos) / 100)}`;
}

/** "52 mil", "1,2 mi" ou "950": o rótulo curto no topo das colunas. */
export function valorCurto(centavos: number): string {
  const reais = Math.abs(centavos) / 100;
  const sinal = centavos < 0 ? "− " : "";
  if (reais >= 1_000_000) return `${sinal}${(reais / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")} mi`;
  if (reais >= 1000) return `${sinal}${Math.round(reais / 1000)} mil`;
  return `${sinal}${Math.round(reais)}`;
}

/** O percentual inteiro de `parte` em `total` (0 sem total). */
export const percentualInteiro = (parte: number, total: number): number => (total > 0 ? Math.round((parte / total) * 100) : 0);

/** "27,7%" (uma casa) ou "52%" (zero casas). */
export function percentualTexto(parte: number, total: number, casas = 0): string {
  if (total <= 0) return "0%";
  const valor = (parte / total) * 100;
  return `${valor.toFixed(casas).replace(".", ",")}%`;
}

/** A margem do resultado: "27,7%". Sem entradas, "—". */
export function margemTexto(entradas: number, saidas: number): string {
  if (entradas <= 0) return "—";
  return percentualTexto(entradas - saidas, entradas, 1).replace("-", "−");
}

/**
 * Percentuais inteiros que somam 100 (maior resto): "44% + 27% + 17% + 12%" fecha em 100 e não em 99 ou 101. Valores
 * negativos contam como zero; sem total, tudo zero.
 */
export function distribuirPercentuais(valores: readonly number[]): number[] {
  const limpos = valores.map((v) => Math.max(0, v));
  const total = limpos.reduce((s, v) => s + v, 0);
  if (total <= 0) return limpos.map(() => 0);
  const brutos = limpos.map((v) => (v / total) * 100);
  const base = brutos.map(Math.floor);
  let faltam = 100 - base.reduce((s, v) => s + v, 0);
  const ordem = brutos.map((b, i) => ({ i, resto: b - Math.floor(b) })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of ordem) {
    if (faltam <= 0) break;
    base[i]! += 1;
    faltam -= 1;
  }
  return base;
}

// ---------------------------------------------------------------- dias

const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
export const mesCurto = (d: string): string => MESES_CURTOS[Number(d.slice(5, 7)) - 1] ?? "";
export const numeroDoDia = (d: string): number => Number(d.slice(8, 10));

/** "28 dez" */
export const diaEMesCurto = (d: string): string => `${numeroDoDia(d)} ${mesCurto(d)}`;

// ---------------------------------------------------------------- a série por janela (aba Entradas)

export type JanelaDaSerie = "semana" | "mes";
export type ColunaDaSerie = { chave: string; rotulo: string; valor: number };

export const TITULO_DA_JANELA: Readonly<Record<JanelaDaSerie, string>> = { semana: "Por semana", mes: "Por mês" };

/** As colunas de um lado da série que a API devolveu (rótulos prontos: "1 a 6", "dez"); `null` quando o relatório não lê o lado. */
export function colunasDaSerie(pontos: readonly PontoDaSerieDoContrato[], lado: "entradas" | "saidas"): ColunaDaSerie[] | null {
  if (pontos.length === 0 || pontos.every((p) => p[lado] === null)) return null;
  return pontos.map((p) => ({ chave: p.chave, rotulo: p.rotulo, valor: Number(centavosDoDecimal(p[lado] ?? "0.00")) }));
}

/** O índice da maior coluna (a primeira em empate); -1 sem movimento. */
export function indiceDoMaior(valores: readonly number[]): number {
  let melhor = -1;
  valores.forEach((v, i) => { if (v > 0 && (melhor < 0 || v > valores[melhor]!)) melhor = i; });
  return melhor;
}

/** "Semana mais forte: 28 a 31" ou "Mês mais forte: dez"; sem movimento, nada. */
export function textoDaJanelaMaisForte(janela: JanelaDaSerie, colunas: readonly ColunaDaSerie[]): string | null {
  const i = indiceDoMaior(colunas.map((c) => c.valor));
  return i < 0 ? null : `${janela === "semana" ? "Semana mais forte" : "Mês mais forte"}: ${colunas[i]!.rotulo}`;
}

// ---------------------------------------------------------------- grupos: os principais e "Outros"

export type ParteDoGrafico = { chave: string; rotulo: string; valor: number };

/**
 * As `maximo` maiores fatias do lado (por valor), com o resto em "Outros" (uma fatia a mais): a mesma conta que o PDF e o card usam
 * (`partesDoLado` e `agruparOutros` do contrato). A fatia é o grupo, ou a categoria nos impostos e nos agrupamentos por período e atraso.
 */
export function partesDoContrato(lado: LadoDoResultado | null, resultado: Pick<ResultadoDoRelatorio, "modelo" | "agrupamento">, maximo: number): ParteDoGrafico[] {
  if (!lado) return [];
  const partes = agruparOutros(partesDoLadoDoContrato(lado, unidadeDasPartes(resultado)), maximo, lado.total);
  return partes.map((p) => ({ chave: p.chave, rotulo: p.nome, valor: Number(centavosDoDecimal(p.total)) })).filter((p) => p.valor > 0);
}

// ---------------------------------------------------------------- o fluxo do dinheiro (Sankey)

export type TomDoNo = "entrada" | "saida" | "sobra" | "falta";
export type NoDoFluxo = {
  chave: string;
  rotulo: string;
  valor: number;
  tom: TomDoNo;
  /** Sobre o que passa pelo meio, como o contrato manda ("98.0"): o mesmo número do PDF. */
  percentual: string;
  /** O total que o percentual do nó divide: o que passa pelo meio (as entradas; se as saídas passam delas, as saídas), o mesmo do PDF. */
  base: number;
};
export type FluxoDoDinheiro = { origens: NoDoFluxo[]; destinos: NoDoFluxo[]; entradas: number; saidas: number; total: number };

/**
 * "De onde veio → Para onde foi" (07D): o fluxo que a API calcula (as mesmas fatias do PDF). Todo percentual é sobre o que passa
 * pelo meio: as entradas, e as saídas mais a Sobra fecham 100% delas (Figma: Materiais 131.318 de 412.600 = 31,8%). Se as saídas
 * passam das entradas, a base é o total das saídas, para nenhum passar de 100%.
 */
export function fluxoDoContrato(fluxo: FluxoDoRelatorio | null): FluxoDoDinheiro | null {
  if (!fluxo) return null;
  const entradas = Number(centavosDoDecimal(fluxo.entradas));
  const saidas = Number(centavosDoDecimal(fluxo.saidas));
  const total = Number(centavosDoDecimal(fluxo.base));
  const no = (p: FluxoDoRelatorio["origens"][number], lado: "origem" | "destino"): NoDoFluxo => ({
    chave: p.chave, rotulo: p.nome, valor: Number(centavosDoDecimal(p.total)),
    tom: p.especie === "sobra" ? "sobra" : p.especie === "falta" ? "falta" : lado === "origem" ? "entrada" : "saida",
    percentual: p.percentual, base: total,
  });
  return {
    origens: fluxo.origens.map((p) => no(p, "origem")), destinos: fluxo.destinos.map((p) => no(p, "destino")),
    entradas, saidas, total,
  };
}

/** A linha sob o nome do nó: o valor e o percentual, escrito igual nos dois lados e no PDF. */
export function apoioDoNo(no: NoDoFluxo): string {
  const fim = no.tom === "sobra" ? " das entradas" : no.tom === "falta" ? " das saídas" : "";
  return `${reaisInteiros(no.valor)} · ${percentualDaFatia(no.percentual)}${fim}`;
}

export type OpcoesDoLayoutDoFluxo = {
  largura: number;
  altura: number;
  /** A largura de cada barra lateral (10 no Figma) e da barra do meio (12). */
  larguraDoNo: number;
  larguraDoCentro: number;
  /** A largura da faixa de texto à esquerda e à direita: no celular, 0 (o texto cai por cima das fitas). */
  margemEsquerda: number;
  margemDireita: number;
  espacoEsquerdo: number;
  espacoDireito: number;
  /** O quanto da altura a barra do meio ocupa (0,735 no Figma): as fitas afinam no centro. */
  proporcaoDoCentro: number;
  /** A altura do rótulo de cada nó, de cima para baixo: com ela, a faixa do nó nunca fica menor que o texto ao lado. */
  minimosEsquerdos?: readonly number[];
  minimosDireitos?: readonly number[];
};

export const LAYOUT_DO_FLUXO_PADRAO: OpcoesDoLayoutDoFluxo = {
  largura: 944, altura: 330, larguraDoNo: 10, larguraDoCentro: 12, margemEsquerda: 210, margemDireita: 230, espacoEsquerdo: 14, espacoDireito: 12, proporcaoDoCentro: 0.735,
};

export type BlocoDoFluxo = { no: NoDoFluxo; y: number; altura: number; x: number; ladoDoTexto: "esquerda" | "direita" };
export type FitaDoFluxo = { chave: string; d: string; tom: TomDoNo; indice: number; lado: "origem" | "destino" };
export type GeometriaDoFluxo = {
  opcoes: OpcoesDoLayoutDoFluxo;
  origens: BlocoDoFluxo[];
  destinos: BlocoDoFluxo[];
  centro: { x: number; y: number; altura: number; largura: number };
  fitas: FitaDoFluxo[];
};

const f = (n: number) => Number(n.toFixed(2));

/** A fita de (x0, y0 a y1) até (x1, y2 a y3): curva cúbica com as pontas na horizontal. */
export function caminhoDaFita(x0: number, topo0: number, base0: number, x1: number, topo1: number, base1: number): string {
  const meio = (x0 + x1) / 2;
  return `M ${f(x0)} ${f(topo0)} C ${f(meio)} ${f(topo0)}, ${f(meio)} ${f(topo1)}, ${f(x1)} ${f(topo1)} L ${f(x1)} ${f(base1)} C ${f(meio)} ${f(base1)}, ${f(meio)} ${f(base0)}, ${f(x0)} ${f(base0)} Z`;
}

/**
 * A geometria do fluxo no quadro de `largura × altura` (944 × 330 no Figma): cada lado empilha os nós com um espaço fixo e
 * altura proporcional ao valor; a barra do meio fica centrada e cada nó reparte a altura dela na mesma proporção, de onde saem
 * as fitas. As alturas somam o quadro inteiro nos dois lados.
 */
export function geometriaDoFluxo(fluxo: FluxoDoDinheiro, entrada: Partial<OpcoesDoLayoutDoFluxo> = {}): GeometriaDoFluxo {
  const o: OpcoesDoLayoutDoFluxo = { ...LAYOUT_DO_FLUXO_PADRAO, ...entrada };
  const alturaDoCentro = o.altura * o.proporcaoDoCentro;
  const topoDoCentro = (o.altura - alturaDoCentro) / 2;
  const xDoNoEsquerdo = o.margemEsquerda;
  const xDoCentro = (o.largura + o.margemEsquerda - o.margemDireita - o.larguraDoCentro) / 2;
  const xDoNoDireito = o.largura - o.margemDireita - o.larguraDoNo;
  const xFitaEsquerda = xDoNoEsquerdo + o.larguraDoNo;
  const xFitaDireita = xDoCentro + o.larguraDoCentro;

  const empilhar = (nos: readonly NoDoFluxo[], espaco: number, x: number, ladoDoTexto: BlocoDoFluxo["ladoDoTexto"], minimos: readonly number[] | undefined): BlocoDoFluxo[] => {
    if (minimos) {
      const faixas = distribuirNosDoFluxo(nos.map((no) => no.valor), o.altura, espaco, minimos);
      // A fatia mínima ainda se vê: a barra não fica com menos de 3 px.
      return nos.map((no, i) => { const altura = Math.max(3, faixas[i]!.altura); return { no, y: faixas[i]!.centro - altura / 2, altura, x, ladoDoTexto }; });
    }
    const util = Math.max(0, o.altura - espaco * Math.max(0, nos.length - 1));
    let y = 0;
    return nos.map((no) => {
      const altura = fluxo.total > 0 ? (no.valor / fluxo.total) * util : 0;
      const bloco = { no, y, altura, x, ladoDoTexto };
      y += altura + espaco;
      return bloco;
    });
  };
  const origens = empilhar(fluxo.origens, o.espacoEsquerdo, xDoNoEsquerdo, "esquerda", o.minimosEsquerdos);
  const destinos = empilhar(fluxo.destinos, o.espacoDireito, xDoNoDireito, "direita", o.minimosDireitos);

  const fitas: FitaDoFluxo[] = [];
  const ligar = (blocos: readonly BlocoDoFluxo[], lado: FitaDoFluxo["lado"]) => {
    let acumulado = 0;
    blocos.forEach((b, indice) => {
      const parte = fluxo.total > 0 ? (b.no.valor / fluxo.total) * alturaDoCentro : 0;
      const topo = topoDoCentro + acumulado;
      acumulado += parte;
      const d = lado === "origem"
        ? caminhoDaFita(xFitaEsquerda, b.y, b.y + b.altura, xDoCentro, topo, topo + parte)
        : caminhoDaFita(xFitaDireita, topo, topo + parte, xDoNoDireito, b.y, b.y + b.altura);
      fitas.push({ chave: `${lado}-${b.no.chave}`, d, tom: b.no.tom, indice, lado });
    });
  };
  ligar(origens, "origem");
  ligar(destinos, "destino");
  return { opcoes: o, origens, destinos, centro: { x: f(xDoCentro), y: f(topoDoCentro), altura: f(alturaDoCentro), largura: o.larguraDoCentro }, fitas };
}

// ---------------------------------------------------------------- meio círculo e anel

export type ArcoDoMeioCirculo = { indice: number; d: string };

/** Os arcos de um meio círculo (de 180° a 360°): um por valor positivo, com um vão pequeno entre eles. */
export function arcosDoMeioCirculo(valores: readonly number[], raioExterno: number, raioInterno: number, vaoEmGraus = 1.2): ArcoDoMeioCirculo[] {
  const total = valores.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return [];
  const rad = (g: number) => (g * Math.PI) / 180;
  const ponto = (r: number, g: number) => `${f(raioExterno + r * Math.cos(rad(g)))} ${f(raioExterno + r * Math.sin(rad(g)))}`;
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
    arcos.push({ indice, d: `M ${ponto(raioExterno, a)} A ${raioExterno} ${raioExterno} 0 0 1 ${ponto(raioExterno, b)} L ${ponto(raioInterno, b)} A ${raioInterno} ${raioInterno} 0 0 0 ${ponto(raioInterno, a)} Z` });
  });
  return arcos;
}

// ---------------------------------------------------------------- séries de cada modelo

export type PontoDaSerie = { chave: string; rotulo: string; entradas: number; saidas: number };

const FAIXAS_CURTAS: Readonly<Record<string, string>> = { a_vencer: "A vencer", ate_30: "Até 30 dias", de_31_a_60: "31 a 60", mais_de_60: "Mais de 60" };
const ORDEM_DAS_FAIXAS = ["a_vencer", "ate_30", "de_31_a_60", "mais_de_60"] as const;

/** Contas em aberto por faixa de atraso: as quatro faixas sempre, na ordem do contrato, mesmo zeradas. */
export function seriePorFaixa(resultado: Pick<Resultado, "entradas" | "saidas">): PontoDaSerie[] {
  const total = (lado: Lado | null, chave: string) => lado?.grupos.find((g) => g.chave === chave)?.total ?? 0;
  return ORDEM_DAS_FAIXAS.map((chave) => ({ chave, rotulo: FAIXAS_CURTAS[chave]!, entradas: total(resultado.entradas, chave), saidas: total(resultado.saidas, chave) }));
}

/** O rótulo curto de uma janela do agrupamento por período: o dia, "7 a 13" não existe aqui (a API só dá o início). */
export function rotuloDoInicio(inicio: string, janela: Resultado["janela"]): string {
  if (janela === "dia") return `${numeroDoDia(inicio)} ${mesCurto(inicio)}`;
  if (janela === "semana") return `${numeroDoDia(inicio)} ${mesCurto(inicio)}`;
  return mesCurto(inicio);
}

/** As janelas do resultado agrupado por período, em ordem de data; entradas e saídas casadas pelo início. */
export function serieDoPeriodo(resultado: Pick<Resultado, "entradas" | "saidas" | "janela">): PontoDaSerie[] {
  const pontos = new Map<string, PontoDaSerie>();
  const somar = (lado: Lado | null, campo: "entradas" | "saidas") => {
    for (const g of lado?.grupos ?? []) {
      if (!g.inicio) continue;
      const atual = pontos.get(g.inicio) ?? { chave: g.inicio, rotulo: rotuloDoInicio(g.inicio, resultado.janela), entradas: 0, saidas: 0 };
      atual[campo] += g.total;
      pontos.set(g.inicio, atual);
    }
  };
  somar(resultado.entradas, "entradas");
  somar(resultado.saidas, "saidas");
  return [...pontos.values()].sort((a, b) => a.chave.localeCompare(b.chave)).slice(-MAXIMO_DE_JANELAS_NO_GRAFICO);
}

/** O teto de colunas de um gráfico por período: acima disso, as mais recentes. */
export const MAXIMO_DE_JANELAS_NO_GRAFICO = 24;

/** Entradas e saídas por projeto (ou outro grupo), casados pelo nome: os maiores por movimento, até `maximo`. */
export function serieDosGrupos(resultado: Pick<Resultado, "entradas" | "saidas">, maximo = 6): PontoDaSerie[] {
  const pontos = new Map<string, PontoDaSerie>();
  const somar = (lado: Lado | null, campo: "entradas" | "saidas") => {
    for (const g of lado?.grupos ?? []) {
      const atual = pontos.get(g.chave) ?? { chave: g.chave, rotulo: g.nome, entradas: 0, saidas: 0 };
      atual[campo] += g.total;
      pontos.set(g.chave, atual);
    }
  };
  somar(resultado.entradas, "entradas");
  somar(resultado.saidas, "saidas");
  return [...pontos.values()].sort((a, b) => b.entradas + b.saidas - (a.entradas + a.saidas)).slice(0, maximo);
}

export type GraficoDoModelo = "fluxo" | "barras" | "anel" | "colunas" | "linhas" | "faixas" | "projetos";

/**
 * O gráfico da Visão geral: o do modelo (Figma 07A), com o agrupamento mandando quando a pessoa o trocou. Fluxo do dinheiro
 * para entradas e saídas por categoria; anel para impostos; barras para fornecedor e cliente; colunas no fluxo de caixa;
 * linhas no comparativo; faixas nas contas em aberto; barras duplas por projeto.
 */
export function graficoDoResultado(r: Pick<Resultado, "modelo" | "agrupamento" | "entradas" | "saidas">): GraficoDoModelo {
  if (r.agrupamento === "periodo") return r.modelo === "comparativo" ? "linhas" : "colunas";
  if (r.agrupamento === "atraso") return "faixas";
  if (r.modelo === "impostos") return "anel";
  if (r.agrupamento === "projeto" || r.modelo === "projeto") return r.entradas && r.saidas ? "projetos" : "barras";
  if (r.entradas && r.saidas) return "fluxo";
  return "barras";
}

// ---------------------------------------------------------------- textos

export type SentidoDoLado = "entrada" | "saida";

/** O substantivo da lista de cada aba: "4 categorias", "3 fornecedores". */
export function substantivoDosGrupos(agrupamento: Resultado["agrupamento"], quantos: number): string {
  const um = quantos === 1;
  switch (agrupamento) {
    case "categorias": return um ? "categoria" : "categorias";
    case "fornecedor": return um ? "fornecedor" : "fornecedores";
    case "cliente": return um ? "cliente" : "clientes";
    case "projeto": return um ? "projeto" : "projetos";
    case "periodo": return um ? "período" : "períodos";
    case "atraso": return um ? "faixa" : "faixas";
  }
}

/** "9 lançamentos" */
export const lancamentosTexto = (n: number): string => (n === 1 ? "1 lançamento" : `${n} lançamentos`);

/** O nome da base no topo da janela ("Pelo vencimento"). */
export const TEXTO_DA_BASE: Readonly<Record<Resultado["base"], string>> = { realizado: "Pago ou recebido", vencimento: "Pelo vencimento", competencia: "Pela competência" };

/** "Entradas de dezembro": o rótulo do total no topo da aba, com o mês quando o período é um mês inteiro. */
export function tituloDoTotal(lado: SentidoDoLado, de: string, ate: string): string {
  const nome = lado === "entrada" ? "Entradas" : "Saídas";
  const mesmoMes = de.slice(0, 7) === ate.slice(0, 7);
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  if (mesmoMes) return `${nome} de ${MESES[Number(de.slice(5, 7)) - 1]}`;
  return `${nome} do período`;
}

// ---------------------------------------------------------------- o relatório completo: as folhas

export type FormatoDaFolha = "apresentacao" | "a4";
/** O tamanho da folha em pixels lógicos (A4 a 96 dpi); a tela a reduz até caber. */
export const TAMANHO_DA_FOLHA: Readonly<Record<FormatoDaFolha, { largura: number; altura: number }>> = {
  apresentacao: { largura: 1123, altura: 794 },
  a4: { largura: 794, altura: 1123 },
};

/** O resultado de teclas de navegação: a folha para onde ir, sempre dentro de 0 e `total − 1`. */
export function folhaDepoisDaTecla(tecla: string, atual: number, total: number): number | null {
  const alvo = tecla === "ArrowRight" || tecla === "PageDown" ? atual + 1 : tecla === "ArrowLeft" || tecla === "PageUp" ? atual - 1 : tecla === "Home" ? 0 : tecla === "End" ? total - 1 : null;
  if (alvo === null) return null;
  return Math.min(total - 1, Math.max(0, alvo));
}

/**
 * No celular, com as folhas empilhadas, a do "1 de N": a primeira com mais da metade ainda abaixo do alto da área (ao abrir, a capa).
 * No fim da rolagem, a última, que não tem como chegar ao alto.
 */
export function folhaNaVista(folhas: readonly { topo: number; base: number }[], topoDaArea: number, noFim: boolean): number {
  if (noFim) return Math.max(0, folhas.length - 1);
  return Math.max(0, folhas.findIndex((f) => (f.topo + f.base) / 2 > topoDaArea));
}

/** "De cada R$ 100 que entram, sobram R$ 27,70." (ou "faltam" no negativo); sem entradas, nada. */
export function fraseDaMargem(entradas: number, saidas: number): string | null {
  if (entradas <= 0) return null;
  const por100 = ((entradas - saidas) / entradas) * 100;
  const valor = `R$ ${Math.abs(por100).toFixed(2).replace(".", ",")}`;
  return por100 >= 0 ? `De cada R$ 100 que entram, sobram ${valor}.` : `De cada R$ 100 que entram, faltam ${valor}.`;
}

// ---------------------------------------------------------------- hoje de Manaus

/** O dia de hoje no calendário de Manaus (AAAA-MM-DD), para resolver "este mês" quando a tela ainda não tem o resultado. */
export function hojeEmManaus(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/**
 * O período do cabeçalho (07D): "1 a 31 dez 2026". `corpo` é o texto sem o ano e `ano` o ano, para o celular mostrar "1 a 31 dez";
 * quando o período cruza o ano, o ano vai dentro do corpo e `ano` fica vazio.
 */
export function periodoDoCabecalho(de: string, ate: string): { corpo: string; ano: string } {
  if (de === ate) return { corpo: diaEMesCurto(de), ano: de.slice(0, 4) };
  if (de.slice(0, 4) !== ate.slice(0, 4)) return { corpo: `${diaEMesCurto(de)} ${de.slice(0, 4)} a ${diaEMesCurto(ate)} ${ate.slice(0, 4)}`, ano: "" };
  if (de.slice(0, 7) === ate.slice(0, 7)) return { corpo: `${numeroDoDia(de)} a ${diaEMesCurto(ate)}`, ano: ate.slice(0, 4) };
  return { corpo: `${diaEMesCurto(de)} a ${diaEMesCurto(ate)}`, ano: ate.slice(0, 4) };
}

/** "1 a 31 dez 2026" em uma linha só (o subtítulo da janela Exportar). */
export function periodoCurto(de: string, ate: string): string {
  const { corpo, ano } = periodoDoCabecalho(de, ate);
  return ano ? `${corpo} ${ano}` : corpo;
}
