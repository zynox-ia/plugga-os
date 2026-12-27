import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ABAS_DE_STATUS,
  acoesDoLote,
  comFiltros,
  comOrdem,
  ordemEfetiva,
  consultaDaTela,
  fimDoMes,
  fraseDosTotais,
  hrefDaTela,
  hrefDoAtalhoDeLancamentos,
  lerFiltrosDaTela,
  quantosFiltrosAvancados,
  semFiltros,
  statusDoLancamento,
  temFiltroNaTela,
  textoDaSelecao,
  tituloEApoio,
  totalDaColuna,
  totalDaLista,
  valorComSinal,
  valorCurtoDaTela,
  vencimentoDaLinha,
} from "../app/lib/lancamentos-tela.ts";

const HOJE = "2026-12-21";
const CATEGORIA = "11111111-1111-4111-8111-111111111111";
const f = (p: Record<string, string> = {}) => lerFiltrosDaTela(p, HOJE);

describe("filtros da tela de Lançamentos", () => {
  it("padrão: Lista, Em aberto, página 1, ordem de sempre", () => {
    assert.deepEqual(f(), { visao: "lista", status: "aberto", direcao: "asc", pagina: 1 });
    assert.equal(hrefDaTela(f()), "/financeiro/lancamentos");
  });

  it("lê e escreve o endereço sem perder nada, e ignora o que não conhece", () => {
    const filtros = f({ visao: "quadro", status: "atraso", tipo: "saida", empresa: "waze", busca: " luz ", categoria: CATEGORIA, de: "2026-12-01", ate: "2026-12-31", ordem: "valor", dir: "desc", pagina: "3" });
    assert.equal(filtros.visao, "quadro");
    assert.equal(filtros.status, "atraso");
    assert.equal(filtros.categoriaId, CATEGORIA);
    assert.equal(filtros.pagina, 3);
    assert.deepEqual(lerFiltrosDaTela(Object.fromEntries(new URL(`http://x${hrefDaTela(filtros)}`).searchParams), HOJE), filtros);
    assert.deepEqual(f({ status: "xxx", tipo: "outro", empresa: "z", categoria: "não-uuid", de: "ontem", pagina: "-4" }), { visao: "lista", status: "aberto", direcao: "asc", pagina: 1 });
  });

  it("o período invertido ou com Cancelados some em vez de virar erro da API", () => {
    assert.equal(f({ de: "2026-12-31", ate: "2026-12-01" }).venceDe, undefined);
    assert.equal(f({ status: "cancelados", de: "2026-12-01" }).venceDe, undefined);
  });

  it("os links antigos (Situação e Vencimento) viram Status, Tipo e período", () => {
    assert.deepEqual([f({ situacao: "receber", vencimento: "mes" }).status, f({ situacao: "receber", vencimento: "mes" }).tipo, f({ situacao: "receber", vencimento: "mes" }).venceAte], ["aberto", "entrada", "2026-12-31"]);
    assert.equal(f({ situacao: "pagar-aberto" }).status, "para_aprovar");
    assert.equal(f({ situacao: "vencidos" }).status, "atraso");
    assert.equal(f({ vencimento: "vencidos" }).status, "atraso");
    assert.equal(f({ situacao: "cancelado" }).status, "cancelados");
    assert.equal(f({ situacao: "pago" }).tipo, "saida");
    assert.deepEqual([f({ vencimento: "7" }).venceDe, f({ vencimento: "7" }).venceAte], ["2026-12-21", "2026-12-28"]);
    assert.equal(f({ vencimento: "hoje" }).venceDe, "2026-12-21");
    assert.equal(f({ situacao: "transferencias" }).situacao, "transferencias");
    assert.equal(fimDoMes("2026-02-10"), "2026-02-28");
  });

  it("a consulta da API: a lista leva status, ordem e página; o quadro, só os filtros", () => {
    const filtros = f({ status: "pagos", empresa: "plugga", ordem: "vencimento", dir: "desc", pagina: "2", responsavel: CATEGORIA });
    assert.deepEqual(consultaDaTela(filtros, "lista"), { empresa: "plugga", responsavelId: CATEGORIA, status: "pagos", ordem: "vencimento", direcao: "desc", pagina: "2", tamanho: "8" });
    assert.deepEqual(consultaDaTela(filtros, "quadro"), { empresa: "plugga", responsavelId: CATEGORIA });
    assert.deepEqual(consultaDaTela(f({ situacao: "transferencias" }), "lista"), { situacao: "transferencias", pagina: "1", tamanho: "8" });
  });

  it("mudar filtro volta para a página 1; Cancelados tira o período; limpar volta ao padrão e mantém a visão", () => {
    const base = f({ pagina: "4", de: "2026-12-01", ate: "2026-12-31" });
    assert.equal(comFiltros(base, { tipo: "entrada" }).pagina, 1);
    const cancelados = comFiltros(base, { status: "cancelados" });
    assert.deepEqual([cancelados.venceDe, cancelados.venceAte], [undefined, undefined]);
    assert.equal(comFiltros(f({ tipo: "saida" }), { tipo: undefined }).tipo, undefined);
    assert.deepEqual(semFiltros(f({ visao: "quadro", status: "pagos", tipo: "saida", pagina: "3" })), { visao: "quadro", status: "aberto", direcao: "asc", pagina: 1 });
    assert.equal(temFiltroNaTela(f()), false);
    assert.equal(temFiltroNaTela(f({ status: "atraso" })), true);
    assert.equal(temFiltroNaTela(f({ busca: "luz" })), true);
    assert.equal(quantosFiltrosAvancados(f({ tipo: "saida", de: "2026-12-01", ate: "2026-12-31", categoria: CATEGORIA })), 3);
  });

  it("clicar na coluna: ordena, inverte e volta à ordem de sempre", () => {
    const a = comOrdem(f(), "valor");
    assert.deepEqual([a.ordem, a.direcao], ["valor", "asc"]);
    const b = comOrdem(a, "valor");
    assert.deepEqual([b.ordem, b.direcao], ["valor", "desc"]);
    assert.equal(comOrdem(b, "valor").ordem, undefined);
    assert.equal(comOrdem(b, "status").direcao, "asc");
  });

  it("o atalho das Tarefas abre o que está em aberto da empresa da tarefa (as duas empresas, sem filtro)", () => {
    assert.equal(hrefDoAtalhoDeLancamentos("waze"), "/financeiro/lancamentos?empresa=waze");
    assert.equal(hrefDoAtalhoDeLancamentos("ambas"), "/financeiro/lancamentos");
    assert.equal(f({ empresa: "waze" }).status, "aberto");
  });
});

