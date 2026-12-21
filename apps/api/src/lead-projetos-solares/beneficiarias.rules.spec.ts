import { describe, expect, it } from "vitest";
import { validarBeneficiarias } from "./beneficiarias.rules";

describe("beneficiárias do projeto solar", () => {
  it("aceita a beneficiária nova só com o código", () => {
    expect(() => validarBeneficiarias([{ id: "nova", code: "123" }], [])).not.toThrow();
    expect(() => validarBeneficiarias([{ id: "nova", code: "123", averageConsumptionKwh: "100" }], [])).not.toThrow();
    expect(() => validarBeneficiarias([{ id: "antiga", code: "123" }], [{ id: "antiga", code: "123" }])).not.toThrow();
  });

  it("não deixa apagar o consumo já informado da mesma UC", () => {
    expect(() => validarBeneficiarias([{ id: "a", code: "123" }], [{ id: "a", code: "123", averageConsumptionKwh: "100" }])).toThrow(/consumo/i);
    // Trocar o código é outra UC.
    expect(() => validarBeneficiarias([{ id: "a", code: "456" }], [{ id: "a", code: "123", averageConsumptionKwh: "100" }])).not.toThrow();
  });
});
