import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AnexoDoLancamento, Lancamento } from "@plugga/shared";

import {
  acaoPrincipal,
  anexosDaFicha,
  boletoNovoNaCorrecao,
  camposDoLancamento,
  camposTravadosNaAprovada,
  categoriasDaSaida,
  contaAPagarVazia,
  corpoDaCorrecao,
  corpoDaEdicao,
  motivoDoProjetoEmLeitura,
  corpoDaNovaContaAPagar,
  corpoDoPagamento,
  corpoDoRegistroDaNf,
  corpoDoRecebimento,
  eventosPorDia,
  problemaDoAnexo,
  projetosDaEmpresa,
  problemaDoArquivoDaNf,
  valorAtualDaCorrecao,
  textoDaAcao,
  resumoDaTrilhaDoLancamento,
  trilhaDoLancamento,
  valorEmDigitacao,
} from "../app/lib/ficha-do-lancamento.ts";

const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pessoa = { id: u(90), nome: "Gerente Exemplo (sintético)" };
// O campo `omie` sai do contrato com a extinção da integração (24/11/2026). Por espalhamento,
// o objeto vale com o contrato de antes e com o de depois; sai daqui junto com o campo.
const saida: Lancamento = {
  id: u(1), tipo: "saida", codigo: "CP-0002", empresa: "plugga", etapa: "aberta", coluna: "preparo", emCobranca: false, cancelado: false,
  favorecido: { tipo: "fornecedor", id: u(2), nome: "Contabilidade Exemplo (sintético)" },
  categoria: { id: u(3), codigo: "2.03.02", nome: "Honorários contábeis", tipo: "despesa", natureza: "servico" },
  contaCorrente: { id: u(4), nome: "Itaú · Plugga" }, descricao: "Honorários contábeis · nov/2026", valor: "3800.00", vencimento: "2026-11-28",
  competencia: null, prazo: { situacao: "no_prazo", dias: 5 }, liquidadoEm: null, anexos: 0,
  origem: { tipo: "avulsa", pedidoDeCompra: null }, createdAt: "2026-11-23T12:00:00.000Z",
  forma: "boleto", observacao: null,
  marcos: { criado: { por: pessoa, em: "2026-11-23T12:00:00.000Z" }, aprovado: null, pago: null, recebido: null, conciliado: null, cancelado: null },
  acoesPermitidas: ["aprovar", "cancelar"], podeEditar: true, updatedAt: "2026-11-23T12:00:00.000Z",
  arquivos: [], comprovanteAtual: null, linhaDoTempo: [], nf: null, envio: null, cobrancas: [], ucs: [], pendencias: [],
};

describe("trilha da ficha", () => {
  it("marca as etapas do tipo até a atual, e a 390 px vira 'N de M'", () => {
    assert.deepEqual(trilhaDoLancamento({ ...saida, etapa: "aprovada" }).map((p) => p.estado), ["feito", "atual", "futuro", "futuro"]);
    assert.deepEqual(resumoDaTrilhaDoLancamento({ ...saida, etapa: "aprovada" }), { posicao: 2, total: 4, atual: "Aprovada", proxima: "Paga" });
    assert.equal(trilhaDoLancamento({ ...saida, tipo: "entrada", etapa: "enviada" }).length, 6);
  });

  it("no cancelado, a etapa onde parou fica marcada e não há próxima", () => {
    assert.deepEqual(trilhaDoLancamento({ ...saida, cancelado: true }).map((p) => p.estado), ["cancelado", "futuro", "futuro", "futuro"]);
    assert.deepEqual(resumoDaTrilhaDoLancamento({ ...saida, cancelado: true }), { posicao: 1, total: 4, atual: "Cancelada em Aberta", proxima: null });
  });
});

describe("linha do tempo", () => {
  it("agrupa os eventos da API por dia de Manaus, com Hoje e Ontem pelo nome", () => {
    const evento = (em: string) => ({ tipo: "aprovado" as const, em, por: null, resumo: "Aprovada", texto: null });
    const dias = eventosPorDia([evento("2026-11-24T15:00:00.000Z"), evento("2026-11-23T03:30:00.000Z")], "2026-11-24"); // 22/11 23:30 em Manaus
    assert.deepEqual(dias.map((d) => d.rotulo), ["Hoje", "22/11/2026"]);
    assert.equal(eventosPorDia([evento("2026-11-23T15:00:00.000Z")], "2026-11-24")[0]?.rotulo, "Ontem");
  });
});

