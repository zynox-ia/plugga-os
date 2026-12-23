import { describe, expect, it } from "vitest";

import { inicioDoDiaEmManaus } from "../compras/dias-uteis";
import {
  MOTIVO_DA_RECEITA_CANCELADA_SEM_MOTIVO,
  SEM_ANEXOS,
  chaveDoMotivo,
  colunaDoQuadroDeLancamentos,
  motivosDeRecusaDistintos,
  ordenarLancamentos,
  planejarAcao,
  statusDaLinha,
  statusDaLinhaEmOrdem,
  type EstadoDoLancamento,
  type LinhaParaOrdenar,
} from "./financeiro.rules";
import { ONDE_EM_ABERTO, ondeDaColunaDoQuadro, ondeDoStatus } from "./status-dos-lancamentos";

/** Regras puras da lista de Lançamentos (Figma 02A a 02Q): status, ordenação, coluna do quadro, cancelar sem motivo e motivos de recusa. */

// 23/11/2026, 10h em Manaus.
const AGORA = new Date("2026-11-23T14:00:00.000Z");
const dia = (d: string) => inicioDoDiaEmManaus(d);

const saida = (o: Partial<EstadoDoLancamento> = {}): EstadoDoLancamento => ({ tipo: "saida", etapa: "aberta", canceladoEm: null, vencimento: dia("2026-11-30"), ...o });
const entrada = (o: Partial<EstadoDoLancamento> = {}): EstadoDoLancamento => ({ tipo: "entrada", etapa: "gerada", canceladoEm: null, vencimento: dia("2026-11-30"), ...o });

describe("cancelar: o motivo é opcional", () => {
  // Antes a despesa exigia o motivo na API; agora quem exige é a janela "Recusar despesa" (tela), e o Centro de custo cancela a despesa sem perguntar.
  it("a despesa sem motivo (ou só com espaços) cancela com o texto padrão, aberta ou aprovada", () => {
    expect(planejarAcao(saida(), { acao: "cancelar" }, SEM_ANEXOS, AGORA)).toEqual({ tipo: "cancelar", motivo: "Cancelada sem motivo informado." });
    expect(planejarAcao(saida({ etapa: "aprovada" }), { acao: "cancelar", motivo: "   " }, SEM_ANEXOS, AGORA)).toEqual({ tipo: "cancelar", motivo: "Cancelada sem motivo informado." });
  });

  it("a despesa com motivo guarda o texto sem as pontas", () => {
    expect(planejarAcao(saida(), { acao: "cancelar", motivo: "  Fatura duplicada " }, SEM_ANEXOS, AGORA)).toEqual({ tipo: "cancelar", motivo: "Fatura duplicada" });
  });

  it("a receita sem motivo cancela com o texto padrão; com motivo, guarda o dela", () => {
    expect(planejarAcao(entrada(), { acao: "cancelar" }, SEM_ANEXOS, AGORA)).toEqual({ tipo: "cancelar", motivo: "Cancelada sem motivo informado." });
    expect(MOTIVO_DA_RECEITA_CANCELADA_SEM_MOTIVO).toBe("Cancelada sem motivo informado.");
    expect(planejarAcao(entrada({ etapa: "enviada" }), { acao: "cancelar", motivo: "Cliente desistiu" }, SEM_ANEXOS, AGORA)).toEqual({ tipo: "cancelar", motivo: "Cliente desistiu" });
  });

  it("o estado vale antes do motivo: o liquidado e o cancelado seguem recusados", () => {
    expect(planejarAcao(saida({ etapa: "paga" }), { acao: "cancelar" }, SEM_ANEXOS, AGORA)).toMatchObject({ codigo: "CONFLITO_ESTADO" });
    expect(planejarAcao(entrada({ canceladoEm: AGORA }), { acao: "cancelar" }, SEM_ANEXOS, AGORA)).toMatchObject({ codigo: "CONFLITO_ESTADO" });
  });
});

describe("coluna do quadro", () => {
  it("a despesa aberta espera a Gerente; a aprovada e toda receita antes do recebimento estão em aberto", () => {
    expect(colunaDoQuadroDeLancamentos(saida({ etapa: "aberta" }))).toBe("para_aprovar");
    expect(colunaDoQuadroDeLancamentos(saida({ etapa: "aprovada" }))).toBe("em_aberto");
    for (const etapa of ["gerada", "nf_emitida", "boleto_gerado", "enviada"] as const) expect(colunaDoQuadroDeLancamentos(entrada({ etapa }))).toBe("em_aberto");
  });

  it("pago e recebido, ainda sem conciliar, são Pago; o conciliado é Conciliado", () => {
    expect(colunaDoQuadroDeLancamentos(saida({ etapa: "paga" }))).toBe("pago");
    expect(colunaDoQuadroDeLancamentos(entrada({ etapa: "recebida" }))).toBe("pago");
    expect(colunaDoQuadroDeLancamentos(saida({ etapa: "conciliada" }))).toBe("conciliado");
    expect(colunaDoQuadroDeLancamentos(entrada({ etapa: "conciliada" }))).toBe("conciliado");
  });
});

