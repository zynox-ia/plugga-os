import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NotaFiscal } from "@plugga/shared";

import {
  acoesDaNota,
  avisoDoDownload,
  comFiltros,
  comOrdem,
  consultaDaTela,
  foraDoZip,
  fraseDoMes,
  hrefDaTela,
  intervaloDoMes,
  lerFiltrosDaTela,
  opcoesDeMes,
  podeAnexar,
  podeVincular,
  resumoDoLado,
  rotuloDoMes,
  semFiltros,
  somaDaSelecao,
  statusDoLancamentoDaNota,
  tamanhoDaPagina,
  telaDoPedido,
  temFiltroNaTela,
  textoDaSelecao,
  textoMostrando,
  tituloDaLista,
  totalDePaginas,
} from "../app/lib/notas-fiscais-tela.ts";

const HOJE = "2026-12-21";
const f = (p: Record<string, string> = {}) => lerFiltrosDaTela(p);

type Lancamento = NonNullable<NotaFiscal["lancamento"]>;
const lancamento = (etapa: Lancamento["etapa"], cancelado = false): Lancamento => ({ id: "l", codigo: "CR-0016", descricao: "", valor: "1.00", vencimento: HOJE, etapa, cancelado, categoria: null });
const nota = (extra: Partial<NotaFiscal> = {}): NotaFiscal => ({
  id: "n", tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: "1042", serie: null, chaveDeAcesso: null, emitidaEm: HOJE, valor: "4280.00",
  contraparte: { id: "c", nome: "Cliente", papel: "cliente", cidade: null, uf: null }, lancamento: null, arquivo: null, estado: "viva",
  registrada: { em: "2026-12-21T12:00:00.000Z", por: null }, cancelada: null, pode: { corrigir: true, cancelar: true, excluir: true }, ...extra,
});

describe("o estado da tela no endereço (Notas fiscais)", () => {
  it("sem parâmetros: Emitidas, Lista, mês de hoje, Todas, ordem de emissão da mais recente e página 1", () => {
    assert.deepEqual(f(), { lado: "entrada", visao: "lista", situacao: "todas", ordem: "emissao", direcao: "desc", pagina: 1 });
  });

  it("lê o lado (inclusive o link antigo ?lado=saidas), a visão, a empresa, o mês, a situação, a busca, a ordem e a página", () => {
    const e = f({ lado: "recebidas", visao: "cards", empresa: "waze", mes: "2026-11", situacao: "sem_arquivo", busca: "  1042 ", ordem: "valor", dir: "asc", pagina: "3" });
    assert.deepEqual(e, { lado: "saida", visao: "cards", empresa: "waze", mes: "2026-11", situacao: "sem_arquivo", busca: "1042", ordem: "valor", direcao: "asc", pagina: 3 });
    assert.equal(f({ lado: "saidas" }).lado, "saida");
    assert.equal(f({ lado: "emitidas" }).lado, "entrada");
  });

  it("valor desconhecido cai no padrão, sem derrubar o resto", () => {
    const e = f({ visao: "tabela", empresa: "outra", mes: "2026-13", situacao: "x", ordem: "nome", dir: "meio", pagina: "-4" });
    assert.deepEqual(e, { lado: "entrada", visao: "lista", situacao: "todas", ordem: "emissao", direcao: "desc", pagina: 1 });
    assert.equal(f({ mes: "todos" }).mes, "todos");
    assert.equal(f({ pagina: "abc" }).pagina, 1);
  });

  it("a ordem por outra coluna começa do menor ao maior; a de emissão, da mais recente", () => {
    assert.equal(f({ ordem: "numero" }).direcao, "asc");
    assert.equal(f({ ordem: "emissao" }).direcao, "desc");
  });

  it("o endereço omite o padrão e volta ao mesmo estado", () => {
    assert.equal(hrefDaTela(f()), "/financeiro/notas-fiscais");
    const e = f({ lado: "recebidas", visao: "cards", empresa: "plugga", mes: "todos", situacao: "canceladas", busca: "Hotel", ordem: "valor", dir: "desc", pagina: "2" });
    const href = hrefDaTela(e);
    assert.equal(href, "/financeiro/notas-fiscais?lado=recebidas&visao=cards&empresa=plugga&mes=todos&situacao=canceladas&busca=Hotel&ordem=valor&dir=desc&pagina=2");
    assert.deepEqual(f(Object.fromEntries(new URL(href, "http://x").searchParams)), e);
  });

  it("mudar um filtro volta à página 1 e tira o que ficou vazio", () => {
    const e = comFiltros(f({ pagina: "4", empresa: "plugga", mes: "2026-10" }), { empresa: undefined, mes: undefined, situacao: "sem_lancamento" });
    assert.deepEqual(e, { lado: "entrada", visao: "lista", situacao: "sem_lancamento", ordem: "emissao", direcao: "desc", pagina: 1 });
    assert.equal(temFiltroNaTela(e), true);
    assert.equal(temFiltroNaTela(f({ mes: "2026-10", visao: "cards" })), false);
    assert.deepEqual(semFiltros(f({ busca: "x", empresa: "waze", situacao: "canceladas", mes: "2026-10", pagina: "3" })), { lado: "entrada", visao: "lista", mes: "2026-10", situacao: "todas", ordem: "emissao", direcao: "desc", pagina: 1 });
  });

  it("clicar no cabeçalho: do menor ao maior, depois invertido, depois a ordem de sempre", () => {
    const um = comOrdem(f({ pagina: "3" }), "valor");
    assert.deepEqual([um.ordem, um.direcao, um.pagina], ["valor", "asc", 1]);
    const dois = comOrdem(um, "valor");
    assert.deepEqual([dois.ordem, dois.direcao], ["valor", "desc"]);
    const tres = comOrdem(dois, "valor");
    assert.deepEqual([tres.ordem, tres.direcao], ["emissao", "desc"]);
    // Emissão já é a ordem de sempre (da mais recente): o primeiro clique a inverte, o seguinte a devolve.
    const emissao = comOrdem(f(), "emissao");
    assert.deepEqual([emissao.ordem, emissao.direcao], ["emissao", "asc"]);
    const volta = comOrdem(emissao, "emissao");
    assert.deepEqual([volta.ordem, volta.direcao], ["emissao", "desc"]);
    // Vindo de outra coluna, Emissão entra na ordem de sempre.
    assert.deepEqual([comOrdem(um, "emissao").ordem, comOrdem(um, "emissao").direcao], ["emissao", "desc"]);
  });
});

