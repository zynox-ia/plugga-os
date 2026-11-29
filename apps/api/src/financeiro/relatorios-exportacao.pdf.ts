import path from "node:path";

import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { rotulosDosAgrupamentosDoRelatorio, type CompanyKey, type LadoDoResultado, type ResultadoDoRelatorio } from "@plugga/shared";
import PDFDocument from "pdfkit";

import { baseNaCapa, dataBr, empresasPorExtenso, nomeDoModelo, periodoPorExtenso, reais } from "./relatorios-exportacao.rules";
import { percentualDe } from "./relatorios.rules";

// A paleta do Plugga OS: o azul das entradas, o vermelho das saídas e os neutros do design system.
const TINTA = "#0F294A";
const APAGADO = "#64748B";
const DIVISOR = "#DBE4ED";
const FUNDO = "#F1F5F9";
const ENTRADAS = "#004DA8";
const SAIDAS = "#B42332";

const ESQUERDA = 46;
const LARGURA = 503.28;
const TOPO = 56;
const RODAPE = 56;
const ALTURA_DA_LINHA = 17;
const FONTES = path.join(__dirname, "../lead-propostas/assets/fonts");

/** As colunas da tabela de um lado: o nome ocupa o que sobra. */
const COLUNA_QUANTIDADE = 56;
const COLUNA_TOTAL = 96;
const COLUNA_PERCENTUAL = 50;
const COLUNA_NOME = LARGURA - COLUNA_QUANTIDADE - COLUNA_TOTAL - COLUNA_PERCENTUAL;

export type DadosDoPdfDoRelatorio = {
  /** O nome do relatório salvo (ou o do modelo, quando ainda não foi salvo). */
  nome: string;
  empresas: readonly CompanyKey[];
  resultado: ResultadoDoRelatorio;
  geradoEm: Date;
};

const dataEHora = (instante: Date): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instante);

const quantosLancamentos = (n: number): string => (n === 1 ? "1 lançamento" : `${n} lançamentos`);
const percentual = (parte: string, total: string): string => `${percentualDe(new Prisma.Decimal(parte), new Prisma.Decimal(total)).replace(".", ",")}%`;

/**
 * O PDF do relatório (PLU-360, R5): o resumo, em A4 — a capa compacta (nome, modelo, período, empresas, base), os totais
 * de Entradas, Saídas e Resultado e, por lado, a árvore de grupos e categorias com o total e o percentual de cada um.
 * Os lançamentos linha a linha ficam no Excel e no CSV. Gerado em memória, sem gravar em disco.
 */
