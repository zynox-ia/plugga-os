import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  acaoDoCartao,
  andamentoDasCompras,
  casaComBusca,
  diasDasEtapas,
  motivoDaDevolucao,
  MOTIVOS_DA_DEVOLUCAO,
  nomeDoDestino,
  ordenarPedidos,
  OUTRO_MOTIVO,
  pagina,
  pedidosDaAba,
  prazoCurto,
  prazoDaJanela,
  proximaOrdem,
  proximoPasso,
  textoDoLote,
  textoDosItens,
} from "../app/lib/compras-tela.ts";

type Resumo = Parameters<typeof pedidosDaAba>[1]["todos"][number];
const cartao = (parcial: Record<string, unknown> = {}) => ({ acoesPermitidas: [] as string[], cobertura: null, cotacoes: [], podeRegistrarCotacao: false, concluidoEm: null, ...parcial });
const resumo = (parcial: Record<string, unknown> = {}) => ({
  id: "a", numero: 142, titulo: "Kit solar", destino: { tipo: "interno", obra: null, cliente: null }, etapa: "cotacoes", situacao: "em_andamento",
  situacaoDoPrazo: "no_prazo", prazoDaEtapaEm: "2026-12-23T23:00:00.000Z", valor: null, cartao: cartao(), ...parcial,
}) as unknown as Resumo;

describe("o card e a linha", () => {
  it("nomeia o destino e os itens", () => {
    assert.equal(nomeDoDestino({ tipo: "obra", obra: { id: "1", nome: "Ponta Negra" }, cliente: null }), "Ponta Negra");
    assert.equal(nomeDoDestino({ tipo: "interno", obra: null, cliente: null }), "Uso interno");
    assert.equal(textoDosItens({ total: 1, quantidade: "300", unidade: "m" }), "300 m");
    assert.equal(textoDosItens({ total: 3, quantidade: null, unidade: null }), "3 itens");
    assert.equal(textoDosItens(undefined), "");
  });

  it("escreve o prazo pela situação", () => {
    const agora = new Date("2026-12-24T15:00:00.000Z");
    assert.deepEqual(prazoCurto(resumo(), agora), { texto: "23 dez", tom: "normal" });
    assert.deepEqual(prazoCurto(resumo({ situacaoDoPrazo: "vence_hoje" }), agora), { texto: "Vence hoje", tom: "hoje" });
    assert.deepEqual(prazoCurto(resumo({ situacaoDoPrazo: "vencido" }), agora), { texto: "há 1 dia", tom: "atrasado" });
    assert.deepEqual(prazoCurto(resumo({ situacao: "concluido", cartao: cartao({ concluidoEm: "2026-12-08T15:00:00.000Z" }) }), agora), { texto: "8 dez", tom: "concluido" });
    assert.deepEqual(prazoCurto(resumo({ situacao: "cancelado" }), agora), { texto: "Cancelado", tom: "cancelado" });
    assert.equal(prazoCurto(resumo({ prazoDaEtapaEm: null, situacaoDoPrazo: null }), agora), null);
  });

  it("só oferece o botão a quem pode agir", () => {
    assert.equal(acaoDoCartao(resumo({ etapa: "aprovacao_compra" })), null);
    assert.equal(acaoDoCartao(resumo({ etapa: "aprovacao_compra", cartao: cartao({ acoesPermitidas: ["aprovar"] }) }))?.janela, "aprovar");
    assert.equal(acaoDoCartao(resumo({ etapa: "pedido_gerado", cartao: cartao({ acoesPermitidas: ["iniciar_analise"] }) }))?.iniciarAnalise, true);
    const analise = (atendeTudo: boolean) => acaoDoCartao(resumo({ etapa: "analise_estoque", cartao: cartao({ acoesPermitidas: ["decidir_estoque"], cobertura: { atendeTudo } }) }))?.rotulo;
    assert.equal(analise(true), "Usar estoque");
    assert.equal(analise(false), "Pedir cotação");
    assert.equal(acaoDoCartao(resumo({ cartao: cartao({ cotacoes: [{}] }) }))?.rotulo, "Comparar cotações");
    assert.equal(acaoDoCartao(resumo({ cartao: cartao({ podeRegistrarCotacao: true }) }))?.rotulo, "Adicionar cotação");
    assert.equal(acaoDoCartao(resumo({ situacao: "cancelado", cartao: cartao({ podeRegistrarCotacao: true }) })), null);
  });
});

