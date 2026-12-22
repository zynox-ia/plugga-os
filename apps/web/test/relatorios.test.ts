import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  exportarRelatorioQuerySchema, listarRelatoriosSalvosRespostaSchema, PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS, resultadoDoRelatorioQuerySchema, resultadoDoRelatorioSchema,
  type LadoDoResultado, type RelatorioSalvo, type ResultadoDoRelatorio,
} from "@plugga/shared";

import { TEMPO_MAXIMO_MS } from "../app/lib/api-core.ts";
import {
  atalhoDoPeriodo, categoriasComMovimento, comSinal, consultaDaDefinicao, diaDoInstanteEmManaus, diasDoPeriodo, empresaUnica, EXCEL_DISPONIVEL,
  FORMATOS_DA_EXPORTACAO, consultaDaExportacao, definicaoDaFicha, itemDoContrato, ladosDoRelatorio, maiorCategoriaDoLado, mensagemDoErro, nomeDoArquivoBaixado, numerosDoCard, periodoDoItem, periodoLegivel,
  podeMexerNoRelatorio, porcento, reais, resultadoDoContrato, resumoDaSelecao, tipoDoRelatorio,
} from "../app/lib/relatorios.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const OUTRO = "00000000-0000-4000-8000-000000000002";
const hoje = "2026-11-29";

const linha = (chave: string, nome: string, total: string, quantidade: number, codigo: string | null = "2.01.01", natureza: "material" | "imposto" | null = "material") =>
  ({ chave, codigo, nome, natureza, total, quantidade });
const lado = (grupos: LadoDoResultado["grupos"], total: string, quantidade: number, realizado = total, emAberto = "0.00") =>
  ({ total, quantidade, realizado, emAberto, grupos });

const resultadoDeExemplo = (): ResultadoDoRelatorio => ({
  hoje, modelo: "categorias", periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", tipo: null, agrupamento: "categorias", janela: null, saidasPeloVencimento: false,
  entradas: lado([{ chave: "1.01", codigo: "1.01", nome: "Receitas", inicio: null, total: "12000.50", quantidade: 2, linhas: [linha("1.01.01", "Instalação", "12000.50", 2, "1.01.01", null)] }], "12000.50", 2),
  saidas: lado([
    { chave: "2.01", codigo: "2.01", nome: "Operação", inicio: null, total: "20000.75", quantidade: 3, linhas: [linha("2.01.01", "Materiais", "20000.75", 3)] },
    { chave: "2.05", codigo: "2.05", nome: "Impostos", inicio: null, total: "0.05", quantidade: 1, linhas: [linha("2.05.01", "ISS", "0.05", 1, "2.05.01", "imposto"), linha("2.01.01", "Materiais", "10.00", 1)] },
  ], "20000.80", 4),
  saldo: "-8000.30",
  plano: {
    entradas: { total: "12000.50", quantidade: 2, grupos: [{ codigo: "1.01", nome: "Receitas", total: "12000.50", quantidade: 2, categorias: [
      { codigo: "1.01.01", nome: "Instalação", natureza: "receita", total: "12000.50", quantidade: 2 }, { codigo: "1.01.02", nome: "Manutenção", natureza: "receita", total: "0.00", quantidade: 0 }] }] },
    saidas: { total: "20000.80", quantidade: 4, grupos: [{ codigo: "2.01", nome: "Operação", total: "20000.75", quantidade: 3, categorias: [{ codigo: "2.01.01", nome: "Materiais", natureza: "material", total: "20000.75", quantidade: 3 }] }] },
  },
});

const salvo = (parcial: Partial<RelatorioSalvo> = {}): RelatorioSalvo => ({
  id: ID, especie: "relatorio", nome: "Fechamento", modelo: "categorias", filtros: {}, periodo: { atalho: "mes" },
  autor: { id: ID, nome: "Maria Souza" }, createdAt: "2026-11-29T02:00:00.000Z", updatedAt: "2026-11-29T02:00:00.000Z", ...parcial,
});