@Injectable()
export class RelatorioPdf {
  render({ nome, empresas, resultado, geradoEm }: DadosDoPdfDoRelatorio): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: "A4",
        margins: { left: ESQUERDA, right: ESQUERDA, top: TOPO, bottom: RODAPE },
        bufferPages: true,
        info: { Title: nome, Author: "Plugga OS", Subject: nomeDoModelo(resultado.modelo) },
      });
      const partes: Buffer[] = [];
      doc.on("data", (parte: Buffer) => partes.push(parte));
      doc.on("error", reject);
      doc.on("end", () => resolve(Buffer.concat(partes)));
      try {
        doc.registerFont("regular", path.join(FONTES, "GeneralSans-Regular.ttf"));
        doc.registerFont("medium", path.join(FONTES, "GeneralSans-Medium.ttf"));

        const fim = () => doc.page.height - RODAPE;
        /** Escreve numa linha só, na posição dada, e deixa o cursor onde estava: quem chama é que desce. */
        const texto = (valor: string, x: number, y: number, largura: number, opcoes: { tamanho?: number; cor?: string; fonte?: string; alinhar?: "left" | "right" } = {}) => {
          doc.font(opcoes.fonte ?? "regular").fontSize(opcoes.tamanho ?? 9).fillColor(opcoes.cor ?? TINTA).text(valor, x, y, { width: largura, align: opcoes.alinhar ?? "left", lineBreak: false, ellipsis: true });
          doc.y = y;
        };

        // ------------------------------------------------ a capa compacta
        texto("PLUGGA OS · FINANCEIRO · RELATÓRIOS", ESQUERDA, TOPO, LARGURA, { tamanho: 7.5, cor: APAGADO });
        doc.font("medium").fontSize(18).fillColor(TINTA).text(nome, ESQUERDA, TOPO + 16, { width: LARGURA });
        texto(nomeDoModelo(resultado.modelo), ESQUERDA, doc.y + 2, LARGURA, { tamanho: 10, cor: APAGADO });
        doc.y += 28;

        const ficha: [string, string][] = [
          ["Período", periodoPorExtenso(resultado.periodo)],
          ["Empresas", empresasPorExtenso(empresas)],
          ["Base", baseNaCapa(resultado.base)],
          ["Agrupado por", rotulosDosAgrupamentosDoRelatorio[resultado.agrupamento]],
        ];
        if (resultado.saidasPeloVencimento) ficha.push(["Saídas", "pelo vencimento (a saída não tem competência)"]);
        for (const [rotulo, valor] of ficha) {
          const y = doc.y;
          texto(rotulo.toUpperCase(), ESQUERDA, y + 1.5, 90, { tamanho: 7, cor: APAGADO });
          texto(valor, ESQUERDA + 90, y, LARGURA - 90, { tamanho: 9.5 });
          doc.y = y + 15;
        }
        doc.y += 10;

        // ------------------------------------------------ os totais
        const caixas: { rotulo: string; valor: string; cor: string; detalhe: string }[] = [];
        if (resultado.entradas) caixas.push({ rotulo: "Entradas", valor: reais(resultado.entradas.total), cor: ENTRADAS, detalhe: quantosLancamentos(resultado.entradas.quantidade) });
        if (resultado.saidas) caixas.push({ rotulo: "Saídas", valor: reais(resultado.saidas.total), cor: SAIDAS, detalhe: quantosLancamentos(resultado.saidas.quantidade) });
        if (resultado.saldo !== null) {
          caixas.push({ rotulo: "Resultado", valor: reais(resultado.saldo), cor: new Prisma.Decimal(resultado.saldo).isNegative() ? SAIDAS : ENTRADAS, detalhe: "Entradas menos saídas" });
        }
        const larguraDaCaixa = (LARGURA - (caixas.length - 1) * 10) / Math.max(1, caixas.length);
        const topoDasCaixas = doc.y;
        caixas.forEach((caixa, i) => {
          const x = ESQUERDA + i * (larguraDaCaixa + 10);
          doc.roundedRect(x, topoDasCaixas, larguraDaCaixa, 52, 6).fill(FUNDO);
          texto(caixa.rotulo.toUpperCase(), x + 10, topoDasCaixas + 9, larguraDaCaixa - 20, { tamanho: 7, cor: APAGADO });
          texto(caixa.valor, x + 10, topoDasCaixas + 21, larguraDaCaixa - 20, { tamanho: 14, cor: caixa.cor, fonte: "medium" });
          texto(caixa.detalhe, x + 10, topoDasCaixas + 39, larguraDaCaixa - 20, { tamanho: 7.5, cor: APAGADO });
        });
        doc.y = topoDasCaixas + 52 + 10;

        // ------------------------------------------------ os lados
        const cabecalhoDaTabela = (cor: string, titulo: string) => {
          texto(titulo, ESQUERDA, doc.y, LARGURA, { tamanho: 12, cor, fonte: "medium" });
          doc.y += 18;
          const y = doc.y;
          texto("GRUPO E CATEGORIA", ESQUERDA, y, COLUNA_NOME, { tamanho: 7, cor: APAGADO });
          texto("LANÇAMENTOS", ESQUERDA + COLUNA_NOME, y, COLUNA_QUANTIDADE, { tamanho: 7, cor: APAGADO, alinhar: "right" });
          texto("TOTAL", ESQUERDA + COLUNA_NOME + COLUNA_QUANTIDADE, y, COLUNA_TOTAL, { tamanho: 7, cor: APAGADO, alinhar: "right" });
          texto("%", ESQUERDA + COLUNA_NOME + COLUNA_QUANTIDADE + COLUNA_TOTAL, y, COLUNA_PERCENTUAL, { tamanho: 7, cor: APAGADO, alinhar: "right" });
          doc.moveTo(ESQUERDA, y + 11).lineTo(ESQUERDA + LARGURA, y + 11).lineWidth(0.6).strokeColor(DIVISOR).stroke();
          doc.y = y + 15;
        };
        const linha = (rotulo: string, quantidade: number, total: string, ladoTotal: string, opcoes: { grupo: boolean; cor: string }) => {
          if (doc.y + ALTURA_DA_LINHA > fim()) {
            doc.addPage();
            doc.y = TOPO;
          }
          const y = doc.y;
          if (opcoes.grupo) doc.rect(ESQUERDA, y - 3, LARGURA, ALTURA_DA_LINHA).fill(FUNDO);
          const fonte = opcoes.grupo ? "medium" : "regular";
          const recuo = opcoes.grupo ? 6 : 18;
          texto(rotulo, ESQUERDA + recuo, y, COLUNA_NOME - recuo - 6, { fonte });
          texto(String(quantidade), ESQUERDA + COLUNA_NOME, y, COLUNA_QUANTIDADE, { fonte, alinhar: "right", cor: opcoes.grupo ? TINTA : APAGADO });
          texto(reais(total), ESQUERDA + COLUNA_NOME + COLUNA_QUANTIDADE, y, COLUNA_TOTAL, { fonte, alinhar: "right", cor: opcoes.grupo ? opcoes.cor : TINTA });
          texto(percentual(total, ladoTotal), ESQUERDA + COLUNA_NOME + COLUNA_QUANTIDADE + COLUNA_TOTAL, y, COLUNA_PERCENTUAL, { fonte, alinhar: "right", cor: APAGADO });
          doc.y = y + ALTURA_DA_LINHA;
        };
        const lado = (titulo: string, dados: LadoDoResultado, cor: string) => {
          if (doc.y + 70 > fim()) {
            doc.addPage();
            doc.y = TOPO;
          }
          cabecalhoDaTabela(cor, `${titulo} · ${reais(dados.total)} · ${quantosLancamentos(dados.quantidade)}`);
          if (dados.grupos.length === 0) {
            texto("Sem lançamentos no período.", ESQUERDA + 6, doc.y, LARGURA, { cor: APAGADO });
            doc.y += ALTURA_DA_LINHA;
          }
          for (const grupo of dados.grupos) {
            linha(grupo.codigo ? `${grupo.codigo} ${grupo.nome}` : grupo.nome, grupo.quantidade, grupo.total, dados.total, { grupo: true, cor });
            for (const categoria of grupo.linhas) {
              linha(categoria.codigo ? `${categoria.codigo} ${categoria.nome}` : categoria.nome, categoria.quantidade, categoria.total, dados.total, { grupo: false, cor });
            }
          }
          doc.y += 12;
        };
        if (resultado.entradas) lado("Entradas", resultado.entradas, ENTRADAS);
        if (resultado.saidas) lado("Saídas", resultado.saidas, SAIDAS);

        // ------------------------------------------------ o rodapé, em todas as páginas
        const { start, count } = doc.bufferedPageRange();
        for (let i = start; i < start + count; i += 1) {
          doc.switchToPage(i);
          doc.page.margins.bottom = 0;
          const y = doc.page.height - 36;
          texto(`Plugga OS · Financeiro · gerado em ${dataEHora(geradoEm)} · valores de ${dataBr(resultado.hoje)}`, ESQUERDA, y, LARGURA - 90, { tamanho: 7.5, cor: APAGADO });
          texto(`Página ${i - start + 1} de ${count}`, ESQUERDA + LARGURA - 90, y, 90, { tamanho: 7.5, cor: APAGADO, alinhar: "right" });
        }
        doc.end();
      } catch (erro) {
        reject(erro);
      }
    });
  }
}