describe("projeto do lançamento (PLU-362)", () => {
  const preenchida = { ...contaAPagarVazia(), empresa: "plugga" as const, fornecedorId: u(2), categoriaId: u(3), contaCorrenteId: u(4), descricao: "Honorários", valor: "1.234,56", vencimento: "2026-12-05", forma: "pix" as const };
  const projetos = [
    { id: u(60), nome: "Usina Solar Beta", empresa: "plugga" as const },
    { id: u(61), nome: "Usina Alfa", empresa: "plugga" as const },
    { id: u(62), nome: "Projeto da Waze", empresa: "waze" as const },
  ];

  it("a nova conta leva o projeto escolhido no corpo; sem projeto, o campo nem vai", () => {
    assert.deepEqual(corpoDaNovaContaAPagar({ ...preenchida, projetoId: u(60) }).corpo?.projetoId, u(60));
    assert.equal("projetoId" in (corpoDaNovaContaAPagar(preenchida).corpo ?? {}), false);
    assert.equal(contaAPagarVazia().projetoId, "");
  });

  it("o projeto é opcional: a conta sem projeto não acusa erro em campo nenhum", () => {
    assert.equal(corpoDaNovaContaAPagar(preenchida).porCampo.projetoId, undefined);
    assert.equal(corpoDaEdicao(camposDoLancamento(saida), camposDoLancamento(saida)).porCampo.projetoId, undefined);
  });

  it("a edição abre com o projeto atual e manda só a troca; tirar o projeto vai como null", () => {
    const comProjeto = { ...saida, projeto: { id: u(60), nome: "Usina Solar Beta" } };
    const antes = camposDoLancamento(comProjeto);
    assert.equal(antes.projetoId, u(60));
    assert.equal(camposDoLancamento(saida).projetoId, "");
    assert.deepEqual(corpoDaEdicao(antes, antes).corpo, {});
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, projetoId: u(61) }).corpo, { projetoId: u(61) });
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, projetoId: "" }).corpo, { projetoId: null });
    assert.deepEqual(corpoDaEdicao(camposDoLancamento(saida), { ...camposDoLancamento(saida), projetoId: u(61), descricao: "Outra" }).corpo, { descricao: "Outra", projetoId: u(61) });
  });

  it("onde o projeto não muda (conta da compra, cancelado), a edição o mostra em leitura e nunca o manda, para a API não recusar o salvamento inteiro", () => {
    const daCompra = { ...saida, etapa: "aprovada" as const, origem: { tipo: "pedido_de_compra" as const, pedidoDeCompra: { id: u(70), numero: 7 } }, projeto: { id: u(60), nome: "Usina Solar Beta" }, podeEditarProjeto: false };
    assert.equal(motivoDoProjetoEmLeitura(daCompra), "O projeto desta conta vem do pedido de compra e não muda.");
    assert.equal(motivoDoProjetoEmLeitura({ ...saida, cancelado: true, podeEditarProjeto: false }), "O projeto de um lançamento cancelado não muda.");
    assert.equal(motivoDoProjetoEmLeitura({ ...saida, podeEditarProjeto: false }), "O projeto não muda neste lançamento.");
    // Onde muda (ou o contrato antigo não diz), o campo segue livre.
    assert.equal(motivoDoProjetoEmLeitura({ ...saida, podeEditarProjeto: true }), null);
    assert.equal(motivoDoProjetoEmLeitura(saida), null);
    // Mesmo que o estado do campo mude, o corpo da conta da compra não leva o projeto, e o resto da edição segue.
    const antes = camposDoLancamento(daCompra);
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, projetoId: u(61), descricao: "Outra" }, false).corpo, { descricao: "Outra" });
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, projetoId: "" }, false).corpo, {});
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, projetoId: u(61) }).corpo, { projetoId: u(61) });
  });

  it("o menu mostra só os projetos da empresa escolhida, por nome, e nenhum sem empresa", () => {
    assert.deepEqual(projetosDaEmpresa({ projetos }, "plugga").map((p) => p.nome), ["Usina Alfa", "Usina Solar Beta"]);
    assert.deepEqual(projetosDaEmpresa({ projetos }, "waze").map((p) => p.nome), ["Projeto da Waze"]);
    assert.deepEqual(projetosDaEmpresa({ projetos }, null), []);
    assert.deepEqual(projetosDaEmpresa({}, "plugga"), []);
  });

  it("o projeto atual continua no menu mesmo inativo, sem duplicar o que já está", () => {
    const inativo = { id: u(70), nome: "Projeto encerrado" };
    assert.deepEqual(projetosDaEmpresa({ projetos }, "plugga", inativo).map((p) => p.nome), ["Projeto encerrado", "Usina Alfa", "Usina Solar Beta"]);
    assert.equal(projetosDaEmpresa({ projetos }, "plugga", { id: u(60), nome: "Usina Solar Beta" }).length, 2);
  });

  it("a troca de projeto tem o próprio item na linha do tempo, agrupada no dia", () => {
    const evento = { tipo: "projeto_alterado" as const, em: "2026-11-24T15:00:00.000Z", por: pessoa, resumo: "Projeto alterado de Usina Alfa para Usina Solar Beta", texto: null };
    assert.deepEqual(eventosPorDia([evento], "2026-11-24")[0]?.itens.map((i) => i.tipo), ["projeto_alterado"]);
  });
});

