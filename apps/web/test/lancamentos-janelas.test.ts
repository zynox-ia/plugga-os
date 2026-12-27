import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AnexoDoLancamento, ContaCorrente, Lancamento } from "@plugga/shared";

import { camposParaEdicao, corpoDaEdicaoDoLancamento, permissoesDaEdicao, valorMudou } from "../app/lib/edicao-do-lancamento.ts";
import {
  anexoInicial,
  anexoNovo,
  arquivosAtuais,
  bancoDoLancamento,
  acaoDaRecusa,
  acaoDoEstorno,
  acaoDoCancelamento,
  botoesDaDespesa,
  contasParaPagar,
  dataPorExtensoCurta,
  faixaDoVencimento,
  formasParaPagar,
  mensagemDaFalhaDoPagamento,
  metaDoAnexo,
  motivoDaRecusa,
  ordenarAnexos,
  podeSubstituirAnexo,
  seloDaDespesa,
  situacaoDoPagamento,
  subtitulosDaDespesa,
  subtituloDosAnexos,
  ACAO_DO_CANCELAMENTO,
  pedeMotivoNoBotaoVermelho,
  TEXTOS_DA_RECUSA,
  TEXTOS_DO_CANCELAMENTO,
  tituloDaDespesa,
  vencimentoNoApoio,
} from "../app/lib/janelas-do-lancamento.ts";
import { bancoDaConta, logoDaConta, logoDoBanco } from "../app/lib/logo-do-banco.ts";
import { categoriasParaEscolher } from "../app/lib/tarefas-do-financeiro.ts";

