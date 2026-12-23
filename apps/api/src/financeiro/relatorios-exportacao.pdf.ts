import path from "node:path";

import { Injectable } from "@nestjs/common";
import {
  centavosDoDecimal,
  rotulosDosAgrupamentosDoRelatorio,
  type AgrupamentoDoRelatorio,
  type FluxoDoRelatorio,
  type LadoPendente,
  type LancamentoDoCompleto,
  type PaginaDaCapa,
  type PaginaDasPendencias,
  type PaginaDoLado,
  type PaginaDoResumo,
  type PaginaDosLancamentos,
  type ParteDoFluxo,
  type RelatorioCompleto,
  LINHAS_DOS_LANCAMENTOS_POR_PAGINA,
} from "@plugga/shared";
import PDFDocument from "pdfkit";

import { LOGO_LARGURA, LOGO_TRACOS } from "./relatorios-exportacao.logo";
import { NOME_CURTO_DA_EMPRESA, reais } from "./relatorios-exportacao.rules";

// A paleta do relatório (a do Figma, Entrega 7): verdes para o que entra, azul-esverdeado para o que sai, e o vermelho do vencido.
const TINTA = "#0B3B36";
const APAGADO = "#5F7A76";
const DIVISOR = "#DCE9E6";
const FUNDO = "#EEF6F5";
const TRILHA = "#E3F0ED";
const VERDE = "#007A5E";
const VERDES = ["#007A5E", "#00A97F", "#5CCBAA", "#A5E3CF", "#CBEEE3"];
const AZUIS = ["#3F7F7C", "#6FAAA8", "#98CBC8", "#C2E3E1", "#DCEFED"];
const VENCIDO = "#E0857D";
const VENCIDO_ESCURO = "#B23A30";
const BRANCO = "#FFFFFF";

const FONTES = path.join(__dirname, "../lead-propostas/assets/fonts");

type Doc = InstanceType<typeof PDFDocument>;
type Ctx = { doc: Doc; W: number; H: number; M: number; emPe: boolean };
type Op = { tamanho?: number; cor?: string; fonte?: "regular" | "medium"; alinhar?: "left" | "right" | "center" };

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;
const MESES_POR_EXTENSO = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;
const PELA_BASE = { realizado: "pelo que foi pago ou recebido", vencimento: "pelo vencimento", competencia: "pela competência (as saídas entram pelo vencimento)" } as const;

// ---------------------------------------------------------------- texto e números

/** "31 dez". */
const diaMes = (dia: string): string => `${Number(dia.slice(8, 10))} ${MESES[Number(dia.slice(5, 7)) - 1] ?? ""}`;
const numDia = (d: string) => Number(d.slice(8, 10));
const numMes = (d: string) => Number(d.slice(5, 7)) - 1;

/** "1 a 31 dez 2026", "1 nov a 31 dez 2026" ou "1 dez 2026 a 15 jan 2027". */
function periodoCurto(de: string, ate: string): string {
  if (de.slice(0, 7) === ate.slice(0, 7)) return numDia(de) === numDia(ate) ? `${numDia(de)} ${MESES[numMes(de)]} ${de.slice(0, 4)}` : `${numDia(de)} a ${numDia(ate)} ${MESES[numMes(de)]} ${de.slice(0, 4)}`;
  if (de.slice(0, 4) === ate.slice(0, 4)) return `${numDia(de)} ${MESES[numMes(de)]} a ${numDia(ate)} ${MESES[numMes(ate)]} ${de.slice(0, 4)}`;
  return `${numDia(de)} ${MESES[numMes(de)]} ${de.slice(0, 4)} a ${numDia(ate)} ${MESES[numMes(ate)]} ${ate.slice(0, 4)}`;
}

/** "1 a 31 de dezembro de 2026" (e, atravessando meses, "1 de novembro a 31 de dezembro de 2026"). */
function periodoLongo(de: string, ate: string): string {
  const mesDe = MESES_POR_EXTENSO[numMes(de)];
  const mesAte = MESES_POR_EXTENSO[numMes(ate)];
  if (de.slice(0, 7) === ate.slice(0, 7)) return numDia(de) === numDia(ate) ? `${numDia(de)} de ${mesDe} de ${de.slice(0, 4)}` : `${numDia(de)} a ${numDia(ate)} de ${mesDe} de ${de.slice(0, 4)}`;
  if (de.slice(0, 4) === ate.slice(0, 4)) return `${numDia(de)} de ${mesDe} a ${numDia(ate)} de ${mesAte} de ${de.slice(0, 4)}`;
  return `${numDia(de)} de ${mesDe} de ${de.slice(0, 4)} a ${numDia(ate)} de ${mesAte} de ${ate.slice(0, 4)}`;
}

/** "27.7" -> "27,7%"; "52.0" -> "52%". */
const pct = (p: string): string => (p.endsWith(".0") ? `${p.slice(0, -2)}%` : `${p.replace(".", ",")}%`);
/** "27.7" -> "27,70" (reais de cada 100). */
const reaisDeCada100 = (p: string): string => reais(String(Math.abs(Number(p)).toFixed(2)));

const valor = (s: string): number => Number(centavosDoDecimal(s)) / 100;

