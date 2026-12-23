import assert from "node:assert/strict";
import { test } from "node:test";

import type { CompraDoProjeto, EntradaDoProjeto, MaterialDoProjeto, SaidaDoProjeto } from "@plugga/shared";

import {
  anelDoOrcamento,
  arcosDoMeioCirculo,
  categoriaDaSaida,
  custoDaUnidade,
  distribuirRiscos,
  enderecoDoProjeto,
  entradasDaLista,
  etapasDasCompras,
  faixaDeEntradas,
  faixaDeSaidas,
  fatiasDoMaterial,
  nomeDoArquivoBaixado,
  paraCentavos,
  partesDoResultado,
  proximosVencimentos,
  quantidadeLegivel,
  quantosRiscosCabem,
  reais,
  saidasDaLista,
  situacaoDaConta,
  somaDaSelecao,
  subtituloDoPedido,
  textoDaSelecao,
  tracosDaEtapa,
} from "./detalhes-do-projeto.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const entrada = (n: number, valor: string, situacao: EntradaDoProjeto["situacao"], vencimento: string): EntradaDoProjeto => ({
  id: id(n), codigo: `CR-${String(n).padStart(4, "0")}`, descricao: `Parcela ${n}`, vencimento, recebidaEm: situacao === "recebida" ? vencimento : null, situacao, valor, cobrado: valor, observacao: null,
});

const saida = (n: number, valor: string, situacao: SaidaDoProjeto["situacao"], vencimento: string, grupo: SaidaDoProjeto["grupo"] = "material"): SaidaDoProjeto => ({
  id: id(n), codigo: `CP-${String(n).padStart(4, "0")}`, descricao: `Conta ${n}`, favorecido: "Fornecedor", grupo, categoria: grupo === "a_classificar" ? null : { id: id(900 + n), codigo: "1.1", nome: "Categoria" },
  vencimento, pagaEm: situacao === "paga" ? vencimento : null, situacao, valor, origem: { tipo: "avulsa" }, observacao: null, notaId: null,
});

const material = (n: number, itemId: number, nome: string, valor: string): MaterialDoProjeto => ({
  id: id(n), item: `EST-${itemId}`, nome, quantidade: "10", unidade: "un", custoUnitario: "1", valor, data: "2026-11-14", registradaPor: null, itemId: id(500 + itemId),
  categoria: null, disponivel: "5", minimo: null, situacaoDoEstoque: "normal", custoMedioDoItem: "1",
});

const compra = (n: number, etapa: CompraDoProjeto["etapa"], valor: string | null): CompraDoProjeto => ({ id: id(n), codigo: `PC-${n}`, titulo: `Pedido ${n}`, fornecedor: null, etapa, valor, custo: { tipo: "ainda_sem_conta" } });

test("o decimal da API vira centavos sem ponto flutuante", () => {
  assert.equal(paraCentavos("1234.50"), 123450);
  assert.equal(paraCentavos("7"), 700);
  assert.equal(paraCentavos("-12.3"), -1230);
  assert.equal(paraCentavos("0.07"), 7);
  assert.equal(paraCentavos("19.999"), 1999);
  assert.throws(() => paraCentavos("abc"));
});

test("reais mostra reais cheios sem centavos e o negativo com o sinal de menos", () => {
  assert.equal(reais(2180000), "R$ 21.800");
  assert.equal(reais(2180050), "R$ 21.800,50");
  assert.equal(reais(0), "R$ 0");
  assert.equal(reais(-945000), "− R$ 9.450");
  assert.equal(reais(5), "R$ 0,05");
});

test("custo da unidade e quantidade seguem o que a API guardou", () => {
  assert.equal(custoDaUnidade("7.5"), "R$ 7,50 cada");
  assert.equal(custoDaUnidade("200"), "R$ 200,00 cada");
  assert.equal(custoDaUnidade("0.1234"), "R$ 0,1234 cada");
  assert.equal(quantidadeLegivel("800", "m"), "800 m");
  assert.equal(quantidadeLegivel("1250.5", "m"), "1.250,5 m");
});

