import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { estadoPelasBaixas, etapaAoReabrir, planejarBaixa, planejarEstorno, problemaDoSaldoEsperado, recebimentoACorrigir, resumirBaixas, type BaixaDaCobranca } from "./baixas.rules";

const d = (v: string) => new Prisma.Decimal(v);
const dia = (n: number) => new Date(Date.UTC(2026, 11, n, 4));
let n = 0;
const baixa = (valor: string, extra: Partial<BaixaDaCobranca> = {}): BaixaDaCobranca => ({
  id: `b${(n += 1)}`, tipo: "recebimento", valor: d(valor), dia: dia(10), contaCorrenteId: "c1", recebimentoId: null, conciliadaEm: null, conciliadaPorId: null,
  registradaEm: dia(10), registradaPorId: "p1", estornadaEm: null, ...extra,
});

describe("saldo da cobrança", () => {
  it("é o cobrado menos as baixas não estornadas, em decimal exato", () => {
    const r = resumirBaixas(d("0.30"), [baixa("0.10"), baixa("0.10", { tipo: "desconto" }), baixa("0.05", { estornadaEm: dia(11) })]);
    expect([r.recebido.toFixed(2), r.abatido.toFixed(2), r.saldo.toFixed(2), r.ativas.length]).toEqual(["0.10", "0.10", "0.10", 2]);
  });

  it("o recebido a mais não vira saldo negativo", () => {
    expect(resumirBaixas(d("100"), [baixa("110")]).saldo.toFixed(2)).toBe("0.00");
  });
});

describe("recebimento contra o saldo", () => {
  it("igual quita, e o maior também, inteiro (juros e multa), sem pedir nada", () => {
    expect(planejarBaixa(d("100"), d("100"), d("100"), undefined)).toMatchObject({ quita: true, abatimentos: [] });
    const maior = planejarBaixa(d("100"), d("100"), d("103.50"), undefined);
    expect(maior).toMatchObject({ quita: true, abatimentos: [] });
    expect("recebimento" in maior && maior.recebimento.toFixed(2)).toBe("103.50");
  });

  it("menor sem dizer o que é a diferença é recusado no campo valor, com o saldo e o que falta", () => {
    expect(planejarBaixa(d("1000"), d("1000"), d("999.99"), undefined)).toEqual({
      codigo: "REQUISICAO_INVALIDA", campo: "valor",
      mensagem: "O valor é menor que o saldo de R$ 1.000,00: faltam R$ 0,01. Informe se o restante continua a receber ou se é desconto ou imposto retido.",
    });
  });

  it("falta receber não quita; desconto e retenção quitam com a diferença exata e o motivo", () => {
    expect(planejarBaixa(d("1000"), d("1000"), d("400"), { tipo: "falta_receber" })).toMatchObject({ quita: false, abatimentos: [] });
    for (const tipo of ["desconto", "imposto_retido"] as const) {
      const p = planejarBaixa(d("1000"), d("600"), d("559.95"), { tipo, motivo: "ISS 5%" });
      expect(p).toMatchObject({ quita: true, abatimentos: [{ tipo, motivo: "ISS 5%" }] });
      expect("abatimentos" in p && p.abatimentos[0]?.valor.toFixed(2)).toBe("40.05");
    }
  });

  it("erro de digitação acerta o cobrado para fechar com o recebido", () => {
    const p = planejarBaixa(d("1000"), d("600"), d("500"), { tipo: "erro_de_digitacao" });
    expect("novoCobrado" in p && p.novoCobrado?.toFixed(2)).toBe("900.00");
  });

  it("diferença informada sem diferença é recusada", () => {
    expect(planejarBaixa(d("100"), d("100"), d("100"), { tipo: "falta_receber" })).toMatchObject({ campo: "diferenca" });
  });
});

describe("saldo esperado", () => {
  it("igual passa, diferente é 409, e ausente só passa quando não é exigido", () => {
    expect(problemaDoSaldoEsperado(d("600"), "600", true)).toBeNull();
    expect(problemaDoSaldoEsperado(d("600"), "1000.00", false)).toMatchObject({ codigo: "CONFLITO_ESTADO" });
    expect(problemaDoSaldoEsperado(d("600"), undefined, false)).toBeNull();
    expect(problemaDoSaldoEsperado(d("600"), undefined, true)).toMatchObject({ codigo: "CONFLITO_ESTADO" });
  });
});

