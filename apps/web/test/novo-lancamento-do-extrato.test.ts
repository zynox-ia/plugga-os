import assert from "node:assert/strict";
import test from "node:test";

import { criarLancamentoDoExtratoSchema, type ContaCorrente, type MovimentoDoExtrato } from "@plugga/shared";

import { corpoDaTransferencia, mensagemDaTransferencia } from "../app/lib/conciliacao.ts";
import {
  camposIniciaisDoExtrato,
  COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO,
  corpoDoLancamentoDoExtrato,
  dadosTravadosDoExtrato,
  errosDaJanelaDoExtrato,
  mensagemDaCriacaoDoExtrato,
  mensagemDaFalhaDoExtrato,
  outrasContasDaEmpresa,
  rotuloDaOutraConta,
  subtituloDoExtrato,
  tamanhoDoValorTravado,
  tipoDaLinha,
  tiposDaJanelaDoExtrato,
} from "../app/lib/novo-lancamento-do-extrato.ts";

const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
const linha = (valor: string, o: Partial<MovimentoDoExtrato> = {}): MovimentoDoExtrato => ({
  id: u(1), contaCorrenteId: u(10), dia: "2026-12-14", valor, descricao: "  COMBUSTIVEL  EQUIPE  ", estado: "pendente", ...o,
});
const DEBITO = linha("-218.60");
const CREDITO = linha("1234.50");
const conta = (id: number, o: Partial<ContaCorrente> = {}): ContaCorrente => ({ id: u(id), empresa: "waze", nome: `Banco ${id}`, banco: null, agencia: null, numero: null, ativa: true, ...o });
const GERENTE = { gerente: true, buscaCliente: true };
const MEMBRO = { gerente: false, buscaCliente: true };
const SEM_CLIENTE = { gerente: false, buscaCliente: false };

test("os tipos oferecidos: despesa só da gerência, receita de quem busca cliente, transferência da gerência e só com outra conta", () => {
  assert.deepEqual(tiposDaJanelaDoExtrato(DEBITO, GERENTE, 1), ["despesa", "transferencia"]);
  assert.deepEqual(tiposDaJanelaDoExtrato(DEBITO, GERENTE, 0), ["despesa"]);
  assert.deepEqual(tiposDaJanelaDoExtrato(DEBITO, MEMBRO, 2), []);
  assert.deepEqual(tiposDaJanelaDoExtrato(CREDITO, GERENTE, 1), ["receita", "transferencia"]);
  assert.deepEqual(tiposDaJanelaDoExtrato(CREDITO, MEMBRO, 3), ["receita"]);
  assert.deepEqual(tiposDaJanelaDoExtrato(CREDITO, SEM_CLIENTE, 3), []);
  assert.deepEqual(tiposDaJanelaDoExtrato(CREDITO, { gerente: true, buscaCliente: false }, 1), ["transferencia"]);
});

test("o sentido da linha manda: débito cria despesa, crédito cria receita", () => {
  assert.equal(tipoDaLinha(DEBITO), "saida");
  assert.equal(tipoDaLinha(CREDITO), "entrada");
});

test("a outra conta da transferência é ativa, da mesma empresa e não a da linha", () => {
  const daLinha = conta(10);
  const contas = [daLinha, conta(11), conta(12, { ativa: false }), conta(13, { empresa: "plugga" }), conta(14)];
  assert.deepEqual(outrasContasDaEmpresa(contas, daLinha).map((c) => c.id), [u(11), u(14)]);
  assert.deepEqual(outrasContasDaEmpresa([daLinha], daLinha), []);
});

test("os dados travados vêm do banco: valor, dia, status e a conta que fixa empresa e banco", () => {
  assert.deepEqual(dadosTravadosDoExtrato(DEBITO, conta(10)), {
    valor: "218,60", dia: "2026-12-14", diaNaTela: "14/12/2026", rotuloDoDia: "Pago em", status: "pago", rotuloDoStatus: "Pago", empresa: "waze", contaId: u(10), contaNome: "Banco 10",
  });
  const credito = dadosTravadosDoExtrato(CREDITO, conta(10, { empresa: "plugga" }));
  assert.deepEqual([credito.valor, credito.rotuloDoDia, credito.status, credito.rotuloDoStatus, credito.empresa], ["1.234,50", "Recebido em", "recebido", "Recebido", "plugga"]);
});

test("a janela abre preenchida: pago, valor e dia da linha, empresa e banco da conta, descrição da linha, responsável quem cria", () => {
  const c = camposIniciaisDoExtrato(DEBITO, conta(10), u(99));
  assert.deepEqual(
    [c.tipo, c.status, c.valor, c.vencimento, c.empresa, c.contaCorrenteId, c.responsavelId, c.competencia, c.descricao],
    ["saida", "pago", "218,60", "2026-12-14", "waze", u(10), u(99), "2026-12", "COMBUSTIVEL  EQUIPE"],
  );
  assert.equal(camposIniciaisDoExtrato(CREDITO, conta(10), u(99)).tipo, "entrada");
  assert.equal(camposIniciaisDoExtrato(linha("-1.00", { descricao: "x".repeat(300) }), conta(10), u(99)).descricao.length, 200);
});

