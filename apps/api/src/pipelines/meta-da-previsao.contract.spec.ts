import { forecastGoalSchema, setForecastGoalRequestSchema } from "@plugga/shared";
import { describe, expect, it } from "vitest";

describe("contrato da meta da previsão", () => {
  it("aceita decimal positivo, e nulo ou vazio removem a meta", () => {
    expect(setForecastGoalRequestSchema.parse({ quarterlyGoal: "4400000" }).quarterlyGoal).toBe("4400000");
    expect(setForecastGoalRequestSchema.parse({ quarterlyGoal: "4400000.50" }).quarterlyGoal).toBe("4400000.50");
    expect(setForecastGoalRequestSchema.parse({ quarterlyGoal: null }).quarterlyGoal).toBeNull();
    expect(setForecastGoalRequestSchema.parse({ quarterlyGoal: "  " }).quarterlyGoal).toBeNull();
  });

  it("recusa zero, negativo, texto, mais de duas casas, 13 dígitos, campo ausente e campos extras", () => {
    for (const quarterlyGoal of ["0", "0.00", "-5", "abc", "10.123", "1000000000000", 4400000]) {
      expect(setForecastGoalRequestSchema.safeParse({ quarterlyGoal }).success, String(quarterlyGoal)).toBe(false);
    }
    expect(setForecastGoalRequestSchema.safeParse({}).success).toBe(false);
    expect(setForecastGoalRequestSchema.safeParse({ quarterlyGoal: "1", companyId: "waze" }).success).toBe(false);
  });

  it("a meta lida só existe para as empresas do catálogo", () => {
    const meta = { companyId: "waze", quarterlyGoal: null, updatedAt: null, updatedBy: null, canConfigure: false };
    expect(forecastGoalSchema.safeParse(meta).success).toBe(true);
    expect(forecastGoalSchema.safeParse({ ...meta, companyId: "outra" }).success).toBe(false);
  });
});