/** "52 mil", "1,2 mi" ou o valor inteiro: o rótulo curto de cima das colunas. */
function compacto(v: string): string {
  const n = valor(v);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} mi`;
  if (n >= 1000) return `${Math.round(n / 1000)} mil`;
  return String(Math.round(n));
}

const dataEHora = (instante: string): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(instante));

const rotuloDoAgrupamento = (agrupamento: AgrupamentoDoRelatorio, unidade: "grupo" | "categoria"): { singular: string; plural: string } => {
  if (unidade === "categoria" || agrupamento === "categorias") return { singular: "categoria", plural: "categorias" };
  if (agrupamento === "fornecedor") return { singular: "fornecedor", plural: "fornecedores" };
  if (agrupamento === "cliente") return { singular: "cliente", plural: "clientes" };
  if (agrupamento === "projeto") return { singular: "projeto", plural: "projetos" };
  return { singular: rotulosDosAgrupamentosDoRelatorio[agrupamento].toLowerCase(), plural: rotulosDosAgrupamentosDoRelatorio[agrupamento].toLowerCase() };
};

const quantosLancamentos = (n: number): string => (n === 1 ? "1 lançamento" : `${n} lançamentos`);

// ---------------------------------------------------------------- peças de desenho

/**
 * O pdfkit não corta sozinho uma linha sem quebra: o que passa da largura invade o vizinho. Nome é cortado com reticências; valor
 * em reais nunca é cortado, a letra diminui.
 */
export function ajustarAoEspaco(medir: (texto: string, tamanho: number) => number, texto: string, largura: number, tamanho: number): { texto: string; tamanho: number } {
  const ocupa = medir(texto, tamanho);
  if (ocupa <= largura) return { texto, tamanho };
  if (/^[+–-]?\s*R\$/.test(texto)) return { texto, tamanho: (tamanho * largura) / ocupa };
  let corte = texto.length;
  while (corte > 0 && medir(`${texto.slice(0, corte).trimEnd()}…`, tamanho) > largura) corte -= 1;
  return { texto: `${texto.slice(0, corte).trimEnd()}…`, tamanho };
}

function t(c: Ctx, texto: string, x: number, y: number, largura: number, op: Op = {}): void {
  c.doc.font(op.fonte ?? "regular");
  const cabe = ajustarAoEspaco((s, tamanho) => c.doc.fontSize(tamanho).widthOfString(s), texto, largura, op.tamanho ?? 9);
  c.doc.fontSize(cabe.tamanho).fillColor(op.cor ?? TINTA).text(cabe.texto, x, y, { width: largura + 1, align: op.alinhar ?? "left", lineBreak: false });
}

function logo(c: Ctx, x: number, y: number, largura: number, cor: string): void {
  c.doc.save().translate(x, y).scale(largura / LOGO_LARGURA);
  for (const traco of LOGO_TRACOS) c.doc.path(traco).fill(cor);
  c.doc.restore();
}

function caixa(c: Ctx, x: number, y: number, w: number, h: number, opcoes: { fundo?: string; borda?: string; raio?: number } = {}): void {
  c.doc.roundedRect(x, y, w, h, opcoes.raio ?? 8).lineWidth(0.7);
  if (opcoes.borda) c.doc.fillAndStroke(opcoes.fundo ?? BRANCO, opcoes.borda);
  else c.doc.fill(opcoes.fundo ?? FUNDO);
}

/** Uma barra horizontal de segmentos (o que já foi pago, a vencer, vencido): cada um com a largura do seu peso. */
function barraSegmentada(c: Ctx, x: number, y: number, w: number, h: number, segmentos: readonly { v: number; cor: string }[]): void {
  c.doc.roundedRect(x, y, w, h, h / 2).fill(TRILHA);
  const usados = segmentos.filter((s) => s.v > 0);
  const soma = usados.reduce((total, s) => total + s.v, 0);
  if (soma <= 0) return;
  const folga = 2;
  const util = w - folga * (usados.length - 1);
  let cursor = x;
  for (const s of usados) {
    const largura = Math.max(h, (util * s.v) / soma);
    c.doc.roundedRect(cursor, y, Math.min(largura, x + w - cursor), h, Math.min(h / 2, largura / 2)).fill(s.cor);
    cursor += largura + folga;
  }
}

function pontoELegenda(c: Ctx, x: number, y: number, w: number, cor: string, rotulo: string, v: string): void {
  c.doc.circle(x + 3, y + 4, 2.6).fill(cor);
  t(c, rotulo, x + 11, y, w - 11, { tamanho: 7, cor: APAGADO });
  t(c, reais(v), x, y + 10, w, { tamanho: 10, fonte: "medium" });
}

// ---------------------------------------------------------------- gráficos

/** O Sankey "de onde veio, para onde foi": as origens à esquerda, o meio e os destinos à direita (a Sobra, ou a Falta, fecha a conta). */
function desenharFluxo(c: Ctx, f: FluxoDoRelatorio, x: number, y: number, w: number, h: number, larguraDoRotulo: number): void {
  const barra = 5;
  const xL = x + larguraDoRotulo;
  const xR = x + w - larguraDoRotulo - barra;
  const xC = x + w / 2 - barra / 2;
  const base = valor(f.base);
  if (base <= 0) return;
  const lacuna = 7;
  const maisNos = Math.max(f.origens.length, f.destinos.length);
  const escala = (h - lacuna * (maisNos - 1)) / base;
  const alturaDoMeio = base * escala;
  const topoDoMeio = y + (h - alturaDoMeio) / 2;
  const cor = (parte: ParteDoFluxo, i: number, lado: "origem" | "destino"): string => {
    if (parte.especie === "sobra") return VERDE;
    if (parte.especie === "falta") return VENCIDO;
    return (lado === "origem" ? VERDES : AZUIS)[Math.min(i, 4)] ?? VERDES[4]!;
  };
  const altura = (parte: ParteDoFluxo): number => Math.max(3, valor(parte.total) * escala);
  const fita = (xa: number, ya: number, xb: number, yb: number, ha: number, hb: number, corDaFita: string) => {
    const meio = (xa + xb) / 2;
    c.doc.save().fillOpacity(0.32);
    c.doc.moveTo(xa, ya).bezierCurveTo(meio, ya, meio, yb, xb, yb).lineTo(xb, yb + hb).bezierCurveTo(meio, yb + hb, meio, ya + ha, xa, ya + ha).closePath().fill(corDaFita);
    c.doc.restore();
  };
  const colunas: { partes: readonly ParteDoFluxo[]; lado: "origem" | "destino" }[] = [{ partes: f.origens, lado: "origem" }, { partes: f.destinos, lado: "destino" }];
  for (const { partes, lado } of colunas) {
    const alturaTotal = partes.reduce((soma, p) => soma + altura(p), 0) + lacuna * (partes.length - 1);
    let yAtual = y + (h - alturaTotal) / 2;
    let yDoMeio = topoDoMeio;
    const rotulos: { yc: number; parte: ParteDoFluxo }[] = [];
    partes.forEach((parte, i) => {
      const hn = altura(parte);
      const corDoNo = cor(parte, i, lado);
      const hm = Math.max(3, valor(parte.total) * escala);
      if (lado === "origem") fita(xL + barra, yAtual, xC, yDoMeio, hn, hm, corDoNo);
      else fita(xC + barra, yDoMeio, xR, yAtual, hm, hn, corDoNo);
      c.doc.rect(lado === "origem" ? xL : xR, yAtual, barra, hn).fill(corDoNo);
      rotulos.push({ yc: yAtual + hn / 2, parte });
      yAtual += hn + lacuna;
      yDoMeio += hm;
    });
    // Os rótulos não se tocam: do alto para baixo, cada um a pelo menos 22 pt do anterior, e de volta se passarem do fim.
    const passo = 22;
    for (let i = 1; i < rotulos.length; i += 1) if (rotulos[i]!.yc < rotulos[i - 1]!.yc + passo) rotulos[i]!.yc = rotulos[i - 1]!.yc + passo;
    const limite = y + h - 10;
    for (let i = rotulos.length - 1; i >= 0; i -= 1) {
      if (rotulos[i]!.yc > limite - (rotulos.length - 1 - i) * passo) rotulos[i]!.yc = limite - (rotulos.length - 1 - i) * passo;
    }
    for (const { yc, parte } of rotulos) {
      const alinhar = lado === "origem" ? "right" : "left";
      const xTexto = lado === "origem" ? x : xR + barra + 8;
      const larguraDoTexto = larguraDoRotulo - 12;
      const destaque = parte.especie === "sobra" ? VERDE : parte.especie === "falta" ? VENCIDO_ESCURO : TINTA;
      t(c, parte.nome, xTexto, yc - 9, larguraDoTexto, { tamanho: 8.5, fonte: "medium", alinhar, cor: destaque });
      const detalhe = `${reais(parte.total)} · ${pct(parte.percentual)}${parte.especie === "sobra" ? " das entradas" : parte.especie === "falta" ? " das saídas" : ""}`;
      t(c, detalhe, xTexto, yc + 2, larguraDoTexto, { tamanho: 7, alinhar, cor: APAGADO });
    }
  }
  c.doc.rect(xC, topoDoMeio, barra, alturaDoMeio).fill("#0A3A33");
}

/** As colunas por semana (ou mês): o valor em cima, a coluna proporcional e o rótulo embaixo; a maior em verde forte. */
function desenharColunas(c: Ctx, pontos: readonly { rotulo: string; valor: string }[], x: number, y: number, w: number, h: number): void {
  if (pontos.length === 0) return;
  const maior = Math.max(...pontos.map((p) => valor(p.valor)), 0);
  const folga = Math.min(10, w / pontos.length / 4);
  const largura = Math.min(36, (w - folga * (pontos.length - 1)) / pontos.length);
  const total = largura * pontos.length + folga * (pontos.length - 1);
  const x0 = x + (w - total) / 2;
  const topo = y + 12;
  const alturaDaColuna = h - 12 - 12;
  pontos.forEach((p, i) => {
    const cx = x0 + i * (largura + folga);
    const v = valor(p.valor);
    const ehMaior = maior > 0 && v === maior;
    c.doc.roundedRect(cx, topo, largura, alturaDaColuna, 3).fill("#EAF5F3");
    const alturaDoValor = maior > 0 ? Math.max(v > 0 ? 2 : 0, (alturaDaColuna * v) / maior) : 0;
    if (alturaDoValor > 0) c.doc.roundedRect(cx, topo + alturaDaColuna - alturaDoValor, largura, alturaDoValor, 3).fill(ehMaior ? VERDE : "#7FD4BE");
    t(c, v > 0 ? compacto(p.valor) : "0", cx - folga / 2, y, largura + folga, { tamanho: 6.5, alinhar: "center", fonte: "medium" });
    t(c, p.rotulo, cx - folga / 2, topo + alturaDaColuna + 3, largura + folga, { tamanho: 6.5, alinhar: "center", cor: APAGADO });
  });
}

/** O meio círculo das Saídas: as fatias na ordem, com o total no meio. */
function desenharMeioCirculo(c: Ctx, partes: readonly ParteDoFluxo[], totalTexto: string, rotulo: string, cx: number, base: number, raio: number): void {
  const espessura = raio * 0.28;
  const soma = partes.reduce((s, p) => s + valor(p.total), 0);
  if (soma <= 0) {
    c.doc.path(`M ${cx - raio} ${base} A ${raio} ${raio} 0 0 1 ${cx + raio} ${base} L ${cx + raio - espessura} ${base} A ${raio - espessura} ${raio - espessura} 0 0 0 ${cx - raio + espessura} ${base} Z`).fill(TRILHA);
  } else {
    let acumulado = 0;
    partes.forEach((p, i) => {
      const fracao = valor(p.total) / soma;
      if (fracao <= 0) return;
      const a1 = Math.PI * (1 - acumulado);
      const a2 = Math.PI * (1 - Math.min(1, acumulado + fracao));
      acumulado += fracao;
      const ponto = (r: number, a: number): string => `${(cx + r * Math.cos(a)).toFixed(2)} ${(base - r * Math.sin(a)).toFixed(2)}`;
      const interno = raio - espessura;
      c.doc
        .path(`M ${ponto(raio, a1)} A ${raio} ${raio} 0 0 1 ${ponto(raio, a2)} L ${ponto(interno, a2)} A ${interno} ${interno} 0 0 0 ${ponto(interno, a1)} Z`)
        .lineWidth(1.2)
        .fillAndStroke(AZUIS[Math.min(i, 4)] ?? AZUIS[4]!, BRANCO);
    });
  }
  t(c, totalTexto, cx - raio + espessura, base - raio * 0.34, 2 * (raio - espessura), { tamanho: 11, fonte: "medium", alinhar: "center" });
  t(c, rotulo, cx - raio + espessura, base - raio * 0.34 + 14, 2 * (raio - espessura), { tamanho: 7, cor: APAGADO, alinhar: "center" });
}

// ---------------------------------------------------------------- a moldura das páginas internas

function moldura(c: Ctx, titulo: string, subtitulo: string, rodape: string, numero: number, total: number): { topo: number; fim: number } {
  const { M, W, H } = c;
  t(c, titulo, M, M - 6, W - 2 * M - 90, { tamanho: 20, fonte: "medium" });
  t(c, subtitulo, M, M + 20, W - 2 * M - 90, { tamanho: 8.5, cor: APAGADO });
  logo(c, W - M - 64, M - 2, 64, TINTA);
  const yRodape = H - M + 6;
  c.doc.moveTo(M, yRodape - 8).lineTo(W - M, yRodape - 8).lineWidth(0.6).strokeColor(DIVISOR).stroke();
  t(c, rodape, M, yRodape, W - 2 * M - 80, { tamanho: 7, cor: APAGADO });
  t(c, `${numero} de ${total}`, W - M - 80, yRodape, 80, { tamanho: 7, cor: APAGADO, alinhar: "right", fonte: "medium" });
  return { topo: M + 44, fim: yRodape - 18 };
}

// ---------------------------------------------------------------- a capa

function desenharCapa(c: Ctx, p: PaginaDaCapa): void {
  const { doc, W, H, M, emPe } = c;
  const degrade = doc.linearGradient(0, 0, W, H);
  degrade.stop(0, "#064A43").stop(1, "#00C896");
  doc.rect(0, 0, W, H).fill(degrade);
  logo(c, M + 6, M + 6, 92, BRANCO);
  t(c, "Relatório financeiro", W - M - 200, M + 12, 194, { tamanho: 9, cor: "#C9F5E9", alinhar: "right" });

  const tamanho = emPe ? 38 : 44;
  const larguraDoTitulo = emPe ? W - 2 * M - 12 : W * 0.62;
  const topo = emPe ? H * 0.3 : H * 0.34;
  t(c, p.subtitulo, M + 6, topo, larguraDoTitulo, { tamanho: 12, cor: "#D5F7EC" });
  // Nome comprido: a letra diminui até caber em três linhas, antes de cortar.
  doc.font("medium").fontSize(tamanho).fillColor(BRANCO);
  let doTitulo = tamanho;
  while (doTitulo > 22 && doc.fontSize(doTitulo).heightOfString(p.titulo, { width: larguraDoTitulo }) > doTitulo * 1.2 * 3) doTitulo -= 2;
  doc.fontSize(doTitulo);
  const alturaDoTitulo = Math.min(doc.heightOfString(p.titulo, { width: larguraDoTitulo }), doTitulo * 1.2 * 3);
  doc.text(p.titulo, M + 6, topo + 22, { width: larguraDoTitulo, height: doTitulo * 1.2 * 3, ellipsis: true });
  const meta = [periodoCurto(p.periodo.de, p.periodo.ate), p.empresas, ...(p.autor ? [p.autor] : []), `Gerado em ${dataEHora(p.geradoEm)}`];
  t(c, meta.join("   ·   "), M + 6, topo + 22 + alturaDoTitulo + 14, W - 2 * M - 12, { tamanho: 9, cor: "#D5F7EC" });

  const altura = emPe ? 112 : 84;
  const y = H - M - altura;
  const x = M + 6;
  const largura = W - 2 * M - 12;
  doc.save().fillOpacity(0.14).roundedRect(x, y, largura, altura, 10).fill(BRANCO).restore();
  doc.save().strokeOpacity(0.35).roundedRect(x, y, largura, altura, 10).lineWidth(0.8).stroke(BRANCO).restore();
  const kpi = (rotulo: string, texto: string | null, xk: number, yk: number, wk: number, tamanhoDoValor: number) => {
    t(c, rotulo, xk, yk, wk, { tamanho: 8, cor: "#C9F5E9" });
    t(c, texto ?? "—", xk, yk + 13, wk, { tamanho: tamanhoDoValor, fonte: "medium", cor: BRANCO });
  };
  const margem = p.margem === null ? null : pct(p.margem);
  if (emPe) {
    kpi("Resultado", p.resultado === null ? null : reais(p.resultado), x + 20, y + 16, largura - 40, 26);
    const w3 = (largura - 40) / 3;
    kpi("Entradas", p.entradas === null ? null : reais(p.entradas), x + 20, y + 66, w3, 13);
    kpi("Saídas", p.saidas === null ? null : reais(p.saidas), x + 20 + w3, y + 66, w3, 13);
    kpi("Margem", margem, x + 20 + 2 * w3, y + 66, w3, 13);
  } else {
    const colunas: [string, string | null][] = [["Resultado", p.resultado === null ? null : reais(p.resultado)], ["Entradas", p.entradas === null ? null : reais(p.entradas)], ["Saídas", p.saidas === null ? null : reais(p.saidas)], ["Margem", margem]];
    const wk = (largura - 40) / colunas.length;
    colunas.forEach(([rotulo, texto], i) => kpi(rotulo, texto, x + 20 + i * wk, y + 24, wk - 8, 22));
  }
}

// ---------------------------------------------------------------- o resumo

/** Uma lista com barras de progresso (nome, percentual, valor, barra), as linhas dividindo a altura. */
function desenharListaDePartes(c: Ctx, partes: readonly ParteDoFluxo[], x: number, y: number, w: number, h: number, cor: readonly string[]): void {
  if (partes.length === 0) {
    t(c, "Sem lançamentos no período.", x, y + 4, w, { cor: APAGADO });
    return;
  }
  const alturaDaLinha = Math.min(34, h / partes.length);
  partes.forEach((p, i) => {
    const yl = y + i * alturaDaLinha;
    t(c, p.nome, x, yl, w - 130, { tamanho: 8.5 });
    t(c, pct(p.percentual), x + w - 130, yl, 40, { tamanho: 7.5, cor: APAGADO, alinhar: "right" });
    t(c, reais(p.total), x + w - 86, yl - 1, 86, { tamanho: 9.5, fonte: "medium", alinhar: "right" });
    const larguraDaBarra = Math.max(0, Math.min(w, (w * Number(p.percentual)) / 100));
    c.doc.roundedRect(x, yl + 14, w, 3, 1.5).fill(TRILHA);
    if (larguraDaBarra > 0) c.doc.roundedRect(x, yl + 14, Math.max(3, larguraDaBarra), 3, 1.5).fill(p.especie === "outros" ? "#B7D6D1" : (cor[Math.min(i, cor.length - 1)] ?? VERDE));
  });
}

function desenharResumo(c: Ctx, p: PaginaDoResumo, rodape: string, numero: number, total: number): void {
  const subtitulo = `${periodoLongo(p.periodo.de, p.periodo.ate)}, ${PELA_BASE[p.base]}`;
  const { topo, fim } = moldura(c, "Resumo do período", subtitulo, rodape, numero, total);
  const { M, W, emPe } = c;
  const largura = W - 2 * M;
  const altura = emPe ? 126 : 84;
  caixa(c, M, topo, largura, altura);
  const negativo = p.resultado !== null && centavosDoDecimal(p.resultado) < 0n;
  const frase = p.margem === null || p.resultado === null
    ? ""
    : negativo ? `De cada R$ 100 que entram, faltam ${reaisDeCada100(p.margem)}.` : `De cada R$ 100 que entram, sobram ${reaisDeCada100(p.margem)}.`;
  const principal = p.resultado ?? p.entradas ?? p.saidas ?? "0.00";
  const rotuloPrincipal = p.resultado !== null ? "Resultado" : p.entradas !== null ? "Total de entradas" : "Total de saídas";
  t(c, rotuloPrincipal, M + 18, topo + 14, 200, { tamanho: 8, cor: APAGADO });
  t(c, reais(principal), M + 18, topo + 26, emPe ? largura - 36 : 250, { tamanho: 26, fonte: "medium", cor: negativo ? VENCIDO_ESCURO : TINTA });
  if (p.entradas !== null && p.saidas !== null) {
    if (emPe) {
      c.doc.moveTo(M + 18, topo + 76).lineTo(M + largura - 18, topo + 76).lineWidth(0.6).strokeColor(DIVISOR).stroke();
      const w3 = (largura - 36) / 3;
      [["Entradas", reais(p.entradas)], ["Saídas", reais(p.saidas)], ["Margem", p.margem === null ? "—" : pct(p.margem)]].forEach(([rotulo, v], i) => {
        t(c, rotulo ?? "", M + 18 + i * w3, topo + 86, w3, { tamanho: 8, cor: APAGADO });
        t(c, v ?? "", M + 18 + i * w3, topo + 99, w3, { tamanho: 13, fonte: "medium" });
      });
      if (frase) t(c, frase, M + 18, topo + 60, largura - 36, { tamanho: 8, cor: APAGADO });
    } else {
      // A frase fica ao lado do resultado (Figma 07P), em duas linhas.
      if (frase) {
        c.doc.font("medium").fontSize(26);
        const doValor = Math.min(250, c.doc.widthOfString(reais(principal)));
        const xFrase = M + 18 + doValor + 16;
        c.doc.font("regular").fontSize(8).fillColor(APAGADO).text(frase, xFrase, topo + 30, { width: Math.max(80, M + largura - 18 - 2 * 150 - 8 - xFrase), height: 36, ellipsis: true });
      }
      [["Entradas", p.entradas], ["Saídas", p.saidas]].forEach(([rotulo, v], i) => {
        const xk = M + largura - 18 - 2 * 150 + i * 150;
        t(c, rotulo ?? "", xk, topo + 18, 140, { tamanho: 8, cor: APAGADO });
        t(c, reais(v ?? "0"), xk, topo + 32, 140, { tamanho: 14, fonte: "medium" });
      });
    }
  }
  const yConteudo = topo + altura + 24;
  if (p.fluxo) {
    t(c, "De onde veio", M, yConteudo, 200, { tamanho: 9.5, fonte: "medium" });
    t(c, "Para onde foi", M + largura - 200, yConteudo, 200, { tamanho: 9.5, fonte: "medium", alinhar: "right" });
    desenharFluxo(c, p.fluxo, M, yConteudo + 24, largura, fim - yConteudo - 30, emPe ? 118 : 170);
  } else {
    t(c, "Por categoria", M, yConteudo, 300, { tamanho: 9.5, fonte: "medium" });
    desenharListaDePartes(c, p.partes, M, yConteudo + 26, largura, fim - yConteudo - 30, p.entradas !== null ? VERDES : AZUIS);
  }
}

// ---------------------------------------------------------------- entradas e saídas

function desenharLado(c: Ctx, p: PaginaDoLado, rodape: string, numero: number, total: number): void {
  const entradas = p.tipo === "entradas";
  const rotulo = rotuloDoAgrupamento(p.agrupamento, p.unidade);
  const { topo, fim } = moldura(
    c, entradas ? "Entradas" : "Saídas", `${quantosLancamentos(p.quantidade)} em ${p.quantidadeDePartes} ${p.quantidadeDePartes === 1 ? rotulo.singular : rotulo.plural}`, rodape, numero, total,
  );
  const { M, W, emPe } = c;
  const lacuna = 12;
  const largura = W - 2 * M;
  const meia = (largura - lacuna) / 2;
  const altura1 = emPe ? 112 : 112;
  const altura2 = emPe ? 150 : 0;
  const yBaixo = emPe ? topo + altura1 + altura2 + 2 * lacuna : topo + altura1 + lacuna;
  const alturaBaixo = fim - yBaixo;
  const cores = entradas ? VERDES : AZUIS;

  // -- o total e a divisão pelo estado
  caixa(c, M, topo, emPe ? largura : meia, altura1);
  const wt = (emPe ? largura : meia) - 36;
  t(c, entradas ? "Total de entradas" : "Total de saídas", M + 18, topo + 14, wt, { tamanho: 8, cor: APAGADO });
  t(c, reais(p.total), M + 18, topo + 26, wt, { tamanho: 22, fonte: "medium" });
  barraSegmentada(c, M + 18, topo + 58, wt, 7, [
    { v: valor(p.realizado), cor: cores[0] ?? VERDE }, { v: valor(p.aVencer), cor: cores[3] ?? VERDES[3]! }, { v: valor(p.vencido), cor: VENCIDO },
  ]);
  const w3 = wt / 3;
  pontoELegenda(c, M + 18, topo + 74, w3, cores[0] ?? VERDE, entradas ? "Recebido" : "Pago", p.realizado);
  pontoELegenda(c, M + 18 + w3, topo + 74, w3, cores[3] ?? VERDES[3]!, "A vencer", p.aVencer);
  pontoELegenda(c, M + 18 + 2 * w3, topo + 74, w3, VENCIDO, "Vencido", p.vencido);
  // O desconto e o imposto retido, em linha própria, só quando há: ficam fora do total.
  const fora = [["Desconto", p.desconto], ["Imposto retido", p.impostoRetido]].filter(([, v]) => v !== undefined && valor(v) > 0).map(([nome, v]) => `${nome}: ${reais(v!)}`);
  if (fora.length > 0) t(c, `${fora.join(" · ")} (fora do total)`, M + 18, topo + 98, wt, { tamanho: 7, cor: APAGADO });

  // -- o gráfico: por semana (entradas) ou o meio círculo (saídas)
  const xg = emPe ? M : M + meia + lacuna;
  const yg = emPe ? topo + altura1 + lacuna : topo;
  const wg = emPe ? largura : meia;
  const hg = emPe ? altura2 : altura1;
  caixa(c, xg, yg, wg, hg, { fundo: BRANCO, borda: DIVISOR });
  if (entradas) {
    t(c, p.serie?.janela === "mes" ? "Por mês" : "Por semana", xg + 18, yg + 12, wg - 36, { tamanho: 9.5, fonte: "medium" });
    if (p.serie) desenharColunas(c, p.serie.pontos.map((x) => ({ rotulo: x.rotulo, valor: x.entradas ?? "0.00" })), xg + 18, yg + 30, wg - 36, hg - 40);
  } else {
    const raio = Math.min(hg - 36, wg * 0.26);
    desenharMeioCirculo(c, p.anel, reais(p.total), "em saídas", xg + 18 + raio, yg + hg - 18, raio);
    const maior = p.anel[0];
    const xl = xg + 18 + 2 * raio + 24;
    if (maior && !emPe) {
      t(c, pct(maior.percentual), xl, yg + 22, wg - (xl - xg) - 18, { tamanho: 28, fonte: "medium" });
      t(c, `foi para ${maior.nome.toLowerCase()},`, xl, yg + 60, wg - (xl - xg) - 18, { tamanho: 8.5, cor: APAGADO });
      t(c, "o maior gasto do período.", xl, yg + 72, wg - (xl - xg) - 18, { tamanho: 8.5, cor: APAGADO });
    } else if (maior) {
      t(c, pct(maior.percentual), xl, yg + 30, wg - (xl - xg) - 18, { tamanho: 24, fonte: "medium" });
      t(c, `foi para ${maior.nome.toLowerCase()}`, xl, yg + 62, wg - (xl - xg) - 18, { tamanho: 8.5, cor: APAGADO });
      t(c, "o maior gasto do período.", xl, yg + 74, wg - (xl - xg) - 18, { tamanho: 8.5, cor: APAGADO });
    }
  }

  // -- por categoria e os maiores lançamentos
  const wb = emPe ? meia : meia;
  caixa(c, M, yBaixo, wb, alturaBaixo, { fundo: BRANCO, borda: DIVISOR });
  t(c, `Por ${rotulo.singular}`, M + 18, yBaixo + 14, wb - 36, { tamanho: 9.5, fonte: "medium" });
  desenharListaDePartes(c, p.partes, M + 18, yBaixo + 40, wb - 36, alturaBaixo - 52, cores);
  const xm = M + meia + lacuna;
  caixa(c, xm, yBaixo, meia, alturaBaixo, { fundo: BRANCO, borda: DIVISOR });
  t(c, entradas ? "Maiores entradas" : "Maiores saídas", xm + 18, yBaixo + 14, meia - 36, { tamanho: 9.5, fonte: "medium" });
  if (p.maiores.length === 0) {
    t(c, "Sem lançamentos para listar.", xm + 18, yBaixo + 42, meia - 36, { cor: APAGADO });
    return;
  }
  const alturaDaLinha = Math.min(40, (alturaBaixo - 52) / p.maiores.length);
  p.maiores.forEach((l, i) => {
    const yl = yBaixo + 40 + i * alturaDaLinha;
    t(c, String(i + 1), xm + 18, yl + 2, 12, { tamanho: 7.5, cor: APAGADO });
    t(c, l.favorecido ?? l.descricao, xm + 34, yl, meia - 34 - 100 - 18, { tamanho: 8.5, fonte: "medium" });
    t(c, `${l.favorecido ? `${l.descricao} · ` : ""}${diaMes(l.dia)}`, xm + 34, yl + 12, meia - 34 - 100 - 18, { tamanho: 7, cor: APAGADO });
    t(c, reais(l.valor), xm + meia - 18 - 100, yl + 2, 100, { tamanho: 9.5, fonte: "medium", alinhar: "right" });
  });
}

// ---------------------------------------------------------------- o que falta receber e pagar

/** "vence em 28 dez", "vence hoje" ou "venceu em 5 dez"; sem o vencimento (base que não o dá), só o estado. */
function textoDoVencimento(item: LadoPendente["itens"][number], hoje: string): { texto: string; vencido: boolean } {
  if (item.vencimento === null) return { texto: item.situacao === "vencida" ? "vencida" : "em aberto", vencido: item.situacao === "vencida" };
  if (item.vencimento === hoje) return { texto: "vence hoje", vencido: false };
  return item.vencimento > hoje ? { texto: `vence em ${diaMes(item.vencimento)}`, vencido: false } : { texto: `venceu em ${diaMes(item.vencimento)}`, vencido: true };
}

function desenharLadoPendente(c: Ctx, titulo: string, lado: LadoPendente, hoje: string, x: number, y: number, w: number, h: number, cores: readonly string[]): void {
  caixa(c, x, y, w, h, { fundo: BRANCO, borda: DIVISOR });
  // A seta ao lado do título (Figma 07P): para baixo no que entra, para cima no que sai.
  const paraCima = titulo === "A pagar";
  c.doc.roundedRect(x + 18, y + 11, 14, 14, 4).fill(paraCima ? "#E4F1F0" : "#DDF3EB");
  const [de, ate] = paraCima ? [y + 22, y + 14] : [y + 14, y + 22];
  c.doc.moveTo(x + 25, de).lineTo(x + 25, ate).moveTo(x + 22, ate + (paraCima ? 3 : -3)).lineTo(x + 25, ate).lineTo(x + 28, ate + (paraCima ? 3 : -3)).lineWidth(1).strokeColor(paraCima ? "#3F7F7C" : VERDE).stroke();
  t(c, titulo, x + 38, y + 14, w - 56, { tamanho: 8, cor: APAGADO });
  t(c, reais(lado.total), x + 18, y + 30, w - 36, { tamanho: 20, fonte: "medium" });
  barraSegmentada(c, x + 18, y + 56, w - 36, 6, [{ v: valor(lado.aVencer), cor: cores[3] ?? VERDES[3]! }, { v: valor(lado.vencido), cor: VENCIDO }]);
  const meio = (w - 36) / 2;
  pontoELegenda(c, x + 18, y + 70, meio, cores[3] ?? VERDES[3]!, "A vencer", lado.aVencer);
  pontoELegenda(c, x + 18 + meio, y + 70, meio, VENCIDO, "Vencido", lado.vencido);
  c.doc.moveTo(x + 18, y + 98).lineTo(x + w - 18, y + 98).lineWidth(0.6).strokeColor(DIVISOR).stroke();
  const alturaDaLinha = Math.min(34, (h - 106) / Math.max(1, lado.itens.length));
  lado.itens.forEach((item, i) => {
    const yl = y + 106 + i * alturaDaLinha;
    const { texto, vencido } = textoDoVencimento(item, hoje);
    t(c, item.favorecido ?? item.descricao, x + 18, yl, w - 36 - 100, { tamanho: 8.5, fonte: "medium" });
    t(c, `${item.favorecido ? `${item.descricao} · ` : ""}${texto}`, x + 18, yl + 12, w - 36 - 100, { tamanho: 7, cor: vencido ? VENCIDO_ESCURO : APAGADO });
    t(c, reais(item.valor), x + w - 18 - 100, yl + 2, 100, { tamanho: 9.5, fonte: "medium", alinhar: "right" });
  });
}

function desenharPendencias(c: Ctx, p: PaginaDasPendencias, rodape: string, numero: number, total: number): void {
  const { topo, fim } = moldura(c, "O que falta receber e pagar", `Situação em ${Number(p.hoje.slice(8, 10))} de ${MESES_POR_EXTENSO[numMes(p.hoje)]} de ${p.hoje.slice(0, 4)}`, rodape, numero, total);
  const { M, W, emPe } = c;
  const lacuna = 12;
  const largura = W - 2 * M;
  const meia = (largura - lacuna) / 2;
  const alturaDoFechamento = p.fechamento ? (emPe ? 190 : 84) : 0;
  const alturaDosLados = fim - topo - (p.fechamento ? alturaDoFechamento + lacuna : 0);
  const aReceber = p.aReceber;
  const aPagar = p.aPagar;
  if (aReceber && aPagar) {
    desenharLadoPendente(c, "A receber", aReceber, p.hoje, M, topo, meia, alturaDosLados, VERDES);
    desenharLadoPendente(c, "A pagar", aPagar, p.hoje, M + meia + lacuna, topo, meia, alturaDosLados, AZUIS);
  } else if (aReceber) desenharLadoPendente(c, "A receber", aReceber, p.hoje, M, topo, largura, alturaDosLados, VERDES);
  else if (aPagar) desenharLadoPendente(c, "A pagar", aPagar, p.hoje, M, topo, largura, alturaDosLados, AZUIS);

  const f = p.fechamento;
  if (!f) return;
  const y = topo + alturaDosLados + lacuna;
  caixa(c, M, y, largura, alturaDoFechamento);
  const linhas: [string, string, string][] = [
    ["Já realizado", f.jaRealizado, centavosDoDecimal(f.jaRealizado) < 0n ? VENCIDO_ESCURO : TINTA],
    ["+ A receber", f.aReceber, TINTA],
    ["– A pagar", f.aPagar, TINTA],
    ["Resultado previsto", f.previsto, centavosDoDecimal(f.previsto) < 0n ? VENCIDO_ESCURO : VERDE],
  ];
  if (emPe) {
    t(c, "Como o período deve fechar", M + 18, y + 14, largura - 36, { tamanho: 9.5, fonte: "medium" });
    const maximo = Math.max(...linhas.map(([, v]) => Math.abs(valor(v))), 1);
    linhas.forEach(([rotulo, v, cor], i) => {
      const yl = y + 40 + i * 36;
      t(c, rotulo, M + 18, yl + 2, 110, { tamanho: 8.5 });
      const barra = Math.max(4, (Math.abs(valor(v)) / maximo) * (largura - 36 - 110 - 130));
      c.doc.roundedRect(M + 18 + 110, yl + 4, barra, 7, 3.5).fill(i === 0 ? (valor(v) < 0 ? VENCIDO : VERDES[2]!) : i === 1 ? VERDES[2]! : i === 2 ? AZUIS[2]! : VERDE);
      t(c, i === 1 ? `+ ${reais(v)}` : i === 2 ? `– ${reais(v)}` : reais(v), M + largura - 18 - 120, yl, 120, { tamanho: 11, fonte: "medium", alinhar: "right", cor });
    });
  } else {
    const wk = (largura - 36) / 4;
    linhas.forEach(([rotulo, v, cor], i) => {
      t(c, rotulo, M + 18 + i * wk, y + 22, wk - 8, { tamanho: 8, cor: APAGADO });
      t(c, reais(v), M + 18 + i * wk, y + 38, wk - 8, { tamanho: 16, fonte: "medium", cor });
    });
  }
}

// ---------------------------------------------------------------- lançamentos

const ROTULO_DA_SITUACAO = {
  entrada: { aberta: "A receber", vencida: "Vencido", realizada: "Recebido" },
  saida: { aberta: "A pagar", vencida: "Vencido", realizada: "Pago" },
} as const;

function desenharLancamentos(c: Ctx, p: PaginaDosLancamentos, subtitulo: string, rodape: string, numero: number, total: number, linhasPorPagina: number): void {
  const { topo, fim } = moldura(c, "Lançamentos", subtitulo, rodape, numero, total);
  const { M, W, emPe } = c;
  const largura = W - 2 * M;
  const colunas = emPe
    ? [["Data", 0.1, "left"], ["Lançamento", 0.34, "left"], ["Categoria e empresa", 0.27, "left"], ["Situação", 0.14, "left"], ["Valor", 0.15, "right"]] as const
    : [["Data", 0.07, "left"], ["Lançamento", 0.3, "left"], ["Categoria", 0.2, "left"], ["Empresa", 0.12, "left"], ["Situação", 0.13, "left"], ["Valor", 0.18, "right"]] as const;
  const xs: number[] = [];
  let acumulado = M + 8;
  for (const [, fracao] of colunas) {
    xs.push(acumulado);
    acumulado += (largura - 16) * fracao;
  }
  const larguraDaColuna = (i: number): number => (largura - 16) * (colunas[i]?.[1] ?? 0) - 6;
  c.doc.roundedRect(M, topo, largura, 20, 5).fill(FUNDO);
  colunas.forEach(([nome, , alinhar], i) => t(c, nome, xs[i] ?? M, topo + 7, larguraDaColuna(i), { tamanho: 7, cor: APAGADO, alinhar }));
  if (p.linhas.length === 0) t(c, "Sem lançamentos no período.", M + 8, topo + 34, largura - 16, { cor: APAGADO });
  const alturaDaLinha = Math.min(emPe ? 30 : 30, (fim - topo - 28) / Math.max(linhasPorPagina, 1));
  p.linhas.forEach((l: LancamentoDoCompleto, i) => {
    const yl = topo + 26 + i * alturaDaLinha;
    const cor = l.situacao === "vencida" ? VENCIDO_ESCURO : TINTA;
    const sinal = l.tipo === "saida" ? "– " : "";
    const celulas = emPe
      ? [diaMes(l.dia), l.descricao, `${l.categoria ?? "Sem categoria"} · ${NOME_CURTO_DA_EMPRESA[l.empresa]}`, ROTULO_DA_SITUACAO[l.tipo][l.situacao], `${sinal}${reais(l.valor)}`]
      : [diaMes(l.dia), l.descricao, l.categoria ?? "Sem categoria", NOME_CURTO_DA_EMPRESA[l.empresa], ROTULO_DA_SITUACAO[l.tipo][l.situacao], `${sinal}${reais(l.valor)}`];
    celulas.forEach((texto, k) => {
      const ehSituacao = texto === ROTULO_DA_SITUACAO[l.tipo][l.situacao];
      t(c, texto, xs[k] ?? M, yl + (alturaDaLinha - 9) / 2 - 1, larguraDaColuna(k), {
        tamanho: 8, alinhar: colunas[k]?.[2] ?? "left", fonte: k === 1 || k === celulas.length - 1 ? "medium" : "regular", cor: ehSituacao ? cor : k === 0 ? APAGADO : TINTA,
      });
    });
    c.doc.moveTo(M, yl + alturaDaLinha).lineTo(M + largura, yl + alturaDaLinha).lineWidth(0.4).strokeColor(DIVISOR).stroke();
  });
  if (p.aviso) t(c, p.aviso, M, fim - 10, largura, { tamanho: 7.5, cor: APAGADO });
}

// ---------------------------------------------------------------- o documento

/**
 * O PDF do relatório (PLU-360, Entrega 7): as páginas do relatório completo (`RelatorioCompleto`), desenhadas em dois formatos,
 * Apresentação (A4 deitado, 07P) e A4 em pé (07Q): capa, resumo com o fluxo "de onde veio, para onde foi", entradas e saídas
 * com os gráficos, o que falta receber e pagar, e os lançamentos. Os gráficos são desenhados à mão no pdfkit (vetor), com a
 * mesma fonte dos outros PDFs. Gerado em memória, sem gravar em disco.
 */
@Injectable()
export class RelatorioPdf {
  render(completo: RelatorioCompleto): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const emPe = completo.pagina === "a4";
      const doc = new PDFDocument({
        size: "A4",
        layout: emPe ? "portrait" : "landscape",
        margin: 0,
        autoFirstPage: false,
        info: { Title: completo.nome, Author: "Plugga OS", Subject: "Relatório do Financeiro" },
      });
      const partes: Buffer[] = [];
      doc.on("data", (parte: Buffer) => partes.push(parte));
      doc.on("error", reject);
      doc.on("end", () => resolve(Buffer.concat(partes)));
      try {
        doc.registerFont("regular", path.join(FONTES, "GeneralSans-Regular.ttf"));
        doc.registerFont("medium", path.join(FONTES, "GeneralSans-Medium.ttf"));
        const capa = completo.paginas.find((p): p is PaginaDaCapa => p.tipo === "capa");
        const modelo = capa ? capa.subtitulo : "";
        const rodape = `${completo.nome} · ${capa?.empresas ?? ""}`;
        const linhasPorPagina = LINHAS_DOS_LANCAMENTOS_POR_PAGINA[completo.pagina];
        const total = completo.paginas.length;
        completo.paginas.forEach((pagina, i) => {
          doc.addPage();
          const c: Ctx = { doc, W: doc.page.width, H: doc.page.height, M: emPe ? 36 : 40, emPe };
          const numero = i + 1;
          switch (pagina.tipo) {
            case "capa": desenharCapa(c, pagina); break;
            case "resumo": desenharResumo(c, pagina, rodape, numero, total); break;
            case "entradas":
            case "saidas": desenharLado(c, pagina, rodape, numero, total); break;
            case "pendencias": desenharPendencias(c, pagina, rodape, numero, total); break;
            case "lancamentos": {
              const subtitulo = pagina.total === 0 ? modelo : `${quantosLancamentos(pagina.total)}, do mais recente ao mais antigo${pagina.de > 0 ? ` · ${pagina.de} a ${pagina.ate}` : ""}`;
              desenharLancamentos(c, pagina, subtitulo, rodape, numero, total, linhasPorPagina);
              break;
            }
          }
        });
        doc.end();
      } catch (erro) {
        reject(erro);
      }
    });
  }
}