const despesa = (o: Partial<ReturnType<typeof camposIniciaisDoExtrato>> = {}) => ({ ...camposIniciaisDoExtrato(DEBITO, conta(10), u(99)), fornecedorId: u(20), ...o });
const receita = (o: Partial<ReturnType<typeof camposIniciaisDoExtrato>> = {}) => ({ ...camposIniciaisDoExtrato(CREDITO, conta(10), u(99)), clientId: u(21), categoriaId: u(22), ...o });

test("o corpo da despesa: sem valor (é o da linha), sempre concilia, e só leva o que foi preenchido", () => {
  const { corpo, porCampo } = corpoDoLancamentoDoExtrato(despesa(), DEBITO, { temComprovante: false });
  assert.deepEqual(porCampo, {});
  assert.deepEqual(corpo, { tipo: "saida", movimentoId: u(1), descricao: "COMBUSTIVEL  EQUIPE", conciliar: true, responsavelId: u(99), fornecedorId: u(20) });
  assert.equal(criarLancamentoDoExtratoSchema.safeParse(corpo).success, true);
});

test("o corpo da despesa completa: categoria, forma, centro de custo e observação aparada", () => {
  const { corpo } = corpoDoLancamentoDoExtrato(despesa({ categoriaId: u(23), forma: "debito_automatico", projetoId: u(24), responsavelId: u(25), observacao: "  Abastecimento da semana  ", descricao: " Combustível da equipe " }), DEBITO, { temComprovante: true });
  assert.deepEqual(corpo, {
    tipo: "saida", movimentoId: u(1), descricao: "Combustível da equipe", conciliar: true, responsavelId: u(25), projetoId: u(24), observacao: "Abastecimento da semana",
    fornecedorId: u(20), categoriaId: u(23), forma: "debito_automatico",
  });
  assert.equal(criarLancamentoDoExtratoSchema.safeParse(corpo).success, true);
});

test("o corpo da receita: cliente e categoria obrigatórios, competência do mês do crédito, leva o centro de custo", () => {
  const { corpo, porCampo } = corpoDoLancamentoDoExtrato(receita({ projetoId: u(24) }), CREDITO, { temComprovante: false });
  assert.deepEqual(porCampo, {});
  assert.deepEqual(corpo, { tipo: "entrada", movimentoId: u(1), descricao: "COMBUSTIVEL  EQUIPE", conciliar: true, responsavelId: u(99), projetoId: u(24), clienteId: u(21), categoriaId: u(22), competencia: "2026-12" });
  assert.equal(criarLancamentoDoExtratoSchema.safeParse(corpo).success, true);
});

test("o que falta: descrição, fornecedor (despesa), cliente e categoria (receita); nada vai à API", () => {
  const d = corpoDoLancamentoDoExtrato(despesa({ descricao: "   ", fornecedorId: "" }), DEBITO, { temComprovante: false });
  assert.equal(d.corpo, undefined);
  assert.deepEqual(Object.keys(d.porCampo).sort(), ["descricao", "fornecedorId"]);
  const r = corpoDoLancamentoDoExtrato(receita({ clientId: "", categoriaId: "" }), CREDITO, { temComprovante: false });
  assert.equal(r.corpo, undefined);
  assert.deepEqual(Object.keys(r.porCampo).sort(), ["categoriaId", "clientId"]);
});

test("os limites: descrição até 200 e observação até 2.000", () => {
  assert.equal(corpoDoLancamentoDoExtrato(despesa({ descricao: "x".repeat(201) }), DEBITO, { temComprovante: false }).porCampo.descricao, "Use até 200 caracteres.");
  assert.equal(corpoDoLancamentoDoExtrato(despesa({ observacao: "x".repeat(2001) }), DEBITO, { temComprovante: false }).porCampo.observacao, "Use até 2.000 caracteres.");
  assert.notEqual(corpoDoLancamentoDoExtrato(despesa({ observacao: "x".repeat(2000) }), DEBITO, { temComprovante: false }).corpo, undefined);
});

test("o comprovante é opcional no Figma; a constante é o único ponto para passar a exigir", () => {
  assert.equal(COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO, false);
  assert.notEqual(corpoDoLancamentoDoExtrato(despesa(), DEBITO, { temComprovante: false }).corpo, undefined);
});

test("a transferência pede só a outra conta (e a descrição, opcional); o valor e o dia são os da linha", () => {
  assert.deepEqual(corpoDaTransferencia({ outraContaId: "", descricao: "" }, DEBITO).porCampo, { outraContaId: "Escolha a outra conta." });
  assert.deepEqual(corpoDaTransferencia({ outraContaId: u(11), descricao: "  Reserva  " }, DEBITO).corpo, { movimentoId: u(1), outraContaId: u(11), descricao: "Reserva" });
  assert.deepEqual(corpoDaTransferencia({ outraContaId: u(11), descricao: "" }, DEBITO).corpo, { movimentoId: u(1), outraContaId: u(11) });
  assert.equal(rotuloDaOutraConta(DEBITO), "Para a conta");
  assert.equal(rotuloDaOutraConta(CREDITO), "Da conta");
});

