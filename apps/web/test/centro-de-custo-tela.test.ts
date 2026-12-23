import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Projeto } from "../app/lib/centro-de-custo.ts";
import {
  acimaDoOrcamento,
  anelDoOrcamentoDosProjetos,
  clienteAberto,
  clientesDoCentro,
  comFiltros,
  comOrdem,
  comVisao,
  consultaDaTela,
  consumoDoOrcamento,
  contagemDaSelecao,
  diaDoVencimento,
  fatiaDaPagina,
  hrefDaTela,
  iconeDoProjeto,
  lerFiltrosDaTela,
  lerProjetoAberto,
  nomeDoArquivoBaixado,
  ordenarProjetos,
  paginaValida,
  projetosDaSelecao,
  resumoDoTopo,
  riscosDoResultado,
  semFiltros,
  semMovimento,
  somaDoResultado,
  tamanhoDaPagina,
  textoDaSelecao,
  textoDoRodape,
  tomDoResultado,
  valorDoCentro,
  vencimentoNaTela,
} from "../app/lib/centro-de-custo-tela.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const c = (reais: number) => Math.round(reais * 100);

type Entrada = { n: number; nome: string; cliente?: [number, string] | null; tipo?: string; recebido?: number; gasto?: number; aPagar?: number; orcamento?: number | null };
/** Um projeto sintético, em centavos, com o resumo do jeito que o servidor entrega (o percentual é o comprometido sobre o orçamento). */
function projeto({ n, nome, cliente = [n, `Cliente ${n}`], tipo = "Energia solar", recebido = 0, gasto = 0, aPagar = 0, orcamento = null }: Entrada): Projeto {
  const comprometido = c(gasto + aPagar);
  const valor = orcamento === null ? null : c(orcamento);
  return {
    id: id(n), nome, cliente: cliente ? { id: id(cliente[0]), nome: cliente[1] } : null, empresa: "plugga", classe: "fisico", tipo, situacao: "em_andamento", responsavel: null, inicio: null, orcamento: valor,
    resumo: {
      recebido: c(recebido), aReceber: 0, pago: c(gasto), aPagar: c(aPagar), material: 0, gasto: c(gasto), resultado: c(recebido - gasto), resultadoPrevisto: c(recebido - gasto - aPagar), comprometido,
      orcamento: valor === null ? null : { valor, percentual: Math.round((comprometido / valor) * 100), estourou: comprometido > valor },
    },
    contagens: { entradas: 0, saidas: 0, material: 0, compras: 0 },
  };
}