test("a situação da conta separa pendente, atrasada e quitada", () => {
  assert.deepEqual(situacaoDaConta("entrada", { situacao: "recebida", vencimento: "2026-11-30" }, "2026-12-21"), { rotulo: "Recebida", tom: "concluida" });
  assert.deepEqual(situacaoDaConta("saida", { situacao: "paga", vencimento: "2026-11-30" }, "2026-12-21"), { rotulo: "Paga", tom: "concluida" });
  assert.deepEqual(situacaoDaConta("saida", { situacao: "a_pagar", vencimento: "2026-12-28" }, "2026-12-21"), { rotulo: "Pendente", tom: "pendente" });
  assert.deepEqual(situacaoDaConta("entrada", { situacao: "a_receber", vencimento: "2026-12-20" }, "2026-12-21"), { rotulo: "Atrasada", tom: "atrasada" });
  assert.deepEqual(situacaoDaConta("entrada", { situacao: "a_receber", vencimento: "2026-12-21" }, "2026-12-21"), { rotulo: "Pendente", tom: "pendente" });
});

test("a lista põe o em aberto primeiro (o mais próximo) e o quitado depois (o mais recente), sem a cancelada", () => {
  const lista = entradasDaLista([
    entrada(1, "65000.00", "recebida", "2026-09-30"),
    entrada(2, "64000.00", "recebida", "2026-11-30"),
    entrada(3, "1.00", "cancelada", "2026-12-01"),
    entrada(4, "32000.00", "a_receber", "2026-12-30"),
    entrada(5, "10.00", "a_receber", "2026-12-10"),
  ]);
  assert.deepEqual(lista.map((e) => e.id), [id(5), id(4), id(2), id(1)]);
  const saidas = saidasDaLista([saida(1, "10.00", "paga", "2026-11-20"), saida(2, "10.00", "a_pagar", "2027-01-05"), saida(3, "10.00", "a_pagar", "2026-12-28")]);
  assert.deepEqual(saidas.map((s) => s.id), [id(3), id(2), id(1)]);
});

test("a faixa das entradas soma recebido e a receber e ignora a cancelada", () => {
  const f = faixaDeEntradas([entrada(1, "193000.00", "recebida", "2026-09-30"), entrada(2, "32000.00", "a_receber", "2026-12-30"), entrada(3, "999.00", "cancelada", "2026-12-30")]);
  assert.deepEqual(f, { recebido: 19300000, aReceber: 3200000, contrato: 22500000 });
});

test("o contrato da faixa é o cobrado na parcial, no desconto, nos juros, na antiga recebida a menor e sem a cancelada", () => {
  const recebida = (n: number, valor: string) => ({ ...entrada(n, valor, "recebida", "2026-09-30"), recebido: valor, cobrado: "1000.00" });
  const parcial = { ...entrada(1, "600.00", "a_receber", "2026-12-30"), recebido: "400.00", cobrado: "1000.00" };
  assert.deepEqual(faixaDeEntradas([parcial]), { recebido: 40000, aReceber: 60000, contrato: 100000 });
  const desconto = recebida(2, "950.00");
  assert.deepEqual(faixaDeEntradas([desconto]), { recebido: 95000, aReceber: 0, contrato: 100000 });
  // Com juros o recebido passa do contrato.
  const juros = recebida(3, "1030.00");
  assert.deepEqual(faixaDeEntradas([juros]), { recebido: 103000, aReceber: 0, contrato: 100000 });
  const antigaAMenor = recebida(4, "900.00");
  assert.deepEqual(faixaDeEntradas([antigaAMenor]), { recebido: 90000, aReceber: 0, contrato: 100000 });
  const cancelada = entrada(5, "1000.00", "cancelada", "2026-12-30");
  assert.deepEqual(faixaDeEntradas([parcial, desconto, juros, antigaAMenor, cancelada]), { recebido: 328000, aReceber: 60000, contrato: 400000 });
});

test("a faixa das saídas soma por grupo, só os grupos com valor, e separa o pago", () => {
  const f = faixaDeSaidas([
    saida(1, "153000.00", "paga", "2026-11-20", "material"),
    saida(2, "17450.00", "a_pagar", "2026-12-30", "mao_de_obra"),
    saida(3, "9200.00", "paga", "2026-11-02", "servicos"),
    saida(4, "500.00", "cancelada", "2026-11-02", "locacao"),
    saida(5, "100.00", "a_pagar", "2026-12-02", "a_classificar"),
  ]);
  assert.equal(f.total, 17975000);
  assert.equal(f.pagas, 16220000);
  assert.deepEqual(f.grupos.map((g) => [g.grupo, g.valor]), [["material", 15300000], ["mao_de_obra", 1745000], ["servicos", 920000], ["a_classificar", 10000]]);
});

test("a categoria da saída vem do plano de contas; sem categoria, A classificar", () => {
  assert.equal(categoriaDaSaida(saida(1, "1.00", "paga", "2026-01-01")), "Categoria");
  assert.equal(categoriaDaSaida(saida(2, "1.00", "paga", "2026-01-01", "a_classificar")), "A classificar");
});