describe("textos da lista e do quadro", () => {
  it("o total do cabeçalho e as abas", () => {
    assert.deepEqual([...ABAS_DE_STATUS], ["aberto", "atraso", "pagos", "todos"]);
    assert.equal(totalDaLista("aberto", 59), "59 em aberto");
    assert.equal(totalDaLista("pagos", 1), "1 pago");
    assert.equal(totalDaLista("todos", 1200), "1.200 lançamentos");
  });

  it("valor curto e a frase dos totais, sem o lado que não existe", () => {
    assert.equal(valorCurtoDaTela("359602.00"), "R$ 359,6 mil");
    assert.equal(valorCurtoDaTela("1250000"), "R$ 1,3 mi");
    assert.equal(valorCurtoDaTela("640"), "R$ 640");
    assert.equal(fraseDosTotais({ entradas: "359602.00", saidas: "155736.52" }), "R$ 359,6 mil em entradas · R$ 155,7 mil em saídas");
    assert.equal(fraseDosTotais({ entradas: "0", saidas: "8940" }), "R$ 8,9 mil em saídas");
    assert.equal(totalDaColuna({ totalEntradas: "0", totalSaidas: "48200" }), "− R$ 48,2 mil");
    assert.equal(totalDaColuna({ totalEntradas: "284100", totalSaidas: "32000" }), "+ R$ 252,1 mil");
  });

  it("valor com sinal: saída com menos, entrada com mais", () => {
    assert.equal(valorComSinal({ tipo: "saida", valor: "27350.00" }), "− R$ 27.350,00");
    assert.equal(valorComSinal({ tipo: "entrada", valor: "12390" }), "+ R$ 12.390,00");
    assert.equal(valorComSinal({ tipo: "saida", valor: "8940.00" }, true), "− R$ 8.940");
  });

  it("selo de status e coluna Vencimento", () => {
    const base = { tipo: "saida", etapa: "aprovada", cancelado: false, prazo: { situacao: "no_prazo", dias: 7 }, liquidadoEm: null, vencimento: "2026-12-28" } as const;
    assert.deepEqual(statusDoLancamento({ ...base, prazo: { situacao: "vencido", dias: -17 } }), { rotulo: "Em atraso", tom: "atraso" });
    assert.deepEqual(statusDoLancamento(base), { rotulo: "Pendente", tom: "pendente" });
    assert.deepEqual(statusDoLancamento({ ...base, etapa: "aberta" }), { rotulo: "Para aprovar", tom: "aprovar" });
    assert.equal(statusDoLancamento({ ...base, etapa: "paga", prazo: null }).rotulo, "Pago");
    assert.equal(statusDoLancamento({ ...base, tipo: "entrada", etapa: "recebida", prazo: null }).rotulo, "Recebido");
    assert.equal(statusDoLancamento({ ...base, cancelado: true }).rotulo, "Cancelado");
    assert.deepEqual(vencimentoDaLinha({ ...base, prazo: { situacao: "vencido", dias: -17 }, vencimento: "2026-12-04" }), { data: "4 dez", relativo: "há 17 dias", tom: "perigo" });
    assert.deepEqual(vencimentoDaLinha({ ...base, prazo: { situacao: "vence_hoje", dias: 0 } }), { data: "28 dez", relativo: "hoje", tom: null });
    assert.equal(vencimentoDaLinha(base).relativo, "em 7 dias");
    assert.equal(vencimentoDaLinha({ ...base, prazo: { situacao: "no_prazo", dias: 1 } }).relativo, "amanhã");
  });

  it("título e apoio: a despesa leva a descrição e o fornecedor; a receita, o cliente e a descrição", () => {
    assert.deepEqual(tituloEApoio({ tipo: "saida", descricao: "Kit solar", favorecido: { nome: "Solarvolt" } as never, competencia: null }), { titulo: "Kit solar", apoio: "Solarvolt" });
    assert.deepEqual(tituloEApoio({ tipo: "entrada", descricao: "", favorecido: { nome: "Padaria" } as never, competencia: "2026-12" }), { titulo: "Padaria", apoio: "Gestão dez/2026" });
  });
});