describe("status da linha", () => {
  it("em atraso vence sobre para aprovar e pendente; o liquidado nunca está em atraso", () => {
    expect(statusDaLinha(saida({ vencimento: dia("2026-11-20") }), AGORA)).toBe("atraso");
    expect(statusDaLinha(entrada({ etapa: "enviada", vencimento: dia("2026-11-20") }), AGORA)).toBe("atraso");
    expect(statusDaLinha(saida({ etapa: "aprovada", vencimento: dia("2026-11-22") }), AGORA)).toBe("atraso");
    expect(statusDaLinha(saida({ vencimento: dia("2026-11-23") }), AGORA)).toBe("para_aprovar");
    expect(statusDaLinha(saida({ etapa: "aprovada", vencimento: dia("2026-11-23") }), AGORA)).toBe("pendente");
    expect(statusDaLinha(entrada(), AGORA)).toBe("pendente");
    expect(statusDaLinha(saida({ etapa: "paga", vencimento: dia("2026-01-01") }), AGORA)).toBe("pago");
    expect(statusDaLinha(entrada({ etapa: "recebida", vencimento: dia("2026-01-01") }), AGORA)).toBe("pago");
    expect(statusDaLinha(entrada({ etapa: "conciliada" }), AGORA)).toBe("conciliado");
  });

  it("cancelado é cancelado em qualquer etapa e vem por último na ordem", () => {
    expect(statusDaLinha(saida({ etapa: "aprovada", canceladoEm: AGORA, vencimento: dia("2026-01-01") }), AGORA)).toBe("cancelado");
    expect(statusDaLinhaEmOrdem).toEqual(["atraso", "para_aprovar", "pendente", "pago", "conciliado", "cancelado"]);
  });
});

describe("ordenar a lista", () => {
  const linha = (id: string, o: Partial<LinhaParaOrdenar> = {}): LinhaParaOrdenar => ({
    ...saida(), id, createdAt: new Date("2026-11-01T12:00:00Z"), valor: "100.00", favorecido: "Fornecedor", responsavel: "Ana", ...o,
  });
  const ids = (linhas: LinhaParaOrdenar[], ordem: Parameters<typeof ordenarLancamentos>[1], direcao: "asc" | "desc" = "asc") => ordenarLancamentos(linhas, ordem, direcao, AGORA);

  it("lancamento: pelo nome do favorecido, sem diferença de acento ou maiúscula, com os números em ordem natural", () => {
    const linhas = [linha("c", { favorecido: "Zé Obras 10" }), linha("a", { favorecido: "álamo Energia" }), linha("b", { favorecido: "Zé Obras 2" }), linha("d", { favorecido: "ALFA" })];
    expect(ids(linhas, "lancamento")).toEqual(["a", "d", "b", "c"]);
    expect(ids(linhas, "lancamento", "desc")).toEqual(["c", "b", "d", "a"]);
  });

  it("valor: pelo valor do lançamento, não pelo texto", () => {
    const linhas = [linha("a", { valor: "1000.00" }), linha("b", { valor: "99.90" }), linha("c", { valor: "100.00" })];
    expect(ids(linhas, "valor")).toEqual(["b", "c", "a"]);
    expect(ids(linhas, "valor", "desc")).toEqual(["a", "c", "b"]);
  });

  it("vencimento: por dia; o empate cai na criação e depois no id, nos dois sentidos", () => {
    const linhas = [
      linha("b", { vencimento: dia("2026-12-01"), createdAt: new Date("2026-11-02T00:00:00Z") }),
      linha("a", { vencimento: dia("2026-12-01"), createdAt: new Date("2026-11-01T00:00:00Z") }),
      linha("c", { vencimento: dia("2026-11-10") }),
      linha("d", { vencimento: dia("2026-12-01"), createdAt: new Date("2026-11-01T00:00:00Z") }),
    ];
    expect(ids(linhas, "vencimento")).toEqual(["c", "a", "d", "b"]);
    expect(ids(linhas, "vencimento", "desc")).toEqual(["a", "d", "b", "c"]);
  });

  it("status: atraso, para aprovar, pendente, pago, conciliado e cancelado, com o vencimento no desempate", () => {
    const linhas = [
      linha("cancelada", { canceladoEm: AGORA }),
      linha("conciliada", { etapa: "conciliada" }),
      linha("paga", { etapa: "paga" }),
      linha("pendente", { etapa: "aprovada" }),
      linha("para-aprovar"),
      linha("atraso-b", { vencimento: dia("2026-11-20") }),
      linha("atraso-a", { vencimento: dia("2026-11-10") }),
    ];
    expect(ids(linhas, "status")).toEqual(["atraso-a", "atraso-b", "para-aprovar", "pendente", "paga", "conciliada", "cancelada"]);
    expect(ids(linhas, "status", "desc")[0]).toBe("cancelada");
  });

  it("responsavel: pelo nome, e quem não tem responsável fica no fim nos dois sentidos", () => {
    const linhas = [linha("sem", { responsavel: null }), linha("b", { responsavel: "Bruno" }), linha("a", { responsavel: "ana" }), linha("c", { responsavel: "Carla" })];
    expect(ids(linhas, "responsavel")).toEqual(["a", "b", "c", "sem"]);
    expect(ids(linhas, "responsavel", "desc")).toEqual(["c", "b", "a", "sem"]);
  });

  it("não muda a lista de entrada e devolve todos os ids uma vez só", () => {
    const linhas = [linha("b"), linha("a")];
    expect(ids(linhas, "valor").sort()).toEqual(["a", "b"]);
    expect(linhas.map((l) => l.id)).toEqual(["b", "a"]);
  });
});