describe("o adaptador do contrato para a tela", () => {
  it("o resultado de exemplo é válido no contrato e vira centavos inteiros, sem ponto flutuante", () => {
    const r = resultadoDoContrato(resultadoDoRelatorioSchema.parse(resultadoDeExemplo()));
    assert.equal(r.entradas?.total, 1_200_050);
    assert.equal(r.saidas?.total, 2_000_080);
    assert.equal(r.saldo, -800_030);
    assert.equal(r.saidas?.grupos[1]?.linhas[0]?.total, 5);
    assert.equal(r.plano.entradas?.grupos[0]?.categorias[1]?.total, 0);
    assert.deepEqual(r.periodo, { de: "2026-11-01", ate: "2026-11-30" });
  });

  it("um lado que o modelo não usa continua nulo, e o saldo também", () => {
    const base = resultadoDeExemplo();
    const r = resultadoDoContrato(resultadoDoRelatorioSchema.parse({ ...base, tipo: "saida", entradas: null, saldo: null, plano: { entradas: null, saidas: base.plano.saidas } }));
    assert.equal(r.entradas, null);
    assert.equal(r.saldo, null);
    assert.equal(r.plano.entradas, null);
    assert.equal(r.saidas?.total, 2_000_080);
  });

  it("conta as categorias do plano com movimento, e só as dos lados que existem", () => {
    const r = resultadoDoContrato(resultadoDoRelatorioSchema.parse(resultadoDeExemplo()));
    assert.equal(categoriasComMovimento(r.plano), 2);
    assert.equal(categoriasComMovimento({ entradas: null, saidas: r.plano.saidas }), 1);
  });

  it("a maior categoria de um lado soma a mesma categoria em todos os grupos", () => {
    const r = resultadoDoContrato(resultadoDoRelatorioSchema.parse(resultadoDeExemplo()));
    assert.deepEqual(maiorCategoriaDoLado(r.saidas!), { nome: "Materiais", total: 2_000_075 + 1_000 });
    assert.equal(maiorCategoriaDoLado({ total: 0, quantidade: 0, realizado: 0, emAberto: 0, grupos: [] }), null);
  });

  it("o resumo do card vira centavos e o percentual vira fração; o item sem resumo leva o erro", () => {
    const lista = listarRelatoriosSalvosRespostaSchema.parse({
      hoje, total: 2,
      itens: [
        { relatorio: salvo(), resumo: {
          periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", miniatura: { modelo: "categorias", entradas: null, saidas: null }, tipo: null, saldo: "-1.50",
          entradas: { total: "10.00", quantidade: 1, maiorCategoria: { nome: "Instalação", total: "10.00", percentual: "100.0" } },
          saidas: { total: "11.50", quantidade: 2, maiorCategoria: { nome: "Materiais", total: "7.25", percentual: "63.0" } },
        } },
        { relatorio: salvo({ id: OUTRO, nome: "Diário", modelo: "fluxo", periodo: { de: "2026-01-01", ate: "2026-12-31" } }), resumo: null, erro: "Reduza o período do fluxo por dia." },
      ],
    });
    const [primeiro, segundo] = lista.itens.map(itemDoContrato) as [ReturnType<typeof itemDoContrato>, ReturnType<typeof itemDoContrato>];
    assert.equal(primeiro.resumo?.saldo, -150);
    assert.equal(primeiro.resumo?.saidas?.maior?.total, 725);
    assert.equal(primeiro.resumo?.saidas?.maior?.parte, 0.63);
    assert.deepEqual(numerosDoCard(primeiro.resumo!), { tipo: null, semLados: false, lado: 0, lancamentos: 3, maior: null, parteDasEntradas: 10 / 21.5 });
    assert.equal(segundo.resumo, null);
    assert.equal(segundo.erro, "Reduza o período do fluxo por dia.");
    assert.deepEqual(periodoDoItem(segundo, hoje), { de: "2026-01-01", ate: "2026-12-31" });
  });

  it("o card de um lado só destaca o total do lado e a maior categoria", () => {
    const lista = listarRelatoriosSalvosRespostaSchema.parse({
      hoje, total: 1,
      itens: [{ relatorio: salvo({ modelo: "fornecedor" }), resumo: {
        periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", miniatura: { modelo: "fornecedor", lado: null }, tipo: "saida", saldo: null, entradas: null,
        saidas: { total: "100.00", quantidade: 4, maiorCategoria: { nome: "Materiais", total: "60.00", percentual: "60.0" } },
      } }],
    });
    const n = numerosDoCard(itemDoContrato(lista.itens[0]!).resumo!);
    assert.equal(n.tipo, "saida");
    assert.equal(n.lado, 10_000);
    assert.equal(n.lancamentos, 4);
    assert.deepEqual(n.maior, { nome: "Materiais", total: 6_000, parte: 0.6 });
  });

  // Num relatório de "Entradas e saídas" (tipo nulo) o filtro de cliente deixa só as entradas, o de fornecedor só as saídas, e os dois juntos nenhum lado.
  const resumoDeCategorias = (lados: { entradas?: boolean; saidas?: boolean }) => itemDoContrato(listarRelatoriosSalvosRespostaSchema.parse({
    hoje, total: 1,
    itens: [{ relatorio: salvo({ modelo: "categorias" }), resumo: {
      periodo: { de: "2026-11-01", ate: "2026-11-30" }, base: "realizado", miniatura: { modelo: "categorias", entradas: null, saidas: null }, tipo: null, saldo: null,
      entradas: lados.entradas ? { total: "300.00", quantidade: 2, maiorCategoria: { nome: "Instalação", total: "200.00", percentual: "66.7" } } : null,
      saidas: lados.saidas ? { total: "80.00", quantidade: 1, maiorCategoria: { nome: "Materiais", total: "80.00", percentual: "100.0" } } : null,
    } }],
  }).itens[0]!).resumo!;

  it("com cliente selecionado só há entradas: o card destaca o lado que existe, sem resultado nem saídas zeradas", () => {
    const resumo = resumoDeCategorias({ entradas: true });
    const n = numerosDoCard(resumo);
    assert.equal(n.tipo, "entrada");
    assert.equal(n.semLados, false);
    assert.equal(n.lado, 30_000);
    assert.equal(n.lancamentos, 2);
    assert.deepEqual(n.maior, { nome: "Instalação", total: 20_000, parte: 0.667 });
    assert.equal(resumo.saidas, null);
    assert.equal(resumo.saldo, null);
  });

  it("com fornecedor selecionado só há saídas", () => {
    const n = numerosDoCard(resumoDeCategorias({ saidas: true }));
    assert.equal(n.tipo, "saida");
    assert.equal(n.semLados, false);
    assert.equal(n.lado, 8_000);
    assert.deepEqual(n.maior, { nome: "Materiais", total: 8_000, parte: 1 });
  });

  it("com cliente e fornecedor juntos não há lado nenhum: o card mostra o estado vazio, nunca zero", () => {
    const resumo = resumoDeCategorias({});
    const n = numerosDoCard(resumo);
    assert.equal(n.semLados, true);
    assert.equal(n.tipo, null);
    assert.equal(n.lancamentos, 0);
    assert.equal(resumo.entradas, null);
    assert.equal(resumo.saidas, null);
  });

  it("com os dois lados o resultado é o saldo e a proporção vem dos totais", () => {
    const n = numerosDoCard(resumoDeCategorias({ entradas: true, saidas: true }));
    assert.equal(n.tipo, null);
    assert.equal(n.semLados, false);
    assert.equal(n.lancamentos, 3);
  });
});