describe("seleção e ações em lote", () => {
  const despesa = (etapa: "aberta" | "aprovada" | "paga", extra = {}) => ({ tipo: "saida" as const, etapa, cancelado: false, comprovante: null, anexos: 0, ...extra });
  it("o texto da seleção", () => {
    assert.equal(textoDaSelecao(3, 34540), "3 selecionados · R$ 34.540");
    assert.equal(textoDaSelecao(1, 10.5), "1 selecionado · R$ 10,5");
  });
  it("exclui do pagamento em lote a conta de pedido cancelado sem entrega", () => {
    const bloqueada = despesa("aprovada", { pagamentoBloqueado: true });
    assert.equal(acoesDoLote([bloqueada], true)[0]!.habilitada, false);
    assert.equal(acoesDoLote([bloqueada, despesa("aprovada")], true)[0]!.habilitada, true);
  });
  it("cada ação diz se vale e por quê", () => {
    const [pagar, responsavel, comprovantes, aprovar] = acoesDoLote([despesa("aprovada"), despesa("aberta")], true);
    assert.deepEqual([pagar!.habilitada, responsavel!.habilitada, comprovantes!.habilitada, aprovar!.habilitada], [true, true, false, true]);
    assert.equal(comprovantes!.motivo, "Nenhum item escolhido tem comprovante.");
    const naoGerente = acoesDoLote([despesa("aberta")], false);
    assert.deepEqual([naoGerente[0]!.habilitada, naoGerente[3]!.habilitada, naoGerente[3]!.motivo], [false, false, "Só a Gerente aprova."]);
    assert.equal(acoesDoLote([despesa("paga")], true)[2]!.habilitada, true);
    assert.equal(acoesDoLote([despesa("aprovada", { comprovante: { nome: "x.pdf", tamanho: 1 } })], true)[2]!.habilitada, true);
  });
});

describe("lançamentos: a ordem de sempre aparece no cabeçalho", () => {
  it("em aberto, para aprovar e em atraso já vêm por vencimento crescente; o primeiro clique inverte e o segundo volta", () => {
    assert.deepEqual(ordemEfetiva(f({})), { ordem: "vencimento", direcao: "asc" });
    assert.deepEqual(ordemEfetiva(f({ status: "atraso" })), { ordem: "vencimento", direcao: "asc" });
    assert.equal(ordemEfetiva(f({ status: "pagos" })).ordem, undefined);
    const a = comOrdem(f({}), "vencimento");
    assert.deepEqual([a.ordem, a.direcao], ["vencimento", "desc"]);
    assert.equal(comOrdem(a, "vencimento").ordem, undefined);
  });
});