const u = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, "0")}`;

function despesa(extra: Partial<Lancamento> = {}): Lancamento {
  return {
    id: u(1), tipo: "saida", codigo: "CP-0012", empresa: "waze", etapa: "aberta", coluna: "aberto", emCobranca: false, cancelado: false,
    favorecido: { tipo: "fornecedor", id: u(2), nome: "Elétrica Norte" },
    categoria: { id: u(3), codigo: "2.01", nome: "Materiais", tipo: "despesa", natureza: "material" },
    contaCorrente: { id: u(4), nome: "BB Obras" }, projeto: { id: u(5), nome: "Residencial" }, responsavel: { id: u(6), nome: "Ana" },
    descricao: "Cabos e conectores", valor: "8940.00", vencimento: "2026-12-28", competencia: null, prazo: { situacao: "no_prazo", dias: 7 },
    liquidadoEm: null, anexos: 0, comprovante: null, origem: { tipo: "avulsa", pedidoDeCompra: null }, createdAt: "2026-12-20T10:00:00.000Z", forma: "boleto",
    observacao: null,
    marcos: { criado: { por: null, em: "2026-12-20T10:00:00.000Z" }, aprovado: null, pago: null, recebido: null, conciliado: null, cancelado: null },
    acoesPermitidas: ["aprovar", "cancelar", "recusar", "corrigir_valor"], podeEditar: true, podeEditarProjeto: true, updatedAt: "2026-12-20T10:00:00.000Z",
    arquivos: [], comprovanteAtual: null, linhaDoTempo: [], nf: null, envio: null, cobrancas: [], ucs: [], pendencias: [],
    ...extra,
  } as Lancamento;
}

const conta = (n: number, extra: Partial<ContaCorrente> = {}): ContaCorrente => ({ id: u(100 + n), empresa: "waze", nome: `Conta ${n}`, banco: null, agencia: null, numero: null, ativa: true, ...extra });
const anexo = (n: number, extra: Partial<AnexoDoLancamento> = {}): AnexoDoLancamento => ({
  id: u(200 + n), tipo: "documento", nome: `arquivo-${n}.pdf`, nomePadronizado: null, tamanhoBytes: 182 * 1024, mime: "application/pdf", url: `/x/${n}`,
  enviado: { por: null, em: `2026-12-${String(10 + n).padStart(2, "0")}T15:00:00.000Z` }, substituido: null, ...extra,
});

describe("janela da despesa: selo, faixa e textos", () => {
  it("o selo vem do estado real: para aprovar, pendente, em atraso, paga, conciliada, cancelada", () => {
    assert.deepEqual(seloDaDespesa(despesa()), { rotulo: "Para aprovar", tom: "aprovar" });
    assert.deepEqual(seloDaDespesa(despesa({ etapa: "aprovada" })), { rotulo: "Pendente", tom: "pendente" });
    assert.deepEqual(seloDaDespesa(despesa({ etapa: "aprovada", prazo: { situacao: "vencido", dias: -2 } })), { rotulo: "Em atraso", tom: "atrasada" });
    assert.deepEqual(seloDaDespesa(despesa({ etapa: "aberta", prazo: { situacao: "vencido", dias: -2 } })), { rotulo: "Em atraso", tom: "atrasada" });
    assert.equal(seloDaDespesa(despesa({ etapa: "paga", prazo: null })).rotulo, "Paga");
    assert.equal(seloDaDespesa(despesa({ etapa: "conciliada", prazo: null })).rotulo, "Conciliada");
    assert.deepEqual(seloDaDespesa(despesa({ cancelado: true, prazo: null })), { rotulo: "Cancelada", tom: "cancelada" });
  });

  it("a faixa diz quando vence, em palavras", () => {
    assert.deepEqual(faixaDoVencimento(despesa()), { destaque: "Vence em 7 dias", apoio: "28 dez 2026" });
    assert.equal(faixaDoVencimento(despesa({ prazo: { situacao: "vence_hoje", dias: 0 } })).destaque, "Vence hoje");
    assert.equal(faixaDoVencimento(despesa({ prazo: { situacao: "no_prazo", dias: 1 } })).destaque, "Vence amanhã");
    assert.equal(faixaDoVencimento(despesa({ prazo: { situacao: "vencido", dias: -1 } })).destaque, "Venceu há 1 dia");
    assert.equal(faixaDoVencimento(despesa({ prazo: { situacao: "vencido", dias: -17 } })).destaque, "Venceu há 17 dias");
    assert.deepEqual(faixaDoVencimento(despesa({ liquidadoEm: "2026-12-21", prazo: null })), { destaque: "Paga em 21 dez 2026", apoio: "Vencimento 28 dez 2026" });
    assert.deepEqual(faixaDoVencimento(despesa({ cancelado: true, prazo: null })), { destaque: "Cancelada", apoio: "Vencia em 28 dez 2026" });
  });

  it("a data curta e o vencimento dos pop-ups", () => {
    assert.equal(dataPorExtensoCurta("2026-01-05"), "5 jan 2026");
    assert.equal(vencimentoNoApoio(despesa()), "vence em 28 dez");
    assert.equal(vencimentoNoApoio(despesa({ prazo: { situacao: "vence_hoje", dias: 0 } })), "vence hoje");
    assert.equal(vencimentoNoApoio(despesa({ vencimento: "2026-12-14", prazo: { situacao: "vencido", dias: -7 } })), "venceu em 14 dez");
  });

  it("o título é a descrição; o favorecido fica no subtítulo (desktop e celular)", () => {
    const l = despesa();
    assert.equal(tituloDaDespesa(l), "Cabos e conectores");
    assert.equal(tituloDaDespesa(despesa({ descricao: "  " })), "Elétrica Norte");
    assert.deepEqual(subtitulosDaDespesa(l), { desktop: "CP-0012 · Despesa da Waze Energia · Elétrica Norte", celular: "Elétrica Norte · Waze Energia" });
  });

  it("o banco do pagamento: o do cadastro da conta; sem ele, o nome da conta", () => {
    const opcoes = { contasCorrentes: [conta(4, { id: u(4), banco: "Banco do Brasil" })] };
    assert.equal(bancoDoLancamento(despesa(), opcoes)?.nome, "Banco do Brasil");
    assert.equal(bancoDoLancamento(despesa(), null)?.nome, "BB Obras");
    assert.equal(bancoDoLancamento(despesa({ contaCorrente: null }), opcoes), null);
  });
});

describe("janela da despesa: quais botões aparecem", () => {
  it("para aprovar: a Gerente vê Recusar, Editar e Aprovar", () => {
    assert.deepEqual(botoesDaDespesa(despesa(), true), { recusar: { rotulo: "Recusar" }, editar: true, aprovar: true, pagar: false, corrigirValor: false });
  });

  it("para aprovar, quem não é Gerente não vê Aprovar", () => {
    const b = botoesDaDespesa(despesa({ acoesPermitidas: ["cancelar", "recusar", "corrigir_valor"] }), true);
    assert.equal(b.aprovar, false);
    assert.equal(b.recusar?.rotulo, "Recusar");
    assert.equal(b.editar, true);
  });

  it("aprovada: Registrar pagamento e Editar; a Gerente também cancela", () => {
    const gerente = botoesDaDespesa(despesa({ etapa: "aprovada", acoesPermitidas: ["cancelar", "recusar", "corrigir_valor", "registrar_pagamento"] }), true);
    assert.equal(gerente.pagar, true);
    assert.deepEqual(gerente.recusar, { rotulo: "Cancelar despesa" });
    const membro = botoesDaDespesa(despesa({ etapa: "aprovada", acoesPermitidas: ["registrar_pagamento"] }), true);
    assert.deepEqual(membro, { recusar: null, editar: true, aprovar: false, pagar: true, corrigirValor: false });
  });

  it("paga: o Editar parcial (Valor e Centro de custo) para quem corrige o valor ou muda o centro de custo; quem não pode nenhum dos dois só lê", () => {
    assert.equal(botoesDaDespesa(despesa({ etapa: "paga", podeEditar: false, acoesPermitidas: [], podeEditarProjeto: true } as never), true).corrigirValor, true);
    assert.deepEqual(botoesDaDespesa(despesa({ etapa: "paga", podeEditar: false, acoesPermitidas: ["corrigir_valor"] }), true), { recusar: null, editar: false, aprovar: false, pagar: false, corrigirValor: true });
    assert.deepEqual(botoesDaDespesa(despesa({ etapa: "paga", podeEditar: false, acoesPermitidas: [], podeEditarProjeto: false }), true), { recusar: null, editar: false, aprovar: false, pagar: false, corrigirValor: false });
  });

  it("cancelada: só leitura", () => {
    assert.deepEqual(botoesDaDespesa(despesa({ cancelado: true, podeEditar: false, acoesPermitidas: [] }), true), { recusar: null, editar: false, aprovar: false, pagar: false, corrigirValor: false });
  });

  it("sem as opções (a leitura falhou), Editar e Corrigir valor ficam desligados", () => {
    assert.equal(botoesDaDespesa(despesa(), false).editar, false);
    assert.equal(botoesDaDespesa(despesa({ etapa: "paga", podeEditar: false, acoesPermitidas: ["corrigir_valor"] }), false).corrigirValor, false);
    assert.equal(botoesDaDespesa(despesa(), false).aprovar, true);
  });
});

describe("recusar despesa", () => {
  it("os textos mudam na despesa já aprovada", () => {
    assert.equal(TEXTOS_DA_RECUSA.titulo, "Recusar esta despesa?");
    assert.equal(TEXTOS_DO_CANCELAMENTO.titulo, "Cancelar esta despesa?");
  });

  it("a recusa e o cancelamento de conta de pedido exigem motivo, a avulsa aprovada mantém o cancelamento simples", () => {
    assert.equal(pedeMotivoNoBotaoVermelho("aberta"), true);
    assert.equal(pedeMotivoNoBotaoVermelho("aprovada"), false);
    assert.deepEqual(acaoDaRecusa("Valor acima do orçado"), { acao: "recusar", motivo: "Valor acima do orçado" });
    assert.deepEqual(ACAO_DO_CANCELAMENTO, { acao: "cancelar" });
    assert.deepEqual(acaoDoCancelamento(false, ""), ACAO_DO_CANCELAMENTO);
    assert.equal(acaoDoCancelamento(true, "  "), null);
    assert.equal(acaoDoCancelamento(true, "x".repeat(501)), null);
    assert.deepEqual(acaoDoCancelamento(true, "  Sem dívida  "), { acao: "cancelar", motivo: "Sem dívida" });
    // O botão Recusar só vale com a ação `recusar` na despesa por aprovar (o `cancelar` sozinho não basta), e Cancelar despesa com o `cancelar` na aprovada.
    assert.equal(botoesDaDespesa(despesa({ acoesPermitidas: ["aprovar", "cancelar"] }), true).recusar, null);
    assert.deepEqual(botoesDaDespesa(despesa({ etapa: "aprovada", acoesPermitidas: ["cancelar", "recusar"] }), true).recusar, { rotulo: "Cancelar despesa" });
    assert.equal(botoesDaDespesa(despesa({ etapa: "aprovada", acoesPermitidas: ["recusar"] }), true).recusar, null);
  });

  it("o estorno exige o motivo e envia a versão escolhida", () => {
    assert.ok(acaoDoEstorno("versão anterior", "   ").erro);
    assert.ok(acaoDoEstorno("versão anterior", "x".repeat(501)).erro);
    assert.deepEqual(acaoDoEstorno("versão anterior", "  Banco errado  ").corpo, {
      acao: "estornar_pagamento", pagamentoVisto: "versão anterior", motivo: "Banco errado",
    });
  });

  it("o motivo é obrigatório, sem espaços repetidos e de até 500 caracteres", () => {
    assert.ok(motivoDaRecusa("   ").erro);
    assert.equal(motivoDaRecusa("  Valor   acima do orçado ").motivo, "Valor acima do orçado");
    assert.ok(motivoDaRecusa("x".repeat(501)).erro);
  });

  it("a lista do motivo não tem a opção \"sem\" e oferece criar o que não existe", () => {
    const ja = ["Fatura duplicada", "Valor acima do orçado"];
    assert.deepEqual(categoriasParaEscolher(ja, "", { comSem: false }).map((o) => o.tipo), ["existente", "existente"]);
    assert.deepEqual(categoriasParaEscolher(ja, "", { comSem: true }).map((o) => o.tipo), ["sem", "existente", "existente"]);
    assert.deepEqual(categoriasParaEscolher(ja, "orcado", { comSem: false }), [{ tipo: "existente", categoria: "Valor acima do orçado" }, { tipo: "criar", categoria: "orcado" }]);
    assert.deepEqual(categoriasParaEscolher([], "Cliente desistiu", { comSem: false }), [{ tipo: "criar", categoria: "Cliente desistiu" }]);
    assert.deepEqual(categoriasParaEscolher(ja, "fatura duplicada", { comSem: false }), [{ tipo: "existente", categoria: "Fatura duplicada" }]);
  });
});

describe("registrar pagamento", () => {
  const hoje = "2026-12-21";
  const base = { forma: "pix" as const, contaCorrenteId: u(104), pagoEm: hoje, temComprovante: true };

  it("sem comprovante o botão não liga, sem frase de ajuda fixa (Figma 02G)", () => {
    const s = situacaoDoPagamento({ ...base, temComprovante: false }, hoje);
    assert.equal(s.podeEnviar, false);
    assert.equal(s.corpo, undefined);
    assert.equal(s.ajuda, null);
    assert.ok(s.porCampo.comprovante);
  });

  it("com tudo e o comprovante, monta a ação", () => {
    const s = situacaoDoPagamento(base, hoje);
    assert.equal(s.podeEnviar, true);
    assert.equal(s.ajuda, null);
    assert.deepEqual(s.corpo, { acao: "registrar_pagamento", forma: "pix", contaCorrenteId: u(104), pagoEm: hoje });
  });

  it("o dia não pode ser futuro, e banco e forma são obrigatórios", () => {
    assert.equal(situacaoDoPagamento({ ...base, pagoEm: "2026-12-22" }, hoje).porCampo.pagoEm, "O dia do pagamento não pode ser futuro.");
    assert.equal(situacaoDoPagamento({ ...base, pagoEm: "" }, hoje).podeEnviar, false);
    assert.ok(situacaoDoPagamento({ ...base, contaCorrenteId: "" }, hoje).porCampo.contaCorrenteId);
    assert.ok(situacaoDoPagamento({ ...base, forma: "" }, hoje).porCampo.forma);
    assert.equal(situacaoDoPagamento({ ...base, contaCorrenteId: "", temComprovante: false }, hoje).ajuda, "Escolha o banco de onde saiu o pagamento.");
    assert.equal(situacaoDoPagamento({ ...base, contaCorrenteId: "" }, hoje).ajuda, "Escolha o banco de onde saiu o pagamento.");
  });

  it("se o pagamento falha depois do comprovante, a mensagem diz que o arquivo ficou", () => {
    assert.equal(mensagemDaFalhaDoPagamento(false, "O dia não pode ser futuro."), "O dia não pode ser futuro.");
    const m = mensagemDaFalhaDoPagamento(true, "O lançamento mudou.");
    assert.match(m, /^O comprovante foi anexado, mas o pagamento não foi registrado: o lançamento mudou\./);
    assert.match(m, /não precisa enviar o comprovante outra vez/);
  });

  it("as contas são as ativas da empresa (a atual entra mesmo inativa) e a forma vem das opções", () => {
    const opcoes = { contasCorrentes: [conta(1), conta(2, { ativa: false }), conta(3, { empresa: "plugga" }), conta(4, { id: u(4), ativa: false })] };
    assert.deepEqual(contasParaPagar(opcoes, { empresa: "waze", contaCorrente: null }).map((c) => c.nome), ["Conta 1"]);
    assert.deepEqual(contasParaPagar(opcoes, { empresa: "waze", contaCorrente: { id: u(4), nome: "x" } }).map((c) => c.nome), ["Conta 1", "Conta 4"]);
    assert.deepEqual(contasParaPagar(null, { empresa: "waze", contaCorrente: null }), []);
    assert.deepEqual(formasParaPagar({ formasDePagamento: ["pix"] }), ["pix"]);
    assert.equal(formasParaPagar(null).length, 5);
  });
});

describe("anexos da despesa", () => {
  it("os atuais vêm primeiro (comprovante e boleto antes dos documentos); as versões anteriores, depois", () => {
    const lista = [
      anexo(1, { tipo: "documento" }), anexo(2, { tipo: "boleto" }), anexo(3, { tipo: "boleto", substituido: { por: null, em: "2026-12-15T10:00:00.000Z" } }),
      anexo(4, { tipo: "comprovante" }), anexo(5, { tipo: "documento" }),
    ];
    assert.deepEqual(ordenarAnexos(lista).map((a) => a.id), [u(204), u(202), u(205), u(201), u(203)]);
    assert.equal(anexoInicial(lista), u(204));
    assert.equal(anexoInicial([]), null);
    assert.equal(arquivosAtuais(lista), 4);
  });

  it("o subtítulo conta os arquivos atuais", () => {
    assert.equal(subtituloDosAnexos("Cabos", 0), "Cabos · nenhum arquivo");
    assert.equal(subtituloDosAnexos("Cabos", 1), "Cabos · 1 arquivo");
    assert.equal(subtituloDosAnexos("Cabos", 2), "Cabos · 2 arquivos");
  });

  it("a linha do arquivo: tipo, tamanho e dia", () => {
    assert.equal(metaDoAnexo(anexo(9, { tipo: "boleto" })), "Boleto · 182 KB · 19 dez");
    assert.match(metaDoAnexo(anexo(9, { tipo: "boleto", substituido: { por: null, em: "2026-12-20T10:00:00.000Z" } })), /versão anterior$/);
  });

  it("Substituir vale para o atual de comprovante e boleto, e nunca no cancelado", () => {
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "boleto" }), false), true);
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "comprovante" }), false), true);
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "documento" }), false), false);
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "nf" }), false), false);
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "boleto", substituido: { por: null, em: "2026-12-15T10:00:00.000Z" } }), false), false);
    assert.equal(podeSubstituirAnexo(anexo(1, { tipo: "boleto" }), true), false);
  });

  it("depois de enviar, o anexo novo abre na prévia", () => {
    const antes = [anexo(1, { tipo: "boleto" })];
    const depois = [anexo(1, { tipo: "boleto", substituido: { por: null, em: "2026-12-20T10:00:00.000Z" } }), anexo(2, { tipo: "boleto" })];
    assert.equal(anexoNovo(antes, depois), u(202));
    assert.equal(anexoNovo(antes, antes), null);
  });
});

describe("logotipo do banco", () => {
  it("acha o logotipo pelo texto do cadastro, sem acento nem maiúscula", () => {
    assert.equal(logoDoBanco("Itaú"), "/brand/bancos/itau.svg");
    assert.equal(logoDoBanco("ITAU Unibanco"), "/brand/bancos/itau.svg");
    assert.equal(logoDoBanco("Banco do Brasil"), "/brand/bancos/banco-do-brasil.svg");
    assert.equal(logoDoBanco("BB"), "/brand/bancos/banco-do-brasil.svg");
    assert.equal(logoDoBanco("Sicoob"), "/brand/bancos/sicoob.svg");
    assert.equal(logoDoBanco("Banco Inter"), "/brand/bancos/inter.svg");
    assert.equal(logoDoBanco("Banco da Amazônia"), "/brand/bancos/banco-da-amazonia.svg");
  });

  it("banco sem logotipo, e texto vazio, voltam nulos (a tela mostra o ícone neutro)", () => {
    assert.equal(logoDoBanco("Banco A"), null);
    assert.equal(logoDoBanco("Banco Fictício"), null);
    assert.equal(logoDoBanco(""), null);
    assert.equal(logoDoBanco(null), null);
    assert.equal(logoDoBanco("Internacional Corretora"), null);
  });

  it("a conta usa o banco e, sem ele, o nome; o \"Caixa\" da empresa não é a Caixa Econômica", () => {
    assert.equal(logoDaConta({ nome: "BB Obras", banco: null }), "/brand/bancos/banco-do-brasil.svg");
    assert.equal(logoDaConta({ nome: "Conta principal", banco: "Sicoob" }), "/brand/bancos/sicoob.svg");
    assert.equal(logoDaConta({ nome: "Caixa", banco: null }), null);
    assert.equal(logoDaConta({ nome: "Caixa", banco: "Caixa" }), "/brand/bancos/caixa.svg");
    assert.equal(bancoDaConta({ nome: "BB Obras", banco: "Banco do Brasil" }), "Banco do Brasil");
    assert.equal(bancoDaConta({ nome: "BB Obras", banco: null }), "BB Obras");
  });
});

describe("editar lançamento", () => {
  const l = () => despesa({ observacao: "Pagar até o meio-dia" });
  const permissoes = (extra = {}) => ({ ...permissoesDaEdicao(l(), true), ...extra });

  it("abre preenchido com o que o lançamento tem", () => {
    const c = camposParaEdicao(l());
    assert.equal(c.valor, "8.940,00");
    assert.equal(c.descricao, "Cabos e conectores");
    assert.equal(c.fornecedorId, u(2));
    assert.equal(c.responsavelId, u(6));
    assert.equal(c.projetoId, u(5));
    assert.equal(c.forma, "boleto");
  });

  it("sem mudar nada, não há o que salvar", () => {
    const r = corpoDaEdicaoDoLancamento(l(), camposParaEdicao(l()), permissoes(), "");
    assert.deepEqual(r.corpo, {});
    assert.equal(r.correcao, null);
    assert.deepEqual(r.porCampo, {});
  });

  it("o PATCH leva só o que mudou, e a observação apagada vai como null", () => {
    const antes = camposParaEdicao(l());
    const r = corpoDaEdicaoDoLancamento(l(), { ...antes, descricao: " Cabos novos ", observacao: "", vencimento: "2026-12-30", projetoId: "", responsavelId: u(7) }, permissoes(), "");
    assert.deepEqual(r.corpo, { descricao: "Cabos novos", observacao: null, vencimento: "2026-12-30", projetoId: null, responsavelId: u(7) });
  });

  it("o valor não vai no PATCH: muda pela correção, que pede o motivo", () => {
    const antes = camposParaEdicao(l());
    const sem = corpoDaEdicaoDoLancamento(l(), { ...antes, valor: "9.000,00" }, permissoes(), "");
    assert.ok(sem.porCampo.motivoDaCorrecao);
    assert.equal(sem.correcao, null);
    const com = corpoDaEdicaoDoLancamento(l(), { ...antes, valor: "9.000,00" }, permissoes(), "Juros do atraso");
    assert.deepEqual(com.correcao, { acao: "corrigir_valor", valor: "9000.00", motivo: "Juros do atraso" });
    assert.equal("valor" in com.corpo, false);
  });

  it("valor inválido ou apagado é erro do campo", () => {
    const antes = camposParaEdicao(l());
    assert.ok(corpoDaEdicaoDoLancamento(l(), { ...antes, valor: "" }, permissoes(), "x").porCampo.valor);
    assert.ok(corpoDaEdicaoDoLancamento(l(), { ...antes, valor: "abc" }, permissoes(), "x").porCampo.valor);
  });

  it("sem a ação corrigir_valor, o valor não muda (quem não é Gerente na aprovada)", () => {
    const aprovada = despesa({ etapa: "aprovada", acoesPermitidas: ["registrar_pagamento"] });
    const p = permissoesDaEdicao(aprovada, false);
    assert.equal(p.podeCorrigirValor, false);
    assert.equal(p.camposTravados, true);
    const r = corpoDaEdicaoDoLancamento(aprovada, { ...camposParaEdicao(aprovada), valor: "1,00", forma: "pix", vencimento: "2027-01-02", descricao: "Outra" }, p, "");
    assert.equal(r.correcao, null);
    assert.deepEqual(r.corpo, { descricao: "Outra" });
  });

  it("a Gerente muda fornecedor, banco, forma e vencimento da aprovada; o fornecedor da compra não muda", () => {
    const aprovada = despesa({ etapa: "aprovada", acoesPermitidas: ["cancelar", "corrigir_valor", "registrar_pagamento"] });
    const p = permissoesDaEdicao(aprovada, true);
    assert.equal(p.camposTravados, false);
    const r = corpoDaEdicaoDoLancamento(aprovada, { ...camposParaEdicao(aprovada), forma: "pix", fornecedorId: u(9) }, p, "");
    assert.deepEqual(r.corpo, { forma: "pix", fornecedorId: u(9) });
    const daCompra = despesa({ origem: { tipo: "pedido_de_compra", pedidoDeCompra: { id: u(1), numero: 1 } } });
    const r2 = corpoDaEdicaoDoLancamento(daCompra, { ...camposParaEdicao(daCompra), fornecedorId: u(9) }, permissoesDaEdicao(daCompra, true), "");
    assert.deepEqual(r2.corpo, {});
  });

  it("sem saber se é Gerente, deduz pela ação de cancelar a aprovada", () => {
    assert.equal(permissoesDaEdicao(despesa({ etapa: "aprovada", acoesPermitidas: ["registrar_pagamento"] }), undefined).camposTravados, true);
    assert.equal(permissoesDaEdicao(despesa({ etapa: "aprovada", acoesPermitidas: ["cancelar", "registrar_pagamento"] }), undefined).camposTravados, false);
  });

  it("o centro de custo só vai quando pode mudar", () => {
    const antes = camposParaEdicao(l());
    const r = corpoDaEdicaoDoLancamento(l(), { ...antes, projetoId: "" }, permissoes({ projetoMuda: false }), "");
    assert.equal("projetoId" in r.corpo, false);
  });

  it("corrigir o valor da paga: só valor e motivo, o resto fica como está", () => {
    const paga = despesa({ etapa: "paga", podeEditar: false, acoesPermitidas: ["corrigir_valor"] });
    const p = permissoesDaEdicao(paga, true, true);
    const r = corpoDaEdicaoDoLancamento(paga, { ...camposParaEdicao(paga), valor: "8.000,00", descricao: "Trocada" }, p, "Desconto do fornecedor");
    assert.deepEqual(r.corpo, {});
    assert.deepEqual(r.correcao, { acao: "corrigir_valor", valor: "8000.00", motivo: "Desconto do fornecedor" });
    assert.ok(corpoDaEdicaoDoLancamento(paga, { ...camposParaEdicao(paga), valor: "8.000,00" }, p, " ").porCampo.motivoDaCorrecao);
  });

  it("a receita não leva fornecedor nem forma no PATCH", () => {
    const receita = despesa({ tipo: "entrada", codigo: "CR-0001", forma: null, favorecido: { tipo: "cliente", id: u(8), nome: "Cliente" }, acoesPermitidas: [] });
    const r = corpoDaEdicaoDoLancamento(receita, { ...camposParaEdicao(receita), descricao: "Gestão jan", forma: "pix", fornecedorId: u(9) }, permissoesDaEdicao(receita, false), "");
    assert.deepEqual(r.corpo, { descricao: "Gestão jan" });
  });

  it("o campo do motivo da correção aparece quando o valor muda", () => {
    assert.equal(valorMudou({ valor: "8940.00" }, "8.940,00"), false);
    assert.equal(valorMudou({ valor: "8940.00" }, "8.940,01"), true);
    assert.equal(valorMudou({ valor: "8940.00" }, "abc"), true);
  });
});

describe("correção pela edição: o saldo visto", () => {
  it("vai junto, para a API recusar a tela velha", () => {
    const paga = despesa({ etapa: "paga", podeEditar: false, saldoEmAberto: "0.00", acoesPermitidas: ["corrigir_valor"] });
    const r = corpoDaEdicaoDoLancamento(paga, { ...camposParaEdicao(paga), valor: "8.000,00" }, permissoesDaEdicao(paga, true), "Desconto do fornecedor");
    assert.equal(r.correcao?.saldoEsperado, "0.00");
  });
});

describe("correção pela edição: o recebimento corrigido", () => {
  const corrigir = (baixas: unknown[], etapa = "recebida") => {
    const recebida = despesa({ tipo: "entrada", codigo: "CR-0001", etapa, podeEditar: false, saldoEmAberto: "0.00", forma: null, favorecido: { tipo: "cliente", id: u(8), nome: "Cliente" }, acoesPermitidas: ["corrigir_valor"], baixas } as never);
    return corpoDaEdicaoDoLancamento(recebida, { ...camposParaEdicao(recebida), valor: "8.000,00" }, permissoesDaEdicao(recebida, true), "Juros do atraso").correcao;
  };
  const baixa = (n: number, tipo = "recebimento", estornada: unknown = null) => ({ id: u(n), tipo, estornada });

  it("com um recebimento ativo, vai o dele: sem isso a API não aceita a quitada", () => {
    assert.equal(corrigir([baixa(1, "recebimento", { motivo: "x" }), baixa(2), baixa(3, "desconto")])?.baixaId, u(2));
  });
  it("com mais de um, não escolhe por ninguém", () => {
    assert.equal(corrigir([baixa(1), baixa(2)])?.baixaId, undefined);
  });
  it("recebida em parte: corrige o cobrado, não o recebimento", () => {
    const c = corrigir([baixa(1)], "gerada");
    assert.equal(c?.valor, "8000.00");
    assert.equal(c?.baixaId, undefined);
  });
});