describe("anexos", () => {
  const anexo = (n: number, tipo: AnexoDoLancamento["tipo"], em: string, substituido = false): AnexoDoLancamento => ({
    id: u(n), tipo, nome: `arquivo-${n}.pdf`, nomePadronizado: null, tamanhoBytes: 1000, mime: "application/pdf",
    url: `/financeiro/lancamentos/${u(1)}/anexos/${u(n)}`, enviado: { por: pessoa, em }, substituido: substituido ? { por: pessoa, em } : null,
  });

  it("comprovante, NF e boleto trazem as versões substituídas; documentos ficam cada um por si, no fim", () => {
    const grupos = anexosDaFicha([
      anexo(20, "documento", "2026-11-23T10:00:00.000Z"),
      anexo(21, "comprovante", "2026-11-24T10:00:00.000Z", true),
      anexo(22, "comprovante", "2026-11-25T10:00:00.000Z"),
      anexo(23, "documento", "2026-11-25T11:00:00.000Z"),
      anexo(24, "comprovante", "2026-11-23T09:00:00.000Z", true),
    ]);
    assert.deepEqual(grupos.map((g) => [g.tipo, g.atual?.id, g.anteriores.map((a) => a.id)]), [
      ["comprovante", u(22), [u(21), u(24)]],
      ["documento", u(23), []],
      ["documento", u(20), []],
    ]);
    assert.deepEqual(anexosDaFicha([]), []);
  });

  it("confere tipo e tamanho antes de enviar", () => {
    assert.equal(problemaDoAnexo({ type: "application/pdf", size: 1000 }), null);
    assert.equal(problemaDoAnexo({ type: "image/png", size: 25 * 1024 * 1024 }), null);
    assert.equal(problemaDoAnexo({ type: "image/png", size: 25 * 1024 * 1024 + 1 }), "o arquivo passa de 25 MB.");
    assert.equal(problemaDoAnexo({ type: "text/plain", size: 10 }), "envie PDF, JPG ou PNG.");
    assert.equal(problemaDoAnexo(undefined), "escolha o arquivo.");
  });
});