describe("os lados que os filtros deixam, na tela", () => {
  it("avisa quando cliente e fornecedor juntos excluem os dois lados", () => {
    assert.deepEqual(ladosDoRelatorio("categorias", { cliente: [ID], fornecedor: [OUTRO] }), []);
    assert.deepEqual(ladosDoRelatorio("categorias", { cliente: [ID] }), ["entrada"]);
    assert.deepEqual(ladosDoRelatorio("categorias", { fornecedor: [OUTRO] }), ["saida"]);
    assert.deepEqual(ladosDoRelatorio("categorias", { tipo: "saida", fornecedor: [OUTRO] }), ["saida"]);
    assert.deepEqual(ladosDoRelatorio("categorias", { tipo: "saida", cliente: [ID] }), []);
  });
});

describe("a definição na consulta", () => {
  it("vai como o contrato a lê: atalho ou datas, filtros soltos e listas por vírgula", () => {
    const consulta = consultaDaDefinicao({
      modelo: "categorias", periodo: { atalho: "anterior" },
      filtros: { empresa: ["plugga", "waze"], base: "vencimento", situacao: "aberta", cliente: [ID, OUTRO], categoria: [], tipo: "entrada" },
    });
    assert.equal(consulta.get("atalho"), "anterior");
    assert.equal(consulta.get("de"), null);
    assert.equal(consulta.get("empresa"), "plugga,waze");
    assert.equal(consulta.get("cliente"), `${ID},${OUTRO}`);
    assert.equal(consulta.has("categoria"), false);
    const lida = resultadoDoRelatorioQuerySchema.parse(Object.fromEntries(consulta));
    assert.deepEqual(lida, {
      modelo: "categorias", periodo: { atalho: "anterior" },
      filtros: { empresa: ["plugga", "waze"], base: "vencimento", situacao: "aberta", cliente: [ID, OUTRO], tipo: "entrada" },
    });
  });

  it("datas fixas viajam como de e ate, e o servidor devolve a mesma definição", () => {
    const definicao = { modelo: "fluxo" as const, periodo: { de: "2026-10-01", ate: "2026-11-30" }, filtros: { janela: "semana" as const, conta: [ID] } };
    const lida = resultadoDoRelatorioQuerySchema.parse(Object.fromEntries(consultaDaDefinicao(definicao)));
    assert.deepEqual(lida, definicao);
  });

  it("a mesma consulta serve à exportação de um relatório ainda não salvo", () => {
    const consulta = consultaDaDefinicao({ modelo: "impostos", periodo: { atalho: "trimestre" }, filtros: {} });
    consulta.set("formato", "csv");
    const lida = exportarRelatorioQuerySchema.parse(Object.fromEntries(consulta)) as { formato: string; definicao: { modelo: string } };
    assert.equal(lida.formato, "csv");
    assert.equal(lida.definicao.modelo, "impostos");
  });
});

