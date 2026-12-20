import { describe, expect, it } from "vitest";
import { validarBeneficiarias } from "./beneficiarias.rules";

describe("beneficiárias do projeto solar", () => {
  it("exige consumo ao acrescentar uma beneficiária, preservando as antigas", () => {
    expect(() => validarBeneficiarias([{ id: "nova", code: "123" }], [])).toThrow(/consumo/i);
    expect(() => validarBeneficiarias([{ id: "antiga", code: "123" }], [{ id: "antiga", code: "123" }])).not.toThrow();
    expect(() => validarBeneficiarias([{ id: "nova", code: "123", averageConsumptionKwh: "100" }], [])).not.toThrow();
    expect(() => validarBeneficiarias([{ id: "nova", code: "123" }], [{ id: "nova", code: "123", averageConsumptionKwh: "100" }])).toThrow(/consumo/i);
  });
});