describe("nova conta a pagar e edição", () => {
  const preenchida = { ...contaAPagarVazia(), empresa: "plugga" as const, fornecedorId: u(2), categoriaId: u(3), contaCorrenteId: u(4), descricao: "  Honorários  ", valor: "1.234,56", vencimento: "2026-12-05", forma: "pix" as const };

  it("aponta cada campo que falta, com o nome do campo da API", () => {
    const { corpo, porCampo } = corpoDaNovaContaAPagar(contaAPagarVazia());
    assert.equal(corpo, undefined);
    // A categoria é opcional (CC14): não aparece entre os campos que faltam.
    assert.deepEqual(Object.keys(porCampo).sort(), ["contaCorrenteId", "descricao", "empresa", "fornecedorId", "valor", "vencimento"]);
  });

  it("monta o corpo com o valor em decimal e sem observação vazia; recusa o valor acima do teto", () => {
    assert.deepEqual(corpoDaNovaContaAPagar(preenchida).corpo, {
      empresa: "plugga", fornecedorId: u(2), categoriaId: u(3), contaCorrenteId: u(4), descricao: "Honorários", valor: "1234.56", vencimento: "2026-12-05", forma: "pix",
    });
    const { categoriaId: _semCategoria, ...semCategoria } = corpoDaNovaContaAPagar({ ...preenchida, categoriaId: "" }).corpo ?? {};
    assert.equal(_semCategoria, undefined);
    assert.equal(semCategoria.descricao, "Honorários");
    assert.ok(corpoDaNovaContaAPagar({ ...preenchida, valor: "1.000.000.000.000,00" }).porCampo.valor);
    assert.ok(corpoDaNovaContaAPagar({ ...preenchida, valor: "0" }).porCampo.valor);
  });

  it("o campo de valor guarda só dígitos, ponto e vírgula, na digitação e no colar", () => {
    assert.equal(valorEmDigitacao("abc1.234,56"), "1.234,56");
    assert.equal(valorEmDigitacao("R$ 27.350,00"), "27.350,00");
    assert.equal(valorEmDigitacao("-12e3"), "123");
    assert.equal(valorEmDigitacao(""), "");
  });

  it("conta sem categoria (a da compra) abre a edição com a categoria em branco", () => {
    const semCategoria = { ...saida, categoria: null } as unknown as Lancamento;
    assert.equal(camposDoLancamento(semCategoria).categoriaId, "");
    // Mudar só a descrição de uma conta sem categoria salva; tirar a categoria de quem tinha, não.
    const antes = camposDoLancamento(semCategoria);
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, descricao: "Outra descrição" }), { corpo: { descricao: "Outra descrição" }, porCampo: {} });
    const comCategoria = camposDoLancamento(saida);
    assert.equal(corpoDaEdicao(comCategoria, { ...comCategoria, categoriaId: "" }).porCampo.categoriaId, "escolha a categoria.");
  });

  it("a edição manda só o que mudou, sem empresa nem valor", () => {
    const antes = camposDoLancamento(saida);
    assert.equal(antes.valor, "3.800,00");
    assert.deepEqual(corpoDaEdicao(antes, antes).corpo, {});
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, descricao: "Honorários de dez ", vencimento: "2026-12-10", valor: "9,99", empresa: "waze" }).corpo, { descricao: "Honorários de dez", vencimento: "2026-12-10" });
    assert.deepEqual(corpoDaEdicao(antes, { ...antes, observacao: "pagar cedo" }).corpo, { observacao: "pagar cedo" });
  });

  it("na saída aprovada, só a Gerente muda fornecedor, conta, forma e vencimento", () => {
    assert.equal(camposTravadosNaAprovada({ tipo: "saida", etapa: "aprovada" }, false), true);
    assert.equal(camposTravadosNaAprovada({ tipo: "saida", etapa: "aprovada" }, true), false);
    assert.equal(camposTravadosNaAprovada({ tipo: "saida", etapa: "aberta" }, false), false);
  });

  it("os menus mostram só as categorias de despesa ativas da empresa, mais a já escolhida se inativa", () => {
    const cat = (id: number, empresa: "plugga" | "waze", tipo: "despesa" | "receita", ativa: boolean, codigo: string) => ({ id: u(id), empresa, codigo, nome: codigo, tipo, natureza: "outros" as const, grupo: { codigo: codigo.slice(0, 4), nome: "G" }, ativa });
    const opcoes = { categorias: [cat(10, "plugga", "despesa", true, "2.10"), cat(11, "plugga", "despesa", true, "2.9"), cat(12, "plugga", "receita", true, "1.01"), cat(13, "waze", "despesa", true, "2.01"), cat(14, "plugga", "despesa", false, "2.05")] };
    assert.deepEqual(categoriasDaSaida(opcoes, "plugga").map((c) => c.codigo), ["2.9", "2.10"]);
    assert.deepEqual(categoriasDaSaida(opcoes, "plugga", u(14)).map((c) => c.codigo), ["2.05", "2.9", "2.10"]);
    assert.deepEqual(categoriasDaSaida(opcoes, null), []);
  });
});