describe("textos e dias", () => {
  it("escreve o dinheiro com o sinal do sistema e o valor da linha com o do sentido", () => {
    assert.match(reais(0), /^R\$\s0,00$/);
    assert.match(reais(-961_960), /^− R\$\s9\.619,60$/);
    assert.match(comSinal({ tipo: "entrada", valor: 100 }), /^\+ R\$\s1,00$/);
    assert.match(comSinal({ tipo: "saida", valor: 100 }), /^− R\$\s1,00$/);
    assert.equal(porcento(0.256), "26%");
  });

  it("lê o período de relance", () => {
    assert.equal(periodoLegivel("2026-11-01", "2026-11-30"), "Novembro de 2026");
    assert.equal(periodoLegivel("2026-01-01", "2026-12-31"), "Ano de 2026");
    assert.equal(periodoLegivel("2026-11-03", "2026-11-17"), "3 a 17 nov 2026");
    assert.equal(periodoLegivel("2026-10-01", "2026-11-30"), "1 out a 30 nov 2026");
    assert.equal(periodoLegivel("2026-11-05", "2026-11-05"), "5 nov 2026");
    assert.equal(periodoLegivel("2025-12-15", "2026-01-10"), "15 dez 2025 a 10 jan 2026");
  });

  it("resolve o atalho contra o hoje de Manaus e guarda o atalho, não as datas", () => {
    assert.deepEqual(diasDoPeriodo({ atalho: "anterior" }, "2026-01-15"), { de: "2025-12-01", ate: "2025-12-31" });
    assert.deepEqual(diasDoPeriodo({ atalho: "trimestre" }, hoje), { de: "2026-10-01", ate: "2026-12-31" });
    assert.deepEqual(diasDoPeriodo({ de: "2026-02-01", ate: "2026-02-10" }, hoje), { de: "2026-02-01", ate: "2026-02-10" });
    assert.equal(atalhoDoPeriodo({ atalho: "ano" }), "ano");
    assert.equal(atalhoDoPeriodo({ de: "2026-02-01", ate: "2026-02-10" }), "personalizado");
  });

  it("o dia do 'Gerado em' é o de Manaus, não o do UTC", () => {
    assert.equal(diaDoInstanteEmManaus("2026-11-29T02:30:00.000Z"), "2026-11-28");
    assert.equal(diaDoInstanteEmManaus("2026-11-29T04:00:00.000Z"), "2026-11-29");
  });

  it("o lado do relatório é o fixo do modelo ou o filtro", () => {
    assert.equal(tipoDoRelatorio("impostos", {}), "saida");
    assert.equal(tipoDoRelatorio("cliente", { tipo: "saida" }), "entrada");
    assert.equal(tipoDoRelatorio("categorias", {}), "");
    assert.equal(tipoDoRelatorio("abertas", { tipo: "entrada" }), "entrada");
  });

  it("o resumo da escolha de várias opções", () => {
    const nomes = new Map([[ID, "Ana"], [OUTRO, "Bruno"]]);
    assert.equal(resumoDaSelecao([], nomes, "Todos", "cliente", "clientes"), "Todos");
    assert.equal(resumoDaSelecao([ID], nomes, "Todos", "cliente", "clientes"), "Ana");
    assert.equal(resumoDaSelecao(["desconhecido"], nomes, "Todos", "cliente", "clientes"), "1 cliente");
    assert.equal(resumoDaSelecao([ID, OUTRO, "x"], nomes, "Todos", "cliente", "clientes"), "3 clientes");
  });

  it("a empresa única só vale com uma escolhida", () => {
    assert.equal(empresaUnica({}), undefined);
    assert.equal(empresaUnica({ empresa: [] }), undefined);
    assert.equal(empresaUnica({ empresa: ["plugga", "waze"] }), undefined);
    assert.equal(empresaUnica({ empresa: ["waze"] }), "waze");
  });
});