test("os riscos cabem na largura como no desenho: 676 px, 113 riscos", () => {
  assert.equal(quantosRiscosCabem(676), 113);
  assert.equal(quantosRiscosCabem(560), 94);
  assert.equal(quantosRiscosCabem(0), 0);
  assert.equal(quantosRiscosCabem(3), 0);
  assert.equal(quantosRiscosCabem(10), 2);
});

test("a distribuição dos riscos soma sempre o total e não deixa sumir quem tem valor", () => {
  assert.deepEqual(distribuirRiscos([19300000, 3200000], 113), [97, 16]);
  assert.equal(distribuirRiscos([19300000, 3200000], 113).reduce((a, b) => a + b, 0), 113);
  assert.deepEqual(distribuirRiscos([1, 1000000], 50), [1, 49]);
  assert.deepEqual(distribuirRiscos([0, 5, 0], 10), [0, 10, 0]);
  assert.deepEqual(distribuirRiscos([0, 0], 10), [0, 0]);
  assert.deepEqual(distribuirRiscos([5, 5], 0), [0, 0]);
  assert.deepEqual(distribuirRiscos([-5, 5], 4), [0, 4]);
});

test("o gráfico do resultado mostra a sobra, ou a falta quando o gasto passou do recebido", () => {
  assert.deepEqual(partesDoResultado(17120000, 19300000), { gasto: 17120000, sobra: 2180000, falta: 0 });
  assert.deepEqual(partesDoResultado(3145000, 2200000), { gasto: 2200000, sobra: 0, falta: 945000 });
  assert.deepEqual(partesDoResultado(0, 0), { gasto: 0, sobra: 0, falta: 0 });
});

const projetoComOrcamento = (orcamento: string | null, gasto: string, aPagar: string, comprometido: string, percentual: number, estourou: boolean) => ({
  orcamento,
  resumo: { gasto, aPagar, comprometido, orcamentoConsumido: orcamento === null ? null : { percentual, estourou } },
}) as unknown as Parameters<typeof anelDoOrcamento>[0];

test("o anel do orçamento: estourado mostra o quanto passou e as fatias cabem em 100%", () => {
  const anel = anelDoOrcamento(projetoComOrcamento("190000.00", "171200.00", "27350.00", "198550.00", 105, true))!;
  assert.equal(anel.percentual, 105);
  assert.equal(anel.estourou, true);
  assert.equal(anel.acima, 855000);
  assert.equal(anel.livre, 0);
  assert.ok(Math.abs(anel.saiu - 90.1052) < 0.001);
  assert.ok(Math.abs(anel.saiu + anel.aPagar - 100) < 1e-9, "o a pagar completa o anel");
});

test("o anel do orçamento dentro do limite deixa o resto livre; sem orçamento, nulo", () => {
  const anel = anelDoOrcamento(projetoComOrcamento("100000.00", "30000.00", "20000.00", "50000.00", 50, false))!;
  assert.equal(anel.livre, 5000000);
  assert.equal(anel.acima, 0);
  assert.equal(anel.saiu, 30);
  assert.equal(anel.aPagar, 20);
  assert.equal(anelDoOrcamento(projetoComOrcamento(null, "1.00", "0.00", "1.00", 0, false)), null);
  assert.equal(anelDoOrcamento(projetoComOrcamento("0.00", "1.00", "0.00", "1.00", 0, false)), null);
});

test("os próximos vencimentos só trazem o em aberto, do mais próximo ao mais distante, com teto", () => {
  const contas = [
    saida(1, "100.00", "paga", "2026-11-01"),
    saida(2, "18400.00", "a_pagar", "2026-12-28"),
    saida(3, "8950.00", "a_pagar", "2027-01-05"),
    saida(4, "10.00", "cancelada", "2026-12-01"),
    saida(5, "5.00", "a_pagar", "2026-12-10"),
  ];
  const r = proximosVencimentos(contas, 2);
  assert.equal(r.total, 3);
  assert.deepEqual(r.itens.map((i) => i.id), [id(5), id(2)]);
  assert.equal(r.itens[1]!.valor, 1840000);
});