describe("a consulta à API", () => {
  it("o lado, o mês inteiro, a ordem e o limite vão sempre; o resto só quando há filtro", () => {
    assert.deepEqual(consultaDaTela(f(), HOJE, 8), { lado: "entrada", limite: "8", de: "2026-12-01", ate: "2026-12-31", ordenar: "emissao", ordem: "desc" });
  });

  it("empresa, situação, busca, ordem e página viram parâmetros; a página 3 de 6 por vez desloca 12", () => {
    const c = consultaDaTela(f({ lado: "recebidas", empresa: "waze", mes: "2026-02", situacao: "sem_lancamento", busca: "Hotel", ordem: "numero", dir: "asc", pagina: "3" }), HOJE, 6);
    assert.deepEqual(c, { lado: "saida", limite: "6", empresa: "waze", de: "2026-02-01", ate: "2026-02-28", busca: "Hotel", situacao: "sem_lancamento", ordenar: "numero", ordem: "asc", deslocamento: "12" });
  });

  it("todo o período não limita o dia de emissão", () => {
    const c = consultaDaTela(f({ mes: "todos" }), HOJE, 8);
    assert.equal(c.de, undefined);
    assert.equal(c.ate, undefined);
  });
});

describe("o mês", () => {
  it("vai do primeiro ao último dia, com fevereiro de ano bissexto", () => {
    assert.deepEqual(intervaloDoMes("2026-12"), { de: "2026-12-01", ate: "2026-12-31" });
    assert.deepEqual(intervaloDoMes("2028-02"), { de: "2028-02-01", ate: "2028-02-29" });
    assert.deepEqual(intervaloDoMes("todos"), {});
  });

  it("o rótulo e a frase: o ano só aparece na frase quando não é o de hoje", () => {
    assert.equal(rotuloDoMes("2026-12"), "Dezembro de 2026");
    assert.equal(rotuloDoMes("2026-03"), "Março de 2026");
    assert.equal(fraseDoMes("2026-12", HOJE), "em dezembro");
    assert.equal(fraseDoMes("2025-11", HOJE), "em novembro de 2025");
    assert.equal(fraseDoMes("todos", HOJE), "em todo o período");
  });

  it("o seletor lista do mês de hoje para trás, mantém o mês pedido por link antigo e termina em Todo o período", () => {
    const o = opcoesDeMes(HOJE, "2026-12");
    assert.equal(o.length, 13);
    assert.deepEqual(o[0], { valor: "2026-12", rotulo: "Dezembro de 2026" });
    assert.deepEqual(o[1], { valor: "2026-11", rotulo: "Novembro de 2026" });
    assert.equal(o[11]?.valor, "2026-01");
    assert.deepEqual(o.at(-1), { valor: "todos", rotulo: "Todo o período" });
    assert.ok(opcoesDeMes(HOJE, "2020-01").some((x) => x.valor === "2020-01"));
  });
});