describe("autoria, exportação e erros", () => {
  it("só o autor e a gerência editam", () => {
    const relatorio = salvo();
    assert.equal(podeMexerNoRelatorio(relatorio, { usuarioId: ID, gerencia: false }), true);
    assert.equal(podeMexerNoRelatorio(relatorio, { usuarioId: OUTRO, gerencia: false }), false);
    assert.equal(podeMexerNoRelatorio(relatorio, { usuarioId: OUTRO, gerencia: true }), true);
  });

  it("oferece PDF e CSV; o Excel fica pronto atrás da constante", () => {
    assert.equal(EXCEL_DISPONIVEL, false);
    assert.deepEqual(FORMATOS_DA_EXPORTACAO.map(({ id }) => id), ["pdf", "csv"]);
  });

  it("o nome do arquivo vem do Content-Disposition, com o UTF-8 antes do simples", () => {
    const cabecalho = `attachment; filename="relatorio_fechamento_2026-11-01_a_2026-11-30.csv"; filename*=UTF-8''relat%C3%B3rio_fechamento.csv`;
    assert.equal(nomeDoArquivoBaixado(cabecalho, "x.csv"), "relatório_fechamento.csv");
    assert.equal(nomeDoArquivoBaixado(`attachment; filename="a b.pdf"`, "x.pdf"), "a b.pdf");
    assert.equal(nomeDoArquivoBaixado(`attachment; filename*=UTF-8''%E0%A4%A`, "x.pdf"), "x.pdf");
    assert.equal(nomeDoArquivoBaixado(null, "relatorio.pdf"), "relatorio.pdf");
  });

  it("a causa da recusa: o primeiro problema de campo, a mensagem ou o texto padrão", () => {
    assert.equal(mensagemDoErro({ detalhes: [{ campo: "periodo", problema: "O fim do período vem depois do início." }], message: "inválido" }, "padrão"), "O fim do período vem depois do início.");
    assert.equal(mensagemDoErro({ codigo: "X", message: "O Excel está indisponível por enquanto." }, "padrão"), "O Excel está indisponível por enquanto.");
    assert.equal(mensagemDoErro({ mensagem: "sem permissão" }, "padrão"), "sem permissão");
    assert.equal(mensagemDoErro(null, "padrão"), "padrão");
    assert.equal(mensagemDoErro({ message: 42 }, "padrão"), "padrão");
  });
});

describe("a lista dos relatórios: o prazo da API cabe no tempo máximo da leitura da web (PLU-360)", () => {
  it("a API para de calcular os resumos antes de a web cortar a leitura, com folga para a fila do pool e a resposta", () => {
    // Um lote perdido vira erro só nos cards dele (a API devolve a lista); a web cortando antes derrubaria a lista toda.
    assert.ok(PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS + 2_000 < TEMPO_MAXIMO_MS, `${PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS} ms + a espera por conexão (2 s) passam de ${TEMPO_MAXIMO_MS} ms`);
  });
});