describe("a lista", () => {
  const atrasado = resumo({ id: "b", titulo: "Trilhos", situacaoDoPrazo: "vencido", valor: "12800", etapa: "aprovacao_compra" });
  const emDia = resumo({ id: "c", titulo: "Cabo", valor: null, etapa: "analise_estoque" });
  const listas = { emAndamento: [atrasado, emDia], concluidos: [resumo({ id: "d", situacao: "concluido" })], todos: [atrasado, emDia, resumo({ id: "e", situacao: "cancelado" })] };

  it("separa as abas; Atrasados sai de Em andamento", () => {
    assert.deepEqual(pedidosDaAba("atrasado", listas).map((p) => p.id), ["b"]);
    assert.deepEqual(pedidosDaAba("concluido", listas).map((p) => p.id), ["d"]);
    assert.equal(pedidosDaAba("todos", listas).length, 3);
  });

  it("ordena nos três passos, com os sem valor sempre no fim", () => {
    const crescente = proximaOrdem(null, "valor");
    const decrescente = proximaOrdem(crescente, "valor");
    assert.equal(proximaOrdem(decrescente, "valor"), null);
    assert.deepEqual(ordenarPedidos([emDia, atrasado], crescente).map((p) => p.id), ["b", "c"]);
    assert.deepEqual(ordenarPedidos([emDia, atrasado], decrescente).map((p) => p.id), ["b", "c"]);
    assert.deepEqual(ordenarPedidos([atrasado, emDia], proximaOrdem(null, "pedido")).map((p) => p.id), ["c", "b"]);
  });

  it("pagina de dez em dez sem passar do fim", () => {
    const itens = Array.from({ length: 14 }, (_, i) => i);
    assert.deepEqual(pagina(itens, 2), { itens: [10, 11, 12, 13], pagina: 2, paginas: 2, de: 11, ate: 14 });
    assert.equal(pagina(itens, 9).pagina, 2);
    assert.deepEqual(pagina([], 1), { itens: [], pagina: 1, paginas: 1, de: 0, ate: 0 });
  });

  it("soma o que está em andamento, sem os concluídos", () => {
    const coluna = (etapa: string, quantidade: number, valorTotal: string) => ({ etapa, quantidade, valorTotal }) as never;
    assert.deepEqual(andamentoDasCompras([coluna("cotacoes", 2, "100.50"), coluna("retirada", 1, "10"), coluna("concluido", 9, "999")]), { total: 110.5, pedidos: 3 });
  });

  it("busca por número, título e destino", () => {
    assert.equal(casaComBusca(resumo(), "pc-0142"), true);
    assert.equal(casaComBusca(resumo(), "SOLAR"), true);
    assert.equal(casaComBusca(resumo(), "uso interno"), true);
    const reposicao = { ...resumo(), destino: { tipo: "estoque" as const, obra: null, cliente: null } };
    assert.equal(nomeDoDestino(reposicao.destino), "Estoque");
    assert.equal(casaComBusca(reposicao, "estoque"), true);
    assert.equal(casaComBusca(reposicao, "uso interno"), false);
    assert.equal(casaComBusca(resumo(), "cabo"), false);
  });

  it("diz quais mudaram de responsável e quais não", () => {
    const texto = textoDoLote({ trocados: ["a"], falharam: [{ id: "b", numero: 7, erro: "Pedido concluído." }] }, new Map([["a", 142]]));
    assert.equal(texto, "Responsável trocado em PC-0142. PC-0007 não mudou: Pedido concluído.");
  });
});

