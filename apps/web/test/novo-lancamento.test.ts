import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { corpoDoNovoLancamento, novoLancamentoVazio, statusDisponivel, STATUS_DO_NOVO_LANCAMENTO, type CamposDoNovoLancamento, type PermissaoDoNovoLancamento } from "../app/lib/novo-lancamento.ts";

const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
const GERENTE: PermissaoDoNovoLancamento = { gerente: true, recebe: true };
const MEMBRO: PermissaoDoNovoLancamento = { gerente: false, recebe: true };
const SEM_RECEBER: PermissaoDoNovoLancamento = { gerente: false, recebe: false };
const despesa = (): CamposDoNovoLancamento => ({
  ...novoLancamentoVazio("2026-12-21", u(9)), empresa: "waze", fornecedorId: u(1), descricao: " Cabos e conectores ", valor: "8.940,00", vencimento: "2026-12-28",
  forma: "boleto", contaCorrenteId: u(2), categoriaId: u(3), projetoId: u(4), observacao: "Pagar até o meio-dia",
});
const receita = (): CamposDoNovoLancamento => ({
  ...novoLancamentoVazio("2026-12-21", u(9)), tipo: "entrada", empresa: "plugga", clientId: u(5), competencia: "2026-12", ucIds: [u(6)], categoriaId: u(3),
  descricao: "Gestão de energia · dez/2026", valor: "1.980,00", vencimento: "2027-01-10",
});
const sem = { temComprovante: false, permissao: MEMBRO };

describe("novo lançamento: Status (Pendente e Pago; atraso é automático)", () => {
  it("só há Pendente e Pago: ninguém marca \"Em atraso\" à mão", () => {
    assert.deepEqual(STATUS_DO_NOVO_LANCAMENTO.map((s) => s.value), ["pendente", "pago"]);
  });

  it("Pendente é de todos; Pago na despesa só da Gerente; Pago na receita de quem registra recebimento", () => {
    assert.equal(statusDisponivel("pendente", "saida", SEM_RECEBER), true);
    assert.equal(statusDisponivel("pago", "saida", GERENTE), true);
    assert.equal(statusDisponivel("pago", "saida", MEMBRO), false);
    assert.equal(statusDisponivel("pago", "entrada", MEMBRO), true);
    assert.equal(statusDisponivel("pago", "entrada", SEM_RECEBER), false);
  });

  it("despesa Pago: sem o comprovante não sai; com ele e a Gerente, leva status pago", () => {
    const r = corpoDoNovoLancamento({ ...despesa(), status: "pago" }, { temComprovante: false, permissao: GERENTE });
    assert.equal(r.pedido, undefined);
    assert.deepEqual(Object.keys(r.porCampo), ["arquivo"]);
    const ok = corpoDoNovoLancamento({ ...despesa(), status: "pago" }, { temComprovante: true, permissao: GERENTE });
    assert.equal(ok.pedido?.corpo.status, "pago");
  });

  it("despesa Pago sem ser Gerente: recusa, apontando o Status", () => {
    const r = corpoDoNovoLancamento({ ...despesa(), status: "pago" }, { temComprovante: true, permissao: MEMBRO });
    assert.equal(r.pedido, undefined);
    assert.ok(r.porCampo.status);
  });

  it("receita Pago pede o banco; o comprovante é opcional", () => {
    const sem_banco = corpoDoNovoLancamento({ ...receita(), status: "pago" }, sem);
    assert.equal(sem_banco.pedido, undefined);
    assert.deepEqual(Object.keys(sem_banco.porCampo), ["contaCorrenteId"]);
    const ok = corpoDoNovoLancamento({ ...receita(), status: "pago", contaCorrenteId: u(7) }, sem);
    assert.equal(ok.pedido?.corpo.status, "pago");
    assert.equal(ok.pedido?.corpo.contaCorrenteId, u(7));
  });

  it("Pendente não leva status no corpo", () => {
    assert.equal("status" in (corpoDoNovoLancamento(despesa(), sem).pedido?.corpo ?? {}), false);
    assert.equal("status" in (corpoDoNovoLancamento(receita(), sem).pedido?.corpo ?? {}), false);
  });
});

describe("novo lançamento: despesa", () => {
  it("vai para as contas a pagar com o responsável, o centro de custo e o valor em decimal", () => {
    const { pedido, porCampo } = corpoDoNovoLancamento(despesa(), sem);
    assert.deepEqual(porCampo, {});
    assert.equal(pedido?.rota, "/api/financeiro/lancamentos");
    assert.deepEqual(pedido?.corpo, {
      empresa: "waze", fornecedorId: u(1), categoriaId: u(3), contaCorrenteId: u(2), descricao: "Cabos e conectores", valor: "8940.00", vencimento: "2026-12-28",
      forma: "boleto", observacao: "Pagar até o meio-dia", projetoId: u(4), responsavelId: u(9),
    });
  });

  it("aponta o que falta pelo nome do campo, sem exigir o que a API não exige", () => {
    const { pedido, porCampo } = corpoDoNovoLancamento({ ...despesa(), fornecedorId: "", contaCorrenteId: "", categoriaId: "", projetoId: "", observacao: "" }, sem);
    assert.equal(pedido, undefined);
    assert.deepEqual(Object.keys(porCampo).sort(), ["contaCorrenteId", "fornecedorId"]);
  });
});

describe("novo lançamento: receita", () => {
  it("vai para as cobranças, com as UCs, a competência e o responsável", () => {
    const { pedido, porCampo } = corpoDoNovoLancamento(receita(), sem);
    assert.deepEqual(porCampo, {});
    assert.equal(pedido?.rota, "/api/financeiro/cobrancas");
    assert.deepEqual(pedido?.corpo, {
      empresa: "plugga", clientId: u(5), competencia: "2026-12", categoriaId: u(3), descricao: "Gestão de energia · dez/2026", valor: "1980.00",
      vencimento: "2027-01-10", ucIds: [u(6)], responsavelId: u(9),
    });
  });

  it("não leva fornecedor nem forma, e pede cliente e categoria", () => {
    const { pedido, porCampo } = corpoDoNovoLancamento({ ...receita(), clientId: "", categoriaId: "" }, sem);
    assert.equal(pedido, undefined);
    assert.deepEqual(Object.keys(porCampo).sort(), ["categoriaId", "clientId"]);
  });
});