describe("ações da etapa", () => {
  it("o botão do rodapé segue a etapa, só quando a API permite e nunca no cancelado", () => {
    assert.deepEqual(acaoPrincipal(saida), { acao: "aprovar", rotulo: "Aprovar" });
    assert.deepEqual(acaoPrincipal({ etapa: "aprovada", cancelado: false, acoesPermitidas: ["registrar_pagamento", "corrigir_valor"] }), { acao: "registrar_pagamento", rotulo: "Registrar pagamento" });
    assert.equal(acaoPrincipal({ etapa: "aprovada", cancelado: false, acoesPermitidas: ["corrigir_valor"] }), null);
    assert.equal(acaoPrincipal({ etapa: "enviada", cancelado: false, acoesPermitidas: ["registrar_recebimento"] })?.rotulo, "Registrar recebimento");
    assert.equal(acaoPrincipal({ etapa: "paga", cancelado: false, acoesPermitidas: [] }), null);
    assert.equal(acaoPrincipal({ ...saida, cancelado: true }), null);
  });

  it("pagar pede forma, conta, dia não futuro e o comprovante", () => {
    const hoje = "2026-11-24";
    assert.deepEqual(Object.keys(corpoDoPagamento({ forma: "", contaCorrenteId: "", pagoEm: "", temComprovante: false }, hoje).porCampo).sort(), ["comprovante", "contaCorrenteId", "forma", "pagoEm"]);
    assert.equal(corpoDoPagamento({ forma: "pix", contaCorrenteId: u(4), pagoEm: "2026-11-25", temComprovante: true }, hoje).porCampo.pagoEm, "o dia não pode ser futuro.");
    assert.deepEqual(corpoDoPagamento({ forma: "pix", contaCorrenteId: u(4), pagoEm: hoje, temComprovante: true }, hoje).corpo, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: u(4), pagoEm: hoje });
  });

  it("receber leva o valor digitado em decimal, que pode diferir do cobrado", () => {
    const hoje = "2026-11-24";
    assert.deepEqual(corpoDoRecebimento({ contaCorrenteId: u(4), recebidoEm: "2026-11-23", valor: "2.640,50" }, hoje).corpo, { acao: "registrar_recebimento", contaCorrenteId: u(4), recebidoEm: "2026-11-23", valor: "2640.50" });
    assert.deepEqual(Object.keys(corpoDoRecebimento({ contaCorrenteId: "", recebidoEm: "2026-11-30", valor: "0" }, hoje).porCampo).sort(), ["contaCorrenteId", "recebidoEm", "valor"]);
  });

  it("corrigir o valor pede um valor diferente do atual e o motivo", () => {
    assert.equal(corpoDaCorrecao({ valor: "3.800,00", motivo: "juros" }, "3800.00").porCampo.valor, "o valor é o mesmo de agora.");
    assert.equal(corpoDaCorrecao({ valor: "3.950,00", motivo: "  " }, "3800.00").porCampo.motivo, "diga por que o valor mudou.");
    assert.deepEqual(corpoDaCorrecao({ valor: "3.950,00", motivo: " Juros do atraso " }, "3800.00").corpo, { acao: "corrigir_valor", valor: "3950.00", motivo: "Juros do atraso" });
  });

  it("na cobrança recebida a menor, a correção parte do recebido: voltar ao nominal vale", () => {
    // Cobrada por R$ 100 e recebida por R$ 90: a API corrige o valor recebido.
    const recebida = { tipo: "entrada", etapa: "recebida", valor: "100.00", marcos: { recebido: { valor: "90.00" } } } as const;
    assert.equal(valorAtualDaCorrecao(recebida), "90.00");
    assert.deepEqual(corpoDaCorrecao({ valor: "100,00", motivo: "Pagou o restante" }, valorAtualDaCorrecao(recebida)).corpo, { acao: "corrigir_valor", valor: "100.00", motivo: "Pagou o restante" });
    assert.equal(corpoDaCorrecao({ valor: "90,00", motivo: "x" }, valorAtualDaCorrecao(recebida)).porCampo.valor, "o valor é o mesmo de agora.");
  });

  it("fora da cobrança recebida, a correção segue partindo do valor do lançamento", () => {
    assert.equal(valorAtualDaCorrecao({ tipo: "saida", etapa: "paga", valor: "450.00", marcos: { recebido: null } }), "450.00");
    assert.equal(valorAtualDaCorrecao({ tipo: "entrada", etapa: "enviada", valor: "100.00", marcos: { recebido: null } }), "100.00");
    // Recebida sem o registro do recebido (dado antigo): o valor do lançamento.
    assert.equal(valorAtualDaCorrecao({ tipo: "entrada", etapa: "recebida", valor: "100.00", marcos: { recebido: null } }), "100.00");
  });

  it("corrigir o valor da cobrança com boleto gerado ou enviada pede o boleto novo", () => {
    assert.equal(boletoNovoNaCorrecao({ tipo: "entrada", etapa: "boleto_gerado" }), true);
    assert.equal(boletoNovoNaCorrecao({ tipo: "entrada", etapa: "enviada" }), true);
    assert.equal(boletoNovoNaCorrecao({ tipo: "entrada", etapa: "nf_emitida" }), false);
    assert.equal(boletoNovoNaCorrecao({ tipo: "saida", etapa: "aprovada" }), false);
  });

  it("número da NF e canal são obrigatórios e têm teto", () => {
    assert.equal(textoDaAcao("  ", 60, "informe o número da NF."), "informe o número da NF.");
    assert.equal(textoDaAcao("x".repeat(61), 60, "?"), "use até 60 caracteres.");
    assert.equal(textoDaAcao("NFS-e 410", 60, "?"), null);
  });
});


