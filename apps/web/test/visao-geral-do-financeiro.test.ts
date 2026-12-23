import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contasDoCartao, diaCurto, diaPorExtenso, MEDIDAS_DESKTOP, nomeDaContaSemEmpresa, partesDasContas, pontosDoGrafico, porcentagem, prazoDaUltimaPendente, prazoPorExtenso, textoDoRestanteDasTarefas, valorCompacto } from "../app/lib/visao-geral-do-financeiro.ts";

describe("textos da Visão geral", () => {
  it("valor curto: mil com uma casa, milhão com duas", () => {
    assert.equal(valorCompacto("687300.00"), "R$ 687,3 mil");
    assert.equal(valorCompacto("96500.50", true), "96,5 mil");
    assert.equal(valorCompacto("1240000"), "R$ 1,24 mi");
    assert.equal(valorCompacto("812.40"), "R$ 812");
  });

  it("dias e prazos em português", () => {
    assert.equal(diaPorExtenso("2026-12-28"), "28 de dezembro");
    assert.equal(diaCurto("2026-11-30"), "30 nov");
    assert.equal(prazoPorExtenso("2026-11-30", "2026-12-21"), "há 21 dias");
    assert.equal(prazoPorExtenso("2026-12-20", "2026-12-21"), "há 1 dia");
    assert.equal(prazoPorExtenso("2026-12-21", "2026-12-21"), "hoje");
    assert.equal(prazoPorExtenso("2026-12-22", "2026-12-21"), "amanhã");
    assert.equal(prazoPorExtenso("2026-12-26", "2026-12-21"), "em 5 dias");
  });

  it("o restante das tarefas", () => {
    assert.equal(textoDoRestanteDasTarefas(9, "18:00"), "9 até as 18:00");
    assert.equal(textoDoRestanteDasTarefas(0, null), "Tudo concluído");
    assert.equal(porcentagem(2, 11), 18);
    assert.equal(porcentagem(0, 0), 0);
  });

  it("o horário do 'até as' é o da última pendente (o maior), mesmo fora de ordem e em dias diferentes", () => {
    assert.equal(prazoDaUltimaPendente(["2026-12-21T22:00:00.000Z", "2026-12-21T16:00:00.000Z", "2026-12-21T17:00:00.000Z"]), "2026-12-21T22:00:00.000Z");
    // 18:00 de hoje em Manaus (22:00Z) é depois de 13:00 de ontem (17:00Z), seja qual for a ordem em que vieram.
    assert.equal(prazoDaUltimaPendente(["2026-12-20T17:00:00.000Z", "2026-12-21T22:00:00.000Z"]), "2026-12-21T22:00:00.000Z");
    assert.equal(prazoDaUltimaPendente([]), null);
  });

  it("conta sem a empresa repetida no nome", () => {
    assert.equal(nomeDaContaSemEmpresa("Itaú Plugga", "Plugga"), "Itaú");
    assert.equal(nomeDaContaSemEmpresa("Banco do Brasil · Waze", "Waze"), "Banco do Brasil");
    assert.equal(nomeDaContaSemEmpresa("Plugga", "Plugga"), "Plugga");
  });

  it("a barra das contas soma 100 e ignora saldo negativo", () => {
    const partes = partesDasContas([300, 200, -50, 0]);
    assert.equal(Math.round(partes.reduce((a, b) => a + b, 0)), 100);
    assert.equal(partes[2], 0);
    assert.deepEqual(partesDasContas([0, -1]), [0, 0]);
  });
});

describe("gráfico do caixa", () => {
  const caixa = {
    hoje: "2026-12-21",
    dias: [
      { dia: null, entradas: "100.00", saidas: "50.00", saldo: "1000.00" },
      { dia: "2026-12-21", entradas: "0.00", saidas: "0.00", saldo: "1000.00" },
      { dia: "2026-12-22", entradas: "25.00", saidas: "0.00", saldo: "1025.00" },
      { dia: "2026-12-23", entradas: "0.01", saidas: "5.00", saldo: "1020.01" },
    ],
  };
  const pontos = pontosDoGrafico(caixa, { largura: 400, ...MEDIDAS_DESKTOP });

  it("rotula Vencidos, Hoje e o número do dia, e divide a largura em colunas iguais", () => {
    assert.deepEqual(pontos.map((p) => p.rotulo), ["Vencidos", "Hoje", "22", "23"]);
    assert.equal(pontos[1]!.titulo, "Hoje, 21 de dezembro");
    assert.deepEqual(pontos.map((p) => p.centro), [50, 150, 250, 350]);
  });

  it("a mesma escala para entradas e saídas, e valor que existe nunca some", () => {
    // A escala vem dos dias de hoje em diante (maior entrada 25, nenhuma saída acima de 5): 170 px para 25 de entrada.
    assert.equal(pontos[2]!.alturaDeEntradas, MEDIDAS_DESKTOP.alturaDeCima);
    assert.equal(pontos[3]!.alturaDeSaidas, 34);
    // Os vencidos (100 de entrada, 50 de saída) passam do espaço: ficam no limite, sem achatar os dias.
    assert.equal(pontos[0]!.alturaDeEntradas, MEDIDAS_DESKTOP.alturaDeCima);
    assert.equal(pontos[0]!.alturaDeSaidas, MEDIDAS_DESKTOP.alturaDeBaixo);
    assert.equal(pontos[1]!.alturaDeEntradas, 0);
    assert.equal(pontos[3]!.alturaDeEntradas, MEDIDAS_DESKTOP.alturaMinima);
  });

  it("a linha de saldo sobe com o saldo, dentro da faixa", () => {
    assert.equal(pontos[2]!.yDoSaldo, MEDIDAS_DESKTOP.yMin);
    assert.ok(pontos[0]!.yDoSaldo! > pontos[2]!.yDoSaldo!);
    assert.ok(pontos.every((p) => p.yDoSaldo! >= MEDIDAS_DESKTOP.yMin && p.yDoSaldo! <= MEDIDAS_DESKTOP.yMax));
  });

  it("sem saldo (só um tipo de acesso), não há linha", () => {
    const sem = pontosDoGrafico({ hoje: caixa.hoje, dias: caixa.dias.map((d) => ({ ...d, entradas: null, saldo: null })) }, { largura: 400, ...MEDIDAS_DESKTOP });
    assert.ok(sem.every((p) => p.saldo === null && p.yDoSaldo === null && p.alturaDeEntradas === 0));
  });
});

describe("saldo nas contas: quatro e o resto", () => {
  it("mostra os quatro maiores saldos e diz quantas ficaram de fora", () => {
    const contas = ["10.00", "-5.00", "300.00", "40.00", "20.00", "1.00"].map((saldo) => ({ saldo }));
    const r = contasDoCartao(contas);
    assert.deepEqual(r.mostradas.map((c) => c.saldo), ["300.00", "40.00", "20.00", "10.00"]);
    assert.equal(r.restantes.length, 2);
  });
  it("com até quatro contas não sobra nenhuma", () => assert.equal(contasDoCartao([{ saldo: "1.00" }]).restantes.length, 0));
});