describe("o recorte da ficha: expansão e arquivo leem o mesmo que ela mostra", () => {
  it("o atalho vira os dias que o servidor resolveu quando o resultado chegou; antes dele, vale a definição capturada", () => {
    const aberto = salvo({ filtros: { empresa: ["plugga"], categoria: ["2.01.01"] }, periodo: { atalho: "mes" } });
    assert.deepEqual(definicaoDaFicha(aberto, null), { modelo: "categorias", filtros: aberto.filtros, periodo: { atalho: "mes" } });
    // O mês virou depois: o resultado da ficha é de novembro, e o atalho "mes" de agora seria dezembro.
    const recorte = definicaoDaFicha(aberto, { hoje: "2026-11-15", periodo: { de: "2026-11-01", ate: "2026-11-30" } });
    assert.deepEqual(recorte.periodo, { de: "2026-11-01", ate: "2026-11-30" });
    assert.deepEqual(recorte.filtros, aberto.filtros);
  });

  it("leva o hoje que o resultado devolveu nas expansões e no arquivo: na virada da meia-noite, a conta que vence nesse dia continua achada", () => {
    // A ficha leu o resultado no dia 30, às 23h59 de Manaus; a expansão e o CSV acontecem já no dia 1º.
    const aberto = salvo({ filtros: { base: "vencimento", situacao: "aberta" }, periodo: { de: "2026-11-01", ate: "2026-11-30" } });
    const recorte = definicaoDaFicha(aberto, { hoje: "2026-11-30", periodo: { de: "2026-11-01", ate: "2026-11-30" } });
    assert.equal(consultaDaDefinicao(recorte).get("hoje"), "2026-11-30");
    const exportacao = consultaDaExportacao(recorte, "csv", "Em aberto");
    assert.equal(exportacao.get("hoje"), "2026-11-30");
    // A API lê o hoje à parte: não é filtro do relatório, e a consulta continua valendo para os dois schemas.
    assert.equal(exportarRelatorioQuerySchema.safeParse(Object.fromEntries(exportacao)).success, true);
    assert.equal(resultadoDoRelatorioQuerySchema.safeParse(Object.fromEntries(consultaDaDefinicao(recorte))).success, true);
    // Antes do resultado ainda não há hoje: vale o do servidor.
    assert.equal(consultaDaDefinicao(definicaoDaFicha(aberto, null)).get("hoje"), null);
  });

  it("não depende da versão salva depois: a definição vem da ficha, não do banco", () => {
    const aoAbrir = salvo({ nome: "Fechamento", filtros: { grupo: ["2.01"] }, periodo: { atalho: "anterior" } });
    const recorte = definicaoDaFicha(aoAbrir, { hoje: "2026-11-15", periodo: { de: "2026-10-01", ate: "2026-10-31" } });
    // Outra pessoa troca o filtro e o atalho do relatório salvo: o recorte da ficha aberta não muda.
    salvo({ nome: "Fechamento", filtros: { grupo: ["2.05"] }, periodo: { atalho: "ano" } });
    assert.deepEqual(recorte, { modelo: "categorias", filtros: { grupo: ["2.01"] }, periodo: { de: "2026-10-01", ate: "2026-10-31" }, hoje: "2026-11-15" });
  });

  it("a exportação leva a definição, o período resolvido, o formato e o nome, e não o id do relatório", () => {
    const recorte = definicaoDaFicha(salvo({ filtros: { empresa: ["plugga", "waze"], cliente: [ID] } }), { hoje: "2026-11-15", periodo: { de: "2026-11-01", ate: "2026-11-30" } });
    const consulta = consultaDaExportacao(recorte, "csv", " Fechamento de novembro ");
    assert.equal(consulta.get("modelo"), "categorias");
    assert.equal(consulta.get("de"), "2026-11-01");
    assert.equal(consulta.get("ate"), "2026-11-30");
    assert.equal(consulta.get("atalho"), null);
    assert.equal(consulta.get("empresa"), "plugga,waze");
    assert.equal(consulta.get("cliente"), ID);
    assert.equal(consulta.get("formato"), "csv");
    assert.equal(consulta.get("nome"), "Fechamento de novembro");
    assert.equal(exportarRelatorioQuerySchema.safeParse(Object.fromEntries(consulta)).success, true);
  });
});