test("o material por item soma o mesmo item, ordena do maior ao menor e junta o excedente em Outros", () => {
  const r = fatiasDoMaterial([material(1, 1, "Cabo solar", "6000.00"), material(2, 2, "Eletroduto", "2600.00"), material(3, 3, "Disjuntor", "2000.00"), material(4, 4, "Conector", "1800.00"), material(5, 1, "Cabo solar", "0.00")]);
  assert.equal(r.total, 1240000);
  assert.equal(r.itens, 4);
  assert.deepEqual(r.fatias.map((f) => [f.nome, f.percentual]), [["Cabo solar", 48], ["Eletroduto", 21], ["Disjuntor", 16], ["Conector", 15]]);
  const mais = fatiasDoMaterial([material(1, 1, "A", "50.00"), material(2, 2, "B", "40.00"), material(3, 3, "C", "30.00"), material(4, 4, "D", "20.00"), material(5, 5, "E", "10.00")]);
  assert.deepEqual(mais.fatias.map((f) => f.nome), ["A", "B", "C", "Outros"]);
  assert.equal(mais.fatias[3]!.valor, 3000);
  assert.equal(mais.itens, 5);
  assert.deepEqual(fatiasDoMaterial([]).fatias, []);
});

test("os arcos do meio círculo ocupam 180° e um item só fecha sem vão", () => {
  const arcos = arcosDoMeioCirculo([48, 21, 16, 15], 150, 106);
  assert.equal(arcos.length, 4);
  for (const a of arcos) assert.match(a.d, /^M .* Z$/);
  assert.equal(arcosDoMeioCirculo([0, 0], 150, 106).length, 0);
  const um = arcosDoMeioCirculo([10], 150, 106);
  assert.equal(um.length, 1);
  assert.match(um[0]!.d, /^M 0\.00 150\.00 A 150 150 0 0 1 300\.00 150\.00/);
});

test("as etapas das compras somam pedidos e valor por etapa, na ordem das 7", () => {
  const r = etapasDasCompras([compra(1, "cotacoes", "2300.00"), compra(2, "pagamento", "18400.00"), compra(3, "concluido", "38600.00"), compra(4, "concluido", "96000.00"), compra(5, "pedido_gerado", null)]);
  assert.equal(r.etapas.length, 7);
  assert.deepEqual(r.etapas.map((e) => e.rotulo), ["Pedido", "Estoque", "Cotações", "Aprovação", "Pagamento", "Retirada", "Concluído"]);
  assert.deepEqual(r.etapas.map((e) => e.pedidos), [1, 0, 1, 0, 1, 0, 2]);
  assert.equal(r.etapas[6]!.valor, 13460000);
  assert.equal(r.etapas[0]!.valor, 0);
  assert.equal(r.total, 15530000);
  assert.equal(r.pedidos, 5);
});

test("a barra do pedido enche até a etapa atual", () => {
  assert.equal(tracosDaEtapa("pedido_gerado"), 1);
  assert.equal(tracosDaEtapa("cotacoes"), 3);
  assert.equal(tracosDaEtapa("concluido"), 7);
  assert.equal(subtituloDoPedido({ codigo: "PC-0058", fornecedor: null }), "PC-0058 · Fornecedor a definir");
  assert.equal(subtituloDoPedido({ codigo: "PC-0051", fornecedor: "Metal Norte" }), "PC-0051 · Metal Norte");
});

test("a seleção soma só o que está marcado e fala no singular", () => {
  const linhas = [saida(1, "18400.00", "a_pagar", "2026-12-28"), saida(2, "8950.00", "a_pagar", "2027-01-05"), saida(3, "1.00", "paga", "2026-11-01")];
  assert.equal(somaDaSelecao(linhas, [id(1), id(2), id(99)]), 2735000);
  assert.equal(somaDaSelecao(linhas, []), 0);
  assert.equal(textoDaSelecao(1), "1 selecionada");
  assert.equal(textoDaSelecao(2), "2 selecionadas");
});

test("o nome do arquivo baixado vem do servidor e cai no padrão sem cabeçalho", () => {
  assert.equal(nomeDoArquivoBaixado('attachment; filename="contas-projeto.pdf"', "x.pdf"), "contas-projeto.pdf");
  assert.equal(nomeDoArquivoBaixado("attachment; filename*=UTF-8''contas%20do%20projeto.csv", "x.csv"), "contas do projeto.csv");
  assert.equal(nomeDoArquivoBaixado(null, "x.pdf"), "x.pdf");
});


test("o endereço do projeto leva o id e a aba (a Visão geral é a padrão)", () => {
  assert.equal(enderecoDoProjeto(id(1)), `/financeiro/centro-de-custo?projeto=${id(1)}`);
  assert.equal(enderecoDoProjeto(id(1), "visao-geral"), `/financeiro/centro-de-custo?projeto=${id(1)}`);
  assert.equal(enderecoDoProjeto(id(1), "saidas"), `/financeiro/centro-de-custo?projeto=${id(1)}&aba=saidas`);
});