describe("motivos de recusa", () => {
  it("a chave ignora maiúscula, acento e espaço sobrando", () => {
    expect(chaveDoMotivo("  Fatura   DUPLICADA ")).toBe(chaveDoMotivo("fatura duplicáda"));
    expect(chaveDoMotivo("Não é nossa")).toBe("nao e nossa");
  });

  it("do mais recente ao mais antigo, sem repetir, com a grafia do uso mais recente", () => {
    const textos = ["Fatura duplicada", "Valor errado", "fatura  duplicada ", "Valor Errado", "Sem nota fiscal"];
    expect(motivosDeRecusaDistintos(textos)).toEqual(["Fatura duplicada", "Valor errado", "Sem nota fiscal"]);
  });

  it("ignora o vazio, o nulo e o texto padrão da receita cancelada sem motivo", () => {
    expect(motivosDeRecusaDistintos([null, "", "   ", "Cancelada sem motivo informado.", "cancelada SEM motivo informado.", "Duplicada"])).toEqual(["Duplicada"]);
  });

  it("vem até 30 e nada fixo: sem uso, a lista é vazia", () => {
    const muitos = Array.from({ length: 45 }, (_, i) => `Motivo ${i}`);
    expect(motivosDeRecusaDistintos(muitos)).toHaveLength(30);
    expect(motivosDeRecusaDistintos(muitos)[0]).toBe("Motivo 0");
    expect(motivosDeRecusaDistintos([])).toEqual([]);
  });
});

describe("recortes compartilhados em Prisma", () => {
  const HOJE = dia("2026-11-23");

  it("o status aberto é o recorte do chip das Tarefas: a mesma constante, sem cancelado, liquidado nem transferência", () => {
    expect(ondeDoStatus("aberto", HOJE)).toBe(ONDE_EM_ABERTO);
    expect(ONDE_EM_ABERTO).toEqual({
      canceladoEm: null,
      etapa: { in: ["aberta", "aprovada", "gerada", "nf_emitida", "boleto_gerado", "enviada"] },
      origem: { not: "transferencia" },
    });
  });

  it("os demais status partem do aberto ou do liquidado e deixam a transferência de fora", () => {
    expect(ondeDoStatus("para_aprovar", HOJE)).toEqual({ AND: [ONDE_EM_ABERTO, { tipo: "saida", etapa: "aberta" }] });
    expect(ondeDoStatus("atraso", HOJE)).toEqual({ AND: [ONDE_EM_ABERTO, { vencimento: { lt: HOJE } }] });
    expect(ondeDoStatus("pagos", HOJE)).toEqual({ canceladoEm: null, etapa: { in: ["paga", "recebida", "conciliada"] }, origem: { not: "transferencia" } });
    expect(ondeDoStatus("cancelados", HOJE)).toEqual({ canceladoEm: { not: null }, origem: { not: "transferencia" } });
    expect(ondeDoStatus("todos", HOJE)).toEqual({ canceladoEm: null, origem: { not: "transferencia" } });
  });

  it("cada coluna do quadro exclui o cancelado e a transferência; o conciliado é só o do mês", () => {
    const inicioDoMes = dia("2026-11-01");
    for (const coluna of ["para_aprovar", "em_aberto", "pago", "conciliado"] as const) {
      expect(ondeDaColunaDoQuadro(coluna, inicioDoMes)).toMatchObject({ canceladoEm: null, origem: { not: "transferencia" } });
    }
    expect(ondeDaColunaDoQuadro("conciliado", inicioDoMes)).toMatchObject({ etapa: "conciliada", conciliadoEm: { gte: inicioDoMes } });
    expect(ondeDaColunaDoQuadro("para_aprovar", inicioDoMes)).toMatchObject({ tipo: "saida", etapa: "aberta" });
  });
});