test("o subtítulo: banco, sentido e descrição no desktop; só a descrição no celular; a descrição longa cede com reticências", () => {
  assert.equal(subtituloDoExtrato({ banco: "Itaú PJ", debito: true, descricao: "Posto Ponta Negra" }), "Do extrato do Itaú PJ · Débito · Posto Ponta Negra");
  assert.equal(subtituloDoExtrato({ banco: "Itaú PJ", debito: false, descricao: "Posto Ponta Negra" }), "Do extrato do Itaú PJ · Crédito · Posto Ponta Negra");
  assert.equal(subtituloDoExtrato({ banco: "Itaú PJ", debito: true, descricao: "Posto Ponta Negra", celular: true }), "Do extrato · Posto Ponta Negra");
  assert.equal(subtituloDoExtrato({ banco: "Itaú PJ", debito: true, descricao: "   " }), "Do extrato do Itaú PJ · Débito");
  const longo = subtituloDoExtrato({ banco: "Itaú PJ", debito: true, descricao: "PIX ENVIADO PARA POSTO PONTA NEGRA COMBUSTIVEIS LTDA CNPJ 00.000.000/0001-00" });
  assert.ok(longo.length <= 70 + 1, longo);
  assert.ok(longo.endsWith("…"), longo);
  const curto = subtituloDoExtrato({ banco: "Itaú PJ", debito: true, descricao: "PIX ENVIADO PARA POSTO PONTA NEGRA COMBUSTIVEIS LTDA", celular: true });
  assert.ok(curto.length <= 34 + 1 && curto.startsWith("Do extrato · PIX"), curto);
});

test("a mensagem depois de criar diz o que aconteceu com o comprovante, e a falha do anexo não desfaz a criação", () => {
  assert.equal(mensagemDaCriacaoDoExtrato("CP-0012", { conciliado: true, comprovante: "sem" }), "CP-0012 criado e conciliado.");
  assert.equal(mensagemDaCriacaoDoExtrato("CP-0012", { conciliado: true, comprovante: "anexado" }), "CP-0012 criado e conciliado, com o comprovante anexado.");
  assert.equal(
    mensagemDaCriacaoDoExtrato("CP-0012", { conciliado: true, comprovante: { falhou: "O arquivo passa de 25 MB." } }),
    "CP-0012 criado e conciliado, mas o comprovante não foi anexado: o arquivo passa de 25 MB. Anexe-o na ficha do lançamento.",
  );
  assert.equal(mensagemDaCriacaoDoExtrato("CR-0003", { conciliado: false, comprovante: "sem" }), "CR-0003 criado, mas a linha do extrato não foi conciliada.");
  assert.match(mensagemDaTransferencia("TR-0001", true, "Banco 11"), /TR-0001 criada: a saída, nesta conta, ficou conciliada/);
});

test("os erros da API caem nos campos da janela; o que não tem campo (o valor travado) vai no aviso do alto", () => {
  assert.deepEqual(errosDaJanelaDoExtrato({ clienteId: "Escolha um cliente do cadastro.", projetoId: "O projeto está inativo." }), { clientId: "Escolha um cliente do cadastro.", projetoId: "O projeto está inativo." });
  assert.equal(mensagemDaFalhaDoExtrato({ mensagem: "Confira os campos destacados.", porCampo: { projetoId: "x" } }, "Dados inválidos."), "Confira os campos destacados.");
  assert.equal(mensagemDaFalhaDoExtrato({ mensagem: "Confira os campos destacados.", porCampo: { valor: "Diferente do da linha." } }, "O valor é diferente do da linha."), "O valor é diferente do da linha.");
  assert.equal(mensagemDaFalhaDoExtrato({ mensagem: "Falhou.", porCampo: {} }, undefined), "Falhou.");
  // O 409 do lançamento que já existe: vale a mensagem da API (diz qual é), mesmo com o campo da competência destacado.
  assert.equal(
    mensagemDaFalhaDoExtrato({ mensagem: "Confira os campos destacados.", porCampo: { competencia: "Uma cobrança por cliente e competência." } }, "Já existe a cobrança CR-0090 deste cliente em 12/2026.", true),
    "Já existe a cobrança CR-0090 deste cliente em 12/2026.",
  );
});

test("o número do valor travado é de 18 px (Figma) e encolhe quando o valor é maior, para não cortar na caixa de 167 px", () => {
  assert.equal(tamanhoDoValorTravado("218,60"), 18);
  assert.equal(tamanhoDoValorTravado("45,00"), 18);
  assert.equal(tamanhoDoValorTravado("1.234,50"), 15);
  assert.ok(tamanhoDoValorTravado("125.430,90") < tamanhoDoValorTravado("1.234,50"));
  assert.ok(tamanhoDoValorTravado("125.430,90") >= 11);
  assert.equal(tamanhoDoValorTravado("999.999.999.999,99"), 10);
});
