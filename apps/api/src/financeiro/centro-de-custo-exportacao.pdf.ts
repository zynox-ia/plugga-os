import path from "node:path";

import { Injectable } from "@nestjs/common";
import PDFDocument from "pdfkit";

import type { TabelaExportada } from "./centro-de-custo-exportacao.rules";

// A mesma paleta e a mesma fonte do PDF dos Relatórios (`relatorios-exportacao.pdf.ts`), num layout sóbrio: título, contexto e tabela.
const TINTA = "#0F294A";
const APAGADO = "#64748B";
const DIVISOR = "#DBE4ED";
const FUNDO = "#F1F5F9";

const MARGEM = 40;
const TOPO = 48;
const RODAPE = 52;
const ALTURA_DA_LINHA = 18;
const FONTES = path.join(__dirname, "../lead-propostas/assets/fonts");

const dataEHora = (instante: Date): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instante);

/**
 * O PDF da exportação do Centro de custo: A4 deitado, o título, o contexto (projeto, empresa, quantos), a tabela com o cabeçalho
 * repetido em cada página, a linha de totais e o rodapé com a data e a página. Gerado em memória, sem gravar em disco.
 */
@Injectable()
export class CentroDeCustoPdf {
  render(tabela: TabelaExportada, geradoEm: Date): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        layout: "landscape",
        margins: { left: MARGEM, right: MARGEM, top: TOPO, bottom: RODAPE },
        bufferPages: true,
        info: { Title: tabela.titulo, Author: "Plugga OS", Subject: "Centro de custo" },
      });
      const partes: Buffer[] = [];
      doc.on("data", (parte: Buffer) => partes.push(parte));
      doc.on("error", reject);
      doc.on("end", () => resolve(Buffer.concat(partes)));
      try {
        doc.registerFont("regular", path.join(FONTES, "GeneralSans-Regular.ttf"));
        doc.registerFont("medium", path.join(FONTES, "GeneralSans-Medium.ttf"));

        const largura = doc.page.width - 2 * MARGEM;
        const fim = () => doc.page.height - RODAPE;
        /** Escreve numa linha só, na posição dada, e deixa o cursor onde estava: quem chama é que desce. */
        const texto = (valor: string, x: number, y: number, larguraDoTexto: number, opcoes: { tamanho?: number; cor?: string; fonte?: string; alinhar?: "left" | "right" } = {}) => {
          doc.font(opcoes.fonte ?? "regular").fontSize(opcoes.tamanho ?? 9).fillColor(opcoes.cor ?? TINTA).text(valor, x, y, { width: larguraDoTexto, align: opcoes.alinhar ?? "left", lineBreak: false, ellipsis: true });
          doc.y = y;
        };

        // As colunas: cada uma toma a fatia do seu peso, com um respiro entre elas.
        const pesoTotal = tabela.colunasDoPdf.reduce((soma, c) => soma + c.peso, 0);
        const respiro = 8;
        const util = largura - respiro * (tabela.colunasDoPdf.length - 1);
        let esquerda = MARGEM;
        const colunas = tabela.colunasDoPdf.map((c) => {
          const larguraDaColuna = (util * c.peso) / pesoTotal;
          const coluna = { ...c, x: esquerda, largura: larguraDaColuna };
          esquerda += larguraDaColuna + respiro;
          return coluna;
        });

        // ------------------------------------------------ o título e o contexto
        texto("PLUGGA OS · FINANCEIRO · CENTRO DE CUSTO", MARGEM, TOPO, largura, { tamanho: 7.5, cor: APAGADO });
        doc.font("medium").fontSize(17).fillColor(TINTA).text(tabela.titulo, MARGEM, TOPO + 16, { width: largura });
        doc.y += 10;
        for (const [rotulo, valor] of tabela.contexto) {
          const y = doc.y;
          texto(rotulo.toUpperCase(), MARGEM, y + 1.5, 90, { tamanho: 7, cor: APAGADO });
          texto(valor, MARGEM + 90, y, largura - 90, { tamanho: 9.5 });
          doc.y = y + 15;
        }
        doc.y += 10;

        // ------------------------------------------------ a tabela
        const cabecalho = () => {
          const y = doc.y;
          for (const c of colunas) texto(c.titulo, c.x, y, c.largura, { tamanho: 7, cor: APAGADO, alinhar: c.alinhar ?? "left" });
          doc.moveTo(MARGEM, y + 12).lineTo(MARGEM + largura, y + 12).lineWidth(0.6).strokeColor(DIVISOR).stroke();
          doc.y = y + 17;
        };
        const linha = (celulas: readonly string[], destaque: boolean) => {
          doc.font(destaque ? "medium" : "regular").fontSize(9);
          // O texto longo quebra dentro da coluna e a linha cresce com ele: nada é cortado nem fica sobre a linha seguinte.
          const extra = Math.max(0, ...colunas.map((c, i) => doc.heightOfString(celulas[i] ?? "", { width: c.largura }) - doc.currentLineHeight(true)));
          const altura = ALTURA_DA_LINHA + extra;
          if (doc.y + altura > fim()) {
            doc.addPage();
            doc.y = TOPO;
            cabecalho();
          }
          const y = doc.y;
          if (destaque) doc.rect(MARGEM, y - 3.5, largura, altura).fill(FUNDO);
          colunas.forEach((c, i) => {
            doc.font(destaque ? "medium" : "regular").fontSize(9).fillColor(TINTA).text(celulas[i] ?? "", c.x, y, { width: c.largura, align: c.alinhar ?? "left" });
          });
          doc.y = y + altura;
          if (!destaque) doc.moveTo(MARGEM, y + altura - 4).lineTo(MARGEM + largura, y + altura - 4).lineWidth(0.3).strokeColor(DIVISOR).stroke();
        };

        cabecalho();
        for (const celulas of tabela.linhasDoPdf) linha(celulas, false);
        if (tabela.totalDoPdf) {
          doc.y += 4;
          linha(tabela.totalDoPdf, true);
        }

        // ------------------------------------------------ o rodapé, em todas as páginas
        const { start, count } = doc.bufferedPageRange();
        for (let i = start; i < start + count; i += 1) {
          doc.switchToPage(i);
          doc.page.margins.bottom = 0;
          const y = doc.page.height - 34;
          texto(`Plugga OS · Financeiro · gerado em ${dataEHora(geradoEm)}`, MARGEM, y, largura - 90, { tamanho: 7.5, cor: APAGADO });
          texto(`Página ${i - start + 1} de ${count}`, MARGEM + largura - 90, y, 90, { tamanho: 7.5, cor: APAGADO, alinhar: "right" });
        }
        doc.end();
      } catch (erro) {
        reject(erro);
      }
    });
  }
}