describe("registrar a NF pela ficha (PLU-361)", () => {
  const hoje = "2026-11-27";
  const base = { numero: "410", emitidaEm: "2026-11-20", valor: "2.640,00", modelo: "nfse" as const };
  it("monta a ação com o número da nota, a emissão, o valor em decimal e o modelo", () => {
    assert.deepEqual(corpoDoRegistroDaNf(base, hoje).corpo, { acao: "registrar_nf", numero: "410", emitidaEm: "2026-11-20", valor: "2640.00", modelo: "nfse" });
  });
  it("o número aceita pontos e zeros à esquerda e sai como a nota o guarda", () => {
    assert.equal(corpoDoRegistroDaNf({ ...base, numero: " 000.410 " }, hoje).corpo?.numero, "410");
  });
  it("recusa número com letras ou barra (NFS-e 2026/410), vazio, zero e com mais de 9 algarismos", () => {
    for (const numero of ["NFS-e 2026/410", "2026/000410", "", "0", "1234567890"]) assert.ok(corpoDoRegistroDaNf({ ...base, numero }, hoje).porCampo.numero, numero);
  });
  it("a emissão é obrigatória e não é futura; o valor é maior que zero", () => {
    assert.ok(corpoDoRegistroDaNf({ ...base, emitidaEm: "" }, hoje).porCampo.emitidaEm);
    assert.ok(corpoDoRegistroDaNf({ ...base, emitidaEm: "2026-11-28" }, hoje).porCampo.emitidaEm);
    assert.ok(corpoDoRegistroDaNf({ ...base, valor: "0" }, hoje).porCampo.valor);
    assert.ok(corpoDoRegistroDaNf({ ...base, valor: "" }, hoje).porCampo.valor);
  });
  it("diz todos os campos com problema de uma vez, sem corpo", () => {
    const r = corpoDoRegistroDaNf({ numero: "x", emitidaEm: "", valor: "0", modelo: "nfse" }, hoje);
    assert.equal(r.corpo, undefined);
    assert.deepEqual(Object.keys(r.porCampo).sort(), ["emitidaEm", "numero", "valor"]);
  });
});

describe("o arquivo da NF é o da nota: PDF ou XML (PLU-361)", () => {
  const mb = 1024 * 1024;
  it("aceita PDF e XML, pelo tipo ou pela extensão (o navegador nem sempre diz o tipo do XML)", () => {
    assert.equal(problemaDoArquivoDaNf({ type: "application/pdf", name: "DANFE.pdf", size: 3 * mb }), null);
    assert.equal(problemaDoArquivoDaNf({ type: "text/xml", name: "nota.xml", size: 40_000 }), null);
    assert.equal(problemaDoArquivoDaNf({ type: "application/xml", name: "nota.xml", size: 40_000 }), null);
    assert.equal(problemaDoArquivoDaNf({ type: "", name: "NFe3526.XML", size: 40_000 }), null);
  });
  it("recusa imagem, outros tipos, vazio e mais de 25 MB; o XML acima de 2 MB não é lido pelo servidor", () => {
    assert.ok(problemaDoArquivoDaNf({ type: "image/png", name: "foto.png", size: 1000 }));
    assert.ok(problemaDoArquivoDaNf({ type: "application/pdf", name: "a.pdf", size: 0 }));
    assert.ok(problemaDoArquivoDaNf({ type: "application/pdf", name: "a.pdf", size: 25 * mb + 1 }));
    assert.ok(problemaDoArquivoDaNf({ type: "text/xml", name: "a.xml", size: 2 * mb + 1 }));
    assert.equal(problemaDoArquivoDaNf(undefined), "escolha o arquivo.");
  });
});