describe("a página", () => {
  it("a Lista traz 8 (6 no celular) e os Cards, 6 (3 no celular)", () => {
    assert.deepEqual([tamanhoDaPagina("lista", "desktop"), tamanhoDaPagina("lista", "celular"), tamanhoDaPagina("cards", "desktop"), tamanhoDaPagina("cards", "celular")], [8, 6, 6, 3]);
  });

  it("o cookie que a tela grava vale mais que a dica do navegador; sem ele, a dica e o User-Agent decidem", () => {
    assert.equal(telaDoPedido("desktop", "?1", "iPhone"), "desktop");
    assert.equal(telaDoPedido("celular", "?0", "Windows"), "celular");
    assert.equal(telaDoPedido(undefined, "?1", null), "celular");
    assert.equal(telaDoPedido(undefined, null, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148"), "celular");
    assert.equal(telaDoPedido(undefined, "?0", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "desktop");
    assert.equal(telaDoPedido("outro", null, undefined), "desktop");
  });

  it("quantas páginas e a faixa mostrada", () => {
    assert.equal(totalDePaginas(18, 8), 3);
    assert.equal(totalDePaginas(16, 8), 2);
    assert.equal(totalDePaginas(0, 8), 1);
    assert.equal(textoMostrando(1, 8, 18, 8), "Mostrando 1–8 de 18");
    assert.equal(textoMostrando(3, 2, 18, 8), "Mostrando 17–18 de 18");
    assert.equal(textoMostrando(1, 6, 18, 6), "Mostrando 1–6 de 18");
    assert.equal(textoMostrando(1, 0, 0, 8), "Mostrando 0 de 0");
  });
});

describe("os textos", () => {
  it("o título da lista no singular, no plural e vazio", () => {
    assert.equal(tituloDaLista("entrada", 18), "18 emitidas");
    assert.equal(tituloDaLista("entrada", 1), "1 emitida");
    assert.equal(tituloDaLista("saida", 11), "11 recebidas");
    assert.equal(tituloDaLista("saida", 0), "Nenhuma recebida");
    // Com canceladas na lista, o título conta à parte o que não soma.
    assert.equal(tituloDaLista("entrada", 370, 29), "370 emitidas · 29 canceladas");
    assert.equal(tituloDaLista("saida", 2, 1), "2 recebidas · 1 cancelada");
    assert.equal(tituloDaLista("saida", 2, 0), "2 recebidas");
  });

  it("na aba Canceladas o título fala de canceladas, não de emitidas nem recebidas", () => {
    assert.equal(tituloDaLista("entrada", 35, 0, true), "35 canceladas");
    assert.equal(tituloDaLista("saida", 1, 0, true), "1 cancelada");
    assert.equal(tituloDaLista("saida", 0, 0, true), "Nenhuma cancelada");
  });

  it("o resumo do cartão do lado", () => {
    assert.equal(resumoDoLado({ quantidade: 18, semLancamento: 3, semArquivo: 2 }), "18 notas válidas · 3 sem lançamento · 2 sem arquivo");
    assert.equal(resumoDoLado({ quantidade: 1, semLancamento: 0, semArquivo: 1 }), "1 nota válida · 0 sem lançamento · 1 sem arquivo");
  });

  it("o status do lançamento que a nota acompanha", () => {
    const entrada = nota();
    const saida = nota({ tipo: "saida" });
    assert.equal(statusDoLancamentoDaNota(entrada, lancamento("nf_emitida")), "Pendente");
    assert.equal(statusDoLancamentoDaNota(entrada, lancamento("recebida")), "Recebido");
    assert.equal(statusDoLancamentoDaNota(saida, lancamento("paga")), "Pago");
    assert.equal(statusDoLancamentoDaNota(entrada, lancamento("conciliada")), "Conciliado");
    assert.equal(statusDoLancamentoDaNota(entrada, lancamento("recebida", true)), "Cancelado");
  });
});

describe("a seleção e o download em lote", () => {
  it("a nota cancelada não entra no total selecionado", () => {
    const marcadas = [nota({ valor: "4280.00" }), nota({ valor: "24600.00" }), nota({ valor: "1980.00" }), nota({ valor: "2120.00", estado: "cancelada" })];
    assert.equal(somaDaSelecao(marcadas), 3_086_000);
    assert.equal(textoDaSelecao(4, somaDaSelecao(marcadas)), "4 selecionadas · R$ 30.860");
  });

  it("centavos só aparecem quando existem; no singular, selecionada", () => {
    assert.equal(textoDaSelecao(1, 75050), "1 selecionada · R$ 750,50");
    assert.equal(textoDaSelecao(0, 0), "0 selecionadas · R$ 0");
  });

  it("o .zip deixa de fora a nota sem arquivo e a de outro formato", () => {
    const pdf = nota({ arquivo: { nome: "a.pdf", formato: "pdf", tamanho: 1 } });
    const xml = nota({ arquivo: { nome: "a.xml", formato: "xml", tamanho: 1 } });
    const sem = nota();
    assert.equal(foraDoZip([pdf, xml, sem], "todos"), 1);
    assert.equal(foraDoZip([pdf, xml, sem], "pdf"), 2);
    assert.equal(foraDoZip([pdf, xml, sem], "xml"), 2);
  });

  it("o aviso depois do download diz quantos arquivos vieram e quantas notas ficaram de fora", () => {
    assert.equal(avisoDoDownload(3, 0, "todos"), "3 arquivos baixados.");
    assert.equal(avisoDoDownload(1, 0, "pdf"), "1 arquivo baixado.");
    assert.equal(avisoDoDownload(3, 1, "todos"), "2 arquivos baixados. 1 nota ficou de fora por estar sem arquivo.");
    assert.equal(avisoDoDownload(4, 2, "xml"), "2 arquivos baixados. 2 notas ficaram de fora por estarem sem arquivo XML.");
  });
});

describe("o que se pode fazer com a nota", () => {
  it("a gerência vê tudo da nota viva; o arquivo só se baixa quando existe; vincular só na emitida sem lançamento", () => {
    assert.deepEqual(acoesDaNota(nota()), ["ver", "vincular", "editar", "cancelar", "excluir"]);
    assert.deepEqual(acoesDaNota(nota({ arquivo: { nome: "a.pdf", formato: "pdf", tamanho: 1 }, lancamento: lancamento("nf_emitida") })), ["ver", "baixar", "editar", "cancelar", "excluir"]);
    assert.deepEqual(acoesDaNota(nota({ tipo: "saida" })), ["ver", "editar", "cancelar", "excluir"]);
  });

  it("quem não é da gerência só vê detalhes e baixa o arquivo", () => {
    const pode = { corrigir: false, cancelar: false, excluir: false };
    assert.deepEqual(acoesDaNota(nota({ pode })), ["ver"]);
    assert.deepEqual(acoesDaNota(nota({ pode, arquivo: { nome: "a.xml", formato: "xml", tamanho: 1 } })), ["ver", "baixar"]);
    assert.equal(podeVincular(nota({ pode })), false);
    assert.equal(podeAnexar(nota({ pode })), false);
  });

  it("a nota cancelada não se edita, não se cancela de novo nem se vincula ou recebe arquivo; excluir segue a API", () => {
    const cancelada = nota({ estado: "cancelada", cancelada: { em: "2026-12-21T12:00:00.000Z", por: null, motivo: "x" } });
    assert.deepEqual(acoesDaNota(cancelada), ["ver", "excluir"]);
    assert.equal(podeVincular(cancelada), false);
    assert.equal(podeAnexar(cancelada), false);
  });

  it("Anexar só quando falta o arquivo", () => {
    assert.equal(podeAnexar(nota()), true);
    assert.equal(podeAnexar(nota({ arquivo: { nome: "a.pdf", formato: "pdf", tamanho: 1 } })), false);
  });
});
