import { describe, expect, it } from "vitest";
import { EstadoInvalido, RequisicaoInvalida } from "../common/errors/dominio";
import { diasParado, exigeAtividadeCancelavel, exigeRodadaAberta, idDoItemDoLote, janelaManaus, limiarDeNegocioParado, normalizarLocal, validarAgenda } from "./atividades.rules";

describe("atividades: estado, CAS e agenda", () => {
  it("recusa versão antiga e rodada encerrada antes de alterar dados", () => {
    expect(() => exigeRodadaAberta(3, 2, null)).toThrow(EstadoInvalido);
    expect(() => exigeRodadaAberta(3, 3, new Date())).toThrow(EstadoInvalido);
    expect(() => exigeRodadaAberta(3, 3, null)).not.toThrow();
  });
  it("aceita compromisso pontual e recusa fim anterior ao início depois de mesclar PATCH", () => {
    const startsAt = new Date("2026-11-09T15:00:00Z");
    expect(() => validarAgenda(startsAt, startsAt)).not.toThrow();
    expect(() => validarAgenda(startsAt, new Date("2026-11-09T14:59:59Z"))).toThrow(RequisicaoInvalida);
  });
  it("sem prazo só exige início válido; com prazo, o fim não pode ser anterior", () => {
    const startsAt = new Date("2026-11-09T15:00:00Z");
    expect(() => validarAgenda(startsAt, null)).not.toThrow();
    expect(() => validarAgenda(new Date("invalido"), null)).toThrow(RequisicaoInvalida);
    expect(() => validarAgenda(startsAt, new Date("2026-11-09T14:00:00Z"))).toThrow(RequisicaoInvalida);
  });
  it("buckets usam data de Manaus perto da meia-noite UTC, sem depender do TZ local", () => {
    const range = janelaManaus(new Date("2026-11-10T01:30:00Z"));
    expect(range.today.toISOString()).toBe("2026-11-09T04:00:00.000Z");
    expect(range.tomorrow.toISOString()).toBe("2026-11-10T04:00:00.000Z");
    expect(range.afterNext7.toISOString()).toBe("2026-11-17T04:00:00.000Z");
  });
  it("tarefa do processo não se cancela por fora dele; manual e revisita sim", () => {
    expect(() => exigeAtividadeCancelavel("process")).toThrow(RequisicaoInvalida);
    expect(() => exigeAtividadeCancelavel("manual")).not.toThrow();
    expect(() => exigeAtividadeCancelavel("revisit")).not.toThrow();
  });
  it("local vazio ou só com espaços vira ausência; texto é aparado", () => {
    expect(normalizarLocal(undefined)).toBeNull();
    expect(normalizarLocal(null)).toBeNull();
    expect(normalizarLocal("   ")).toBeNull();
    expect(normalizarLocal("  Escritório da obra  ")).toBe("Escritório da obra");
  });
  it("negócio parado: último movimento é o mais recente entre criação e atividades; dias inteiros", () => {
    const agora = new Date("2026-12-20T12:00:00Z");
    expect(diasParado(new Date("2026-12-01T00:00:00Z"), [], agora)).toMatchObject({ dias: 19, ultimoMovimento: new Date("2026-12-01T00:00:00Z") });
    const comAtividade = diasParado(new Date("2026-11-01T00:00:00Z"), [new Date("2026-12-05T14:00:00Z"), new Date("2026-12-02T14:00:00Z")], agora);
    expect(comAtividade.ultimoMovimento).toEqual(new Date("2026-12-05T14:00:00Z"));
    expect(comAtividade.dias).toBe(14);
    expect(diasParado(new Date("2026-12-21T00:00:00Z"), [], agora).dias).toBe(0);
  });
  it("limiar de parado: mais de 7 dias inteiros = último movimento até 8 dias atrás", () => {
    const agora = new Date("2026-12-20T12:00:00Z");
    const limiar = limiarDeNegocioParado(agora, 7);
    expect(limiar.toISOString()).toBe("2026-12-12T12:00:00.000Z");
    expect(diasParado(limiar, [], agora).dias).toBe(8);
    expect(diasParado(new Date(limiar.getTime() + 1), [], agora).dias).toBe(7);
  });
  it("chave do item do lote é um UUID estável e distinto por pedido e negócio", () => {
    const a = idDoItemDoLote("pedido-1", "negocio-1");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idDoItemDoLote("pedido-1", "negocio-1")).toBe(a);
    expect(idDoItemDoLote("pedido-1", "negocio-2")).not.toBe(a);
    expect(idDoItemDoLote("pedido-2", "negocio-1")).not.toBe(a);
  });
});