describe("o endereço guarda o estado da tela e descarta o que não vale", () => {
  it("sem nada, Cards, todas as empresas, página 1", () => {
    assert.deepEqual(lerFiltrosDaTela({}), { visao: "cards", direcao: "asc", pagina: 1, ordemDosClientes: "maior" });
  });

  it("lê visão, empresa, situação, busca, ordem, página e cliente; o valor repetido vale pelo primeiro", () => {
    const f = lerFiltrosDaTela({ visao: ["lista", "cards"], empresa: "waze", situacao: "concluido", busca: "  Hotel  ", ordenar: "resultado", direcao: "desc", pagina: "3", cliente: id(7), ordem: "nome" });
    assert.deepEqual(f, { visao: "lista", empresa: "waze", situacao: "concluido", busca: "Hotel", ordenar: "resultado", direcao: "desc", pagina: 3, cliente: id(7), ordemDosClientes: "nome" });
  });

  it("valor desconhecido cai no padrão: empresa, situação, visão, coluna, página e cliente que não são nada", () => {
    const f = lerFiltrosDaTela({ visao: "quadro", empresa: "outra", situacao: "pausado", ordenar: "cor", pagina: "-4", cliente: "../x", ordem: "aleatória" });
    assert.deepEqual(f, { visao: "cards", direcao: "asc", pagina: 1, ordemDosClientes: "maior" });
    assert.equal(lerFiltrosDaTela({ pagina: "abc" }).pagina, 1);
    assert.equal(lerFiltrosDaTela({ pagina: "99999999" }).pagina, 10_000);
  });

  it("o grupo 'Sem cliente' também pode ficar aberto", () => {
    assert.equal(lerFiltrosDaTela({ visao: "clientes", cliente: "sem-cliente" }).cliente, "sem-cliente");
  });

  it("o endereço só leva o que sai do padrão, e o que é de uma visão fica nela", () => {
    const base = lerFiltrosDaTela({});
    assert.equal(hrefDaTela(base), "/financeiro/centro-de-custo");
    assert.equal(hrefDaTela({ ...base, visao: "lista", ordenar: "gasto", direcao: "desc", pagina: 2, empresa: "plugga", situacao: "nao_iniciado", busca: "a b" }),
      "/financeiro/centro-de-custo?visao=lista&empresa=plugga&situacao=nao_iniciado&busca=a+b&ordenar=gasto&direcao=desc&pagina=2");
    // a ordem da lista não vai para os Cards, e o cliente aberto só vale no Por cliente
    assert.equal(hrefDaTela({ ...base, ordenar: "gasto", direcao: "desc", cliente: id(7) }), "/financeiro/centro-de-custo");
    assert.equal(hrefDaTela({ ...base, visao: "clientes", cliente: id(7), ordemDosClientes: "menor" }), `/financeiro/centro-de-custo?visao=clientes&cliente=${id(7)}&ordem=menor`);
  });

  it("ida e volta: o que a tela escreve, ela lê igual", () => {
    const f = { ...lerFiltrosDaTela({}), visao: "lista" as const, empresa: "waze" as const, situacao: "em_andamento" as const, busca: "rio", ordenar: "recebido" as const, direcao: "desc" as const, pagina: 2 };
    const q = Object.fromEntries(new URL(hrefDaTela(f), "http://x").searchParams);
    assert.deepEqual(lerFiltrosDaTela(q), f);
  });

  it("a janela do projeto vai no endereço com a aba (a Visão geral é a padrão)", () => {
    const base = lerFiltrosDaTela({ visao: "lista" });
    assert.equal(hrefDaTela(base, { projetoId: id(1) }), `/financeiro/centro-de-custo?visao=lista&projeto=${id(1)}`);
    assert.equal(hrefDaTela(base, { projetoId: id(1), aba: "saidas" }), `/financeiro/centro-de-custo?visao=lista&projeto=${id(1)}&aba=saidas`);
    assert.equal(hrefDaTela(base, { projetoId: id(1), aba: "visao-geral" }), `/financeiro/centro-de-custo?visao=lista&projeto=${id(1)}`);
    const aberto = lerProjetoAberto(new URLSearchParams({ projeto: id(1), aba: "compras" }));
    assert.deepEqual(aberto, { projetoId: id(1), aba: "compras" });
    assert.deepEqual(lerProjetoAberto(new URLSearchParams({ projeto: id(1), aba: "nada" })), { projetoId: id(1), aba: undefined });
    assert.equal(lerProjetoAberto(new URLSearchParams({ projeto: "x" })), null);
    assert.equal(lerProjetoAberto(new URLSearchParams()), null);
  });

  it("a API recebe empresa, situação e busca; visão, ordem e página são só da tela", () => {
    const f = lerFiltrosDaTela({ visao: "lista", empresa: "plugga", situacao: "concluido", busca: "x", ordenar: "gasto", pagina: "2" });
    assert.deepEqual(consultaDaTela(f), { empresa: "plugga", situacao: "concluido", busca: "x" });
    assert.deepEqual(consultaDaTela(lerFiltrosDaTela({})), { empresa: undefined, situacao: undefined, busca: undefined });
  });

  it("mudar o recorte volta à página 1 e tira o que ficou vazio; limpar tira empresa, situação, busca e cliente", () => {
    const f = lerFiltrosDaTela({ pagina: "3", empresa: "waze", busca: "a" });
    assert.equal(comFiltros(f, { situacao: "concluido" }).pagina, 1);
    assert.equal(comFiltros(f, { pagina: 2 }).pagina, 2);
    assert.equal("empresa" in comFiltros(f, { empresa: undefined }), false);
    assert.deepEqual(semFiltros(f), { visao: "cards", direcao: "asc", pagina: 1, ordemDosClientes: "maior" });
    assert.equal(comVisao(f, "lista").visao, "lista");
    assert.equal(comVisao(f, "lista").pagina, 1);
  });

  it("clicar no cabeçalho: crescente, decrescente, e a ordem de sempre; outra coluna recomeça", () => {
    let f = lerFiltrosDaTela({ visao: "lista", pagina: "2" });
    f = comOrdem(f, "gasto");
    assert.deepEqual([f.ordenar, f.direcao, f.pagina], ["gasto", "asc", 1]);
    f = comOrdem(f, "gasto");
    assert.deepEqual([f.ordenar, f.direcao], ["gasto", "desc"]);
    f = comOrdem(f, "gasto");
    assert.deepEqual([f.ordenar, f.direcao], [undefined, "asc"]);
    f = comOrdem(comOrdem(f, "gasto"), "projeto");
    assert.deepEqual([f.ordenar, f.direcao], ["projeto", "asc"]);
  });
});