describe("a ficha", () => {
  const pedido = (parcial: Record<string, unknown> = {}) => ({
    etapa: "cotacoes", destino: { tipo: "interno" }, situacao: "em_andamento", origemAtendimento: null, cotacoes: [] as unknown[], cotacaoSelecionadaId: null, acoesPermitidas: [] as string[], podeRegistrarCotacao: false, ...parcial,
  }) as unknown as Parameters<typeof proximoPasso>[0];
  const cotacao = (id: string, nome: string, total: string) => ({ id, valorTotal: total, fornecedor: { nome } });

  it("distingue o estorno da conta cancelada e só oferece cancelar o restante com permissão", () => {
    const parcial = { etapa: "retirada", pagamentoPendente: true, recebimentos: [{}], marcos: { retiradaLiberada: {} } };
    const estorno = proximoPasso(pedido({ ...parcial, contaAPagar: { etapa: "aprovada" } }));
    assert.equal(estorno?.titulo, "Pagamento estornado");
    assert.equal(estorno?.acao, null);
    const cancelada = { ...parcial, contaAPagar: { cancelado: true } };
    assert.equal(proximoPasso(pedido(cancelada))?.acao, null);
    assert.match(proximoPasso(pedido(cancelada))!.texto, /Aguarde Compras/);
    assert.equal(proximoPasso(pedido({ ...cancelada, acoesPermitidas: ["cancelar"] }))?.acao?.rotulo, "Cancelar restante");
    assert.equal(proximoPasso(pedido({ ...cancelada, recebimentos: [], acoesPermitidas: ["cancelar"] }))?.acao?.rotulo, "Cancelar pedido");
  });

  it("orienta compra e entrada obrigatória para reposição", () => {
    const destino = { tipo: "estoque" };
    assert.match(proximoPasso(pedido({ destino, etapa: "analise_estoque" }))!.texto, /cotações/);
    assert.match(proximoPasso(pedido({ destino, etapa: "retirada", origemAtendimento: "aquisicao" }))!.texto, /custo unitário/);
  });

  it("diz o próximo passo, e de quem é a vez para quem não pode", () => {
    assert.deepEqual(proximoPasso(pedido()), { titulo: "Pedir cotações", texto: "Nenhum fornecedor respondeu ainda. É a vez de Compras.", acao: null });
    const tres = [cotacao("1", "NetSol", "28900"), cotacao("2", "Solarvolt", "27350"), cotacao("3", "Norte", "31200")];
    assert.equal(proximoPasso(pedido({ cotacoes: tres }))?.texto, "Três fornecedores responderam. A menor é da Solarvolt.");
    assert.equal(proximoPasso(pedido({ cotacoes: tres, cotacaoSelecionadaId: "2", acoesPermitidas: ["enviar_para_aprovacao"] }))?.acao?.passo, "enviar");
    assert.equal(proximoPasso(pedido({ etapa: "pagamento", acoesPermitidas: ["registrar_pagamento"] }))?.acao?.passo, "pagamento");
    assert.equal(proximoPasso(pedido({ etapa: "pagamento", acoesPermitidas: ["seguir_para_retirada"] }))?.acao?.rotulo, "Seguir para Retirada");
    const semBanco = proximoPasso(pedido({ etapa: "pagamento", opcoesPagamento: { contas: [] }, acoesPermitidas: ["registrar_pagamento"] }));
    assert.equal(semBanco?.acao, null);
    assert.match(semBanco!.texto, /conta corrente ativa/);
    assert.equal(proximoPasso(pedido({ etapa: "retirada", pagamentoPendente: true }))?.acao, null);
    assert.equal(proximoPasso(pedido({ etapa: "retirada", pagamentoPendente: true, acoesPermitidas: ["confirmar_recebimento"] }))?.acao?.passo, "retirada");
    assert.equal(proximoPasso(pedido({ etapa: "retirada", origemAtendimento: "estoque" }))?.titulo, "Separar do estoque");
    assert.equal(proximoPasso(pedido({ situacao: "concluido", etapa: "concluido" })), null);
  });

  it("data cada etapa cumprida pela última saída", () => {
    const passagem = (etapa: string, entrouEm: string, saiuEm: string | null) => ({ etapa, entrouEm, saiuEm });
    const dias = diasDasEtapas({ passagens: [passagem("cotacoes", "2026-12-18T12:00:00Z", null), passagem("pedido_gerado", "2026-12-14T12:00:00Z", "2026-12-14T13:00:00Z"), passagem("cotacoes", "2026-12-15T12:00:00Z", "2026-12-16T12:00:00Z")] as never });
    assert.deepEqual(dias, { pedido_gerado: "14 dez", cotacoes: "16 dez" });
  });

  it("escreve o prazo da etapa nas janelas", () => {
    const p = (prazoEm: string, situacaoDoPrazo: string) => ({ situacao: "em_andamento", passagens: [{ saiuEm: null, prazoEm, situacaoDoPrazo }] }) as never;
    assert.deepEqual(prazoDaJanela(p("2026-12-23T23:00:00Z", "no_prazo"), "2026-12-21"), { texto: "até 23 dez", tom: "normal" });
    assert.deepEqual(prazoDaJanela(p("2026-12-23T23:00:00Z", "vencido"), "2026-12-24"), { texto: "Venceu há 1 dia", tom: "atrasado" });
  });

  it("manda o motivo escolhido; em Outro, o digitado", () => {
    assert.deepEqual([...MOTIVOS_DA_DEVOLUCAO, OUTRO_MOTIVO], [
      "Pedir mais um orçamento", "Preço acima do esperado", "Prazo não atende",
      "Item ou quantidade errada", "Condição de pagamento não atende", "Outro",
    ]);
    assert.equal(motivoDaDevolucao("Pedir mais um orçamento", ""), "Pedir mais um orçamento");
    assert.equal(motivoDaDevolucao(OUTRO_MOTIVO, "  frete incluso "), "frete incluso");
    assert.equal(motivoDaDevolucao(OUTRO_MOTIVO, "  "), null);
  });
});
