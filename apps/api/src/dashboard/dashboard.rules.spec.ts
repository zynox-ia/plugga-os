import { describe, expect, it } from "vitest";

import { entregueNoPrazo, percentual, resultadoDoMes, semanaDeTrabalho, slaMedioEmDias, trimestreDe, ultimosMeses } from "./dashboard.rules";

const manaus = (dia: string, hora = "12:00") => new Date(`${dia}T${hora}:00-04:00`);

describe("regras do Dashboard", () => {
  it("monta os seis meses e atravessa o ano", () => {
    expect(ultimosMeses("2026-02-10")).toEqual(["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
  });

  it("a semana vai de segunda a sábado, e o domingo fica na semana que acabou", () => {
    expect(semanaDeTrabalho("2026-12-23")).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    expect(semanaDeTrabalho("2026-12-27")[0]).toBe("2026-12-21");
  });

  it("delimita o trimestre", () => {
    expect(trimestreDe("2026-11-05")).toEqual({ inicio: "2026-10-01", fim: "2026-12-31" });
  });

  it("zero é zero e sem base não há percentual", () => {
    expect(percentual(0, 4)).toBe(0);
    expect(percentual(1, 3)).toBe(33.3);
    expect(percentual(0, 0)).toBeNull();
  });

  it("calcula EBITDA e margem só com todas as despesas classificadas", () => {
    const despesas = [
      { valor: 500, classe: "operacional" as const },
      { valor: 100, classe: "imposto" as const },
      { valor: 50, classe: "juros" as const },
      { valor: 50, classe: "depreciacao" as const },
    ];
    expect(resultadoDoMes(1000, despesas)).toEqual({ ebitda: 50, margemLiquida: 30 });
    expect(resultadoDoMes(1000, [...despesas, { valor: 1, classe: null }])).toEqual({ ebitda: null, margemLiquida: null });
    expect(resultadoDoMes(0, despesas)).toEqual({ ebitda: null, margemLiquida: null });
  });

  it("no prazo vale o dia-limite inteiro em Manaus", () => {
    expect(entregueNoPrazo({ prazo: manaus("2026-12-10", "00:00"), concluidaEm: manaus("2026-12-10", "23:59") })).toBe(true);
    expect(entregueNoPrazo({ prazo: manaus("2026-12-10", "00:00"), concluidaEm: manaus("2026-12-11", "00:01") })).toBe(false);
  });

  it("SLA é a média de dias entre abrir e concluir", () => {
    expect(slaMedioEmDias([])).toBeNull();
    expect(slaMedioEmDias([
      { abertaEm: manaus("2026-12-01", "23:00"), concluidaEm: manaus("2026-12-04", "01:00") },
      { abertaEm: manaus("2026-12-10"), concluidaEm: manaus("2026-12-10", "18:00") },
    ])).toBe(1.5);
  });
});