describe("páginas: 6 nos Cards e 8 na Lista (3 e 6 no celular)", () => {
  it("o tamanho muda com a visão e a tela", () => {
    assert.deepEqual([tamanhoDaPagina("cards", "desktop"), tamanhoDaPagina("cards", "celular"), tamanhoDaPagina("lista", "desktop"), tamanhoDaPagina("lista", "celular")], [6, 3, 8, 6]);
    assert.ok(tamanhoDaPagina("clientes", "desktop") > 10_000);
  });

  it("a página pedida vem para dentro do que existe, e a fatia é a da página", () => {
    assert.equal(paginaValida(9, 8, 6), 2);
    assert.equal(paginaValida(0, 8, 6), 1);
    assert.equal(paginaValida(3, 0, 6), 1);
    const todos = [1, 2, 3, 4, 5, 6, 7, 8];
    assert.deepEqual(fatiaDaPagina(todos, 1, 6), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(fatiaDaPagina(todos, 2, 6), [7, 8]);
  });

  it("'Mostrando 1–6 de 8'; quando tudo cabe numa página, 'Mostrando 8 de 8'", () => {
    assert.equal(textoDoRodape(1, 6, 8, 6), "Mostrando 1–6 de 8");
    assert.equal(textoDoRodape(2, 2, 8, 6), "Mostrando 7–8 de 8");
    assert.equal(textoDoRodape(1, 8, 8, 8), "Mostrando 8 de 8");
    assert.equal(textoDoRodape(1, 0, 0, 8), "Mostrando 0 de 0");
  });
});

describe("dinheiro e a ordem da lista", () => {
  it("sem centavos quando é inteiro, com sinal de menos tipográfico no negativo", () => {
    assert.equal(valorDoCentro(c(51600)), "R$ 51.600");
    assert.equal(valorDoCentro(c(198000)), "R$ 198.000");
    assert.equal(valorDoCentro(c(1234.56)), "R$ 1.234,56");
    assert.equal(valorDoCentro(c(-9450)), "− R$ 9.450");
    assert.equal(valorDoCentro(0), "R$ 0");
    assert.equal(valorDoCentro(-5), "− R$ 0,05");
  });

  it("ordena por nome, gasto, recebido e resultado, com empate pelo nome; sem coluna, a ordem do servidor", () => {
    const a = projeto({ n: 1, nome: "Beta", recebido: 10, gasto: 4 });
    const b = projeto({ n: 2, nome: "Alfa", recebido: 10, gasto: 8 });
    const d = projeto({ n: 3, nome: "Gama", recebido: 3, gasto: 4 });
    const lista = [a, b, d];
    assert.deepEqual(ordenarProjetos(lista, undefined, "asc").map((p) => p.nome), ["Beta", "Alfa", "Gama"]);
    assert.deepEqual(ordenarProjetos(lista, "projeto", "asc").map((p) => p.nome), ["Alfa", "Beta", "Gama"]);
    assert.deepEqual(ordenarProjetos(lista, "projeto", "desc").map((p) => p.nome), ["Gama", "Beta", "Alfa"]);
    assert.deepEqual(ordenarProjetos(lista, "gasto", "desc").map((p) => p.nome), ["Alfa", "Beta", "Gama"]);
    assert.deepEqual(ordenarProjetos(lista, "recebido", "asc").map((p) => p.nome), ["Gama", "Alfa", "Beta"]);
    assert.deepEqual(ordenarProjetos(lista, "resultado", "desc").map((p) => p.nome), ["Beta", "Alfa", "Gama"]);
    assert.deepEqual(lista.map((p) => p.nome), ["Beta", "Alfa", "Gama"], "não mexe na lista de quem chamou");
  });
});

describe("o projeto na tela", () => {
  it("o ícone vem do tipo: solar, gestão de energia, eletroposto, manutenção; o resto é prédio", () => {
    const tipo = (t: string) => iconeDoProjeto({ tipo: t });
    assert.deepEqual(["Energia solar", "Gestão de energia", "Eletroposto", "Operação e manutenção", "Reforma interna", "Projeto"].map(tipo), ["solar", "energia", "eletroposto", "manutencao", "predio", "predio"]);
  });

  it("sem recebido nem gasto não há movimento; o tom do resultado segue o sinal", () => {
    assert.equal(semMovimento(projeto({ n: 1, nome: "A" })), true);
    assert.equal(semMovimento(projeto({ n: 1, nome: "A", recebido: 1 })), false);
    assert.equal(semMovimento(projeto({ n: 1, nome: "A", gasto: 1 })), false);
    assert.deepEqual([tomDoResultado(5), tomDoResultado(-5), tomDoResultado(0)], ["positivo", "negativo", "neutro"]);
  });

  it("a barra do card: o trilho é o orçamento; passou dele, o trilho é o comprometido e a barra enche", () => {
    const dentro = consumoDoOrcamento(projeto({ n: 1, nome: "A", recebido: 148000, gasto: 96400, aPagar: 8600, orcamento: 140000 }).resumo)!;
    assert.equal(dentro.percentual, 75);
    assert.equal(dentro.estourou, false);
    assert.deepEqual([dentro.saiu, dentro.comprometido], [68.9, 75]);
    const acima = projeto({ n: 2, nome: "B", recebido: 193000, gasto: 171200, aPagar: 28300, orcamento: 190000 });
    const e = consumoDoOrcamento(acima.resumo)!;
    assert.equal(e.percentual, 105);
    assert.equal(e.estourou, true);
    assert.deepEqual([e.saiu, e.comprometido], [85.8, 100]);
    assert.equal(acimaDoOrcamento(acima), true);
    assert.equal(consumoDoOrcamento(projeto({ n: 3, nome: "C", gasto: 5 }).resumo), null);
  });

  it("os riscos: o recebido cobre o gasto, e o resto é sobra (verde) ou falta (vermelho); sem movimento, nada", () => {
    assert.deepEqual(riscosDoResultado({ recebido: 148000, gasto: 96400 }), { coberto: 96400 / 148000, sobra: 51600 / 148000, falta: 0 });
    const falta = riscosDoResultado({ recebido: 22000, gasto: 31450 })!;
    assert.equal(falta.sobra, 0);
    assert.ok(Math.abs(falta.coberto + falta.falta - 1) < 1e-9);
    assert.deepEqual(riscosDoResultado({ recebido: 12000, gasto: 0 }), { coberto: 0, sobra: 1, falta: 0 });
    assert.equal(riscosDoResultado({ recebido: 0, gasto: 0 }), null);
    const partes = riscosDoResultado({ recebido: 5, gasto: 5 })!;
    assert.deepEqual([partes.coberto, partes.sobra, partes.falta], [1, 0, 0]);
  });
});

describe("a faixa do topo e o anel do orçamento", () => {
  const projetos = [
    projeto({ n: 1, nome: "A", recebido: 148000, gasto: 96400, aPagar: 8600, orcamento: 140000 }),
    projeto({ n: 2, nome: "B", recebido: 193000, gasto: 171200, aPagar: 28300, orcamento: 190000 }),
    projeto({ n: 3, nome: "C", recebido: 12000 }),
  ];

  it("o anel soma só os projetos com orçamento: o comprometido sobre o orçamento, e o que saiu e o a pagar como arcos", () => {
    const anel = anelDoOrcamentoDosProjetos(projetos)!;
    assert.equal(anel.orcamento, c(330000));
    assert.equal(anel.comprometido, c(105000 + 199500));
    assert.equal(anel.gasto, c(96400 + 171200));
    assert.equal(anel.percentual, 92);
    assert.equal(anel.projetos, 2);
    assert.ok(anel.saiu > 0 && anel.saiu + anel.aPagar <= 100.0001);
    assert.equal(anelDoOrcamentoDosProjetos([projetos[2]!]), null);
    assert.equal(anelDoOrcamentoDosProjetos([]), null);
  });

  it("o topo leva os totais do servidor, as barras relativas à maior e quantos passaram do orçamento", () => {
    const totais = { recebido: c(606050), aReceber: 0, gasto: c(408050), aPagar: 0, resultado: c(198000), acimaDoOrcamento: 1 };
    const r = resumoDoTopo({ projetos, total: 3, totais });
    assert.deepEqual([r.resultado, r.recebido, r.gasto, r.projetos, r.acima], [c(198000), c(606050), c(408050), 3, 1]);
    assert.equal(r.larguraDoRecebido, 100);
    assert.equal(r.larguraDoGasto, 67.3);
    assert.equal(r.parcial, false);
    assert.equal(resumoDoTopo({ projetos, total: 300, totais }).parcial, true);
  });

  it("sem nada recebido nem gasto, as duas barras ficam vazias", () => {
    const r = resumoDoTopo({ projetos: [], total: 0, totais: { recebido: 0, aReceber: 0, gasto: 0, aPagar: 0, resultado: 0, acimaDoOrcamento: 0 } });
    assert.deepEqual([r.larguraDoRecebido, r.larguraDoGasto, r.anel], [0, 0, null]);
  });
});

describe("Por cliente", () => {
  const projetos = [
    projeto({ n: 1, nome: "P1", cliente: [10, "Hotel Rio Negro"], recebido: 193000, gasto: 171200 }),
    projeto({ n: 2, nome: "P2", cliente: [10, "Hotel Rio Negro"], recebido: 29250, gasto: 6100 }),
    projeto({ n: 3, nome: "P3", cliente: [11, "Clínica Bem Viver"], recebido: 22000, gasto: 31450 }),
    projeto({ n: 4, nome: "P4", cliente: [12, "Sede Manaus"] }),
    projeto({ n: 5, nome: "P5", cliente: null, recebido: 1000 }),
    projeto({ n: 6, nome: "P6", cliente: [13, "Escola Aprender"], recebido: 128000, gasto: 84300 }),
  ];

  it("agrupa os projetos do cliente e soma recebido, gasto e resultado; os sem cliente vão para 'Sem cliente', sempre por último", () => {
    const g = clientesDoCentro(projetos, "maior");
    assert.deepEqual(g.map((x) => x.nome), ["Hotel Rio Negro", "Escola Aprender", "Sede Manaus", "Clínica Bem Viver", "Sem cliente"]);
    const hotel = g.find((x) => x.nome === "Hotel Rio Negro")!;
    assert.equal(hotel.projetos.length, 2);
    assert.deepEqual([hotel.recebido, hotel.gasto, hotel.resultado], [c(222250), c(177300), c(44950)]);
  });

  it("ordena do menor resultado ou pelo nome; 'Sem cliente' continua por último", () => {
    assert.deepEqual(clientesDoCentro(projetos, "menor").map((x) => x.nome), ["Clínica Bem Viver", "Sede Manaus", "Escola Aprender", "Hotel Rio Negro", "Sem cliente"]);
    assert.deepEqual(clientesDoCentro(projetos, "nome").map((x) => x.nome), ["Clínica Bem Viver", "Escola Aprender", "Hotel Rio Negro", "Sede Manaus", "Sem cliente"]);
  });

  it("o cliente sem nenhum movimento aparece como tal", () => {
    const g = clientesDoCentro(projetos, "maior");
    assert.equal(g.find((x) => x.nome === "Sede Manaus")!.semMovimento, true);
    assert.equal(g.find((x) => x.nome === "Hotel Rio Negro")!.semMovimento, false);
  });

  it("o cliente aberto é o do endereço; sem ele, o primeiro só no desktop", () => {
    const g = clientesDoCentro(projetos, "maior");
    assert.equal(clienteAberto(g, id(11), true)?.nome, "Clínica Bem Viver");
    assert.equal(clienteAberto(g, undefined, true)?.nome, "Hotel Rio Negro");
    assert.equal(clienteAberto(g, undefined, false), null);
    assert.equal(clienteAberto(g, id(99), false), null);
    assert.equal(clienteAberto([], undefined, true), null);
  });
});

describe("vencimentos do cliente", () => {
  it("o dia com dois dígitos e o mês curto, e o valor em centavos", () => {
    assert.equal(diaDoVencimento("2026-01-05"), "05 jan");
    assert.equal(diaDoVencimento("2026-12-28"), "28 dez");
    const v = vencimentoNaTela({ projetoId: id(1), projetoNome: "Energia solar", tipo: "saida", id: id(2), descricao: "Estrutura metálica", vencimento: "2026-12-28", valor: "18400.00" });
    assert.deepEqual(v, { id: id(2), tipo: "saida", descricao: "Estrutura metálica", projetoNome: "Energia solar", dia: "28 dez", valor: c(18400) });
    assert.equal(vencimentoNaTela({ projetoId: id(1), projetoNome: "x", tipo: "entrada", id: id(3), descricao: "d", vencimento: "2026-01-10", valor: "2250.5" }).valor, c(2250.5));
  });
});

describe("seleção e exportação", () => {
  const projetos = [
    projeto({ n: 1, nome: "A", cliente: [10, "X"], recebido: 148000, gasto: 96400 }),
    projeto({ n: 2, nome: "B", cliente: [10, "X"], recebido: 193000, gasto: 171200 }),
    projeto({ n: 3, nome: "C", cliente: null, recebido: 128000, gasto: 84300 }),
  ];

  it("a barra diz quantos e a soma dos resultados (3 projetos do Figma somam R$ 117.100)", () => {
    const tres = [projeto({ n: 1, nome: "A", recebido: 148000, gasto: 96400 }), projeto({ n: 2, nome: "B", recebido: 193000, gasto: 171200 }), projeto({ n: 3, nome: "C", recebido: 128000, gasto: 84300 })];
    assert.equal(somaDoResultado(tres), c(117100));
    assert.equal(textoDaSelecao(3, somaDoResultado(tres)), "3 selecionados · R$ 117.100");
    assert.equal(contagemDaSelecao(1), "1 selecionado");
  });

  it("na Lista e nos Cards exporta os marcados; no Por cliente, todos os projetos dos clientes marcados", () => {
    assert.deepEqual(projetosDaSelecao("lista", [id(3), id(1)], projetos).map((p) => p.nome), ["A", "C"]);
    assert.deepEqual(projetosDaSelecao("cards", [], projetos), []);
    assert.deepEqual(projetosDaSelecao("clientes", [id(10)], projetos).map((p) => p.nome), ["A", "B"]);
    assert.deepEqual(projetosDaSelecao("clientes", ["sem-cliente"], projetos).map((p) => p.nome), ["C"]);
  });

  it("o nome do arquivo é o que o servidor mandou; sem ele, o padrão", () => {
    assert.equal(nomeDoArquivoBaixado('attachment; filename="resumo-dos-projetos.pdf"', "centro-de-custo.pdf"), "resumo-dos-projetos.pdf");
    assert.equal(nomeDoArquivoBaixado("attachment; filename*=UTF-8''resumo%20de%20custo.csv", "centro-de-custo.csv"), "resumo de custo.csv");
    assert.equal(nomeDoArquivoBaixado(null, "centro-de-custo.csv"), "centro-de-custo.csv");
  });
});