describe("estado da cobrança pelas baixas", () => {
  it("parcial fica na etapa, com o recebido e sem dia de quitação", () => {
    expect(estadoPelasBaixas(d("1000"), [baixa("400")], "enviada")).toMatchObject({ etapa: "enviada", recebidoEm: null, recebimentoRegistradoEm: null });
  });

  it("quitada vale o dia do último recebimento, mesmo registrado fora de ordem", () => {
    const e = estadoPelasBaixas(d("1000"), [baixa("400", { dia: dia(20), registradaEm: dia(20) }), baixa("600", { dia: dia(15), registradaEm: dia(21), registradaPorId: "p2" })], "enviada");
    expect(e).toMatchObject({ etapa: "recebida", recebidoEm: dia(20), recebimentoRegistradoEm: dia(21), recebimentoRegistradoPorId: "p2" });
  });

  it("só fica conciliada com todos os recebimentos conciliados; o desconto não precisa do banco", () => {
    const conciliada = { conciliadaEm: dia(22), conciliadaPorId: "p3" };
    expect(estadoPelasBaixas(d("1000"), [baixa("400", conciliada), baixa("600")], "enviada")).toMatchObject({ etapa: "recebida", conciliadoEm: null });
    expect(estadoPelasBaixas(d("1000"), [baixa("900", conciliada), baixa("100", { tipo: "desconto" })], "enviada")).toMatchObject({ etapa: "conciliada", conciliadoPorId: "p3" });
    expect(estadoPelasBaixas(d("1000"), [baixa("400", conciliada)], "enviada")).toMatchObject({ etapa: "enviada", conciliadoEm: null });
  });

  it("sem recebimento ativo volta em aberto, sem valor recebido", () => {
    expect(estadoPelasBaixas(d("1000"), [baixa("1000", { estornadaEm: dia(12) })], "gerada")).toMatchObject({ etapa: "gerada", valorRecebido: null });
  });

  it("reabre na etapa que os registros sustentam", () => {
    const nada = { enviadoEm: null, boletoRegistradoEm: null, temNota: false };
    expect([etapaAoReabrir(nada), etapaAoReabrir({ ...nada, temNota: true }), etapaAoReabrir({ ...nada, boletoRegistradoEm: dia(1) }), etapaAoReabrir({ ...nada, enviadoEm: dia(1) })])
      .toEqual(["gerada", "nf_emitida", "boleto_gerado", "enviada"]);
  });
});

describe("estorno e correção", () => {
  it("o recebimento leva junto a diferença registrada com ele, e só ela", () => {
    const [a, b] = [baixa("400"), baixa("500")];
    const deB = baixa("100", { tipo: "desconto", recebimentoId: b.id });
    const alvos = planejarEstorno([a, b, deB], b.id);
    expect(Array.isArray(alvos) && alvos.map((x) => x.id)).toEqual([b.id, deB.id]);
    expect(planejarEstorno([a, b, deB], deB.id)).toEqual([deB]);
  });

  it("recusa a de outra cobrança, a já estornada e a conciliada", () => {
    expect(planejarEstorno([], "x")).toMatchObject({ codigo: "REQUISICAO_INVALIDA" });
    const [e, c] = [baixa("1", { estornadaEm: dia(1) }), baixa("1", { conciliadaEm: dia(1) })];
    expect(planejarEstorno([e, c], e.id)).toMatchObject({ mensagem: "Esta baixa já foi estornada." });
    expect(planejarEstorno([e, c], c.id)).toMatchObject({ mensagem: expect.stringContaining("desfaça a conciliação") });
  });

  it("a correção tem de dizer qual recebimento, mesmo com um só", () => {
    const [a, b] = [baixa("400"), baixa("500")];
    expect(recebimentoACorrigir([a], undefined)).toMatchObject({ codigo: "CONFLITO_ESTADO", campo: "baixaId" });
    expect(recebimentoACorrigir([a, b], undefined)).toMatchObject({ campo: "baixaId" });
    expect(recebimentoACorrigir([a, b], b.id)).toBe(b);
  });
});
