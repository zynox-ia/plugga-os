import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bancoDoBoleto,
  cartoesDeBanco,
  contaPadraoDoRecebimento,
  corpoDoEnvio,
  etapasFeitasDaReceita,
  itensDoEnvio,
  ladoDaFaixa,
  podeEditarAReceita,
  podeReceberAntesDoEnvio,
  proximaEtapaDaReceita,
  quandoDoEnvio,
  semOCampo,
  seloDaReceita,
  subtitulosDaReceita,
  textoDoEnvio,
  textosDaFaixa,
  totalDeAnexosDaReceita,
  valorParaOCampo,
} from "../app/lib/lancamentos-receita.ts";

const prazo = (situacao: "no_prazo" | "vence_hoje" | "vencido", dias: number) => ({ situacao, dias });

describe("selo da receita", () => {
  it("deriva do estado real: Pendente (também a enviada), Em atraso, Recebida, Conciliada e Cancelada", () => {
    assert.deepEqual(seloDaReceita({ etapa: "gerada", cancelado: false, prazo: prazo("no_prazo", 20) }), { rotulo: "Pendente", tom: "pendente" });
    assert.deepEqual(seloDaReceita({ etapa: "boleto_gerado", cancelado: false, prazo: prazo("vence_hoje", 0) }), { rotulo: "Pendente", tom: "pendente" });
    assert.deepEqual(seloDaReceita({ etapa: "enviada", cancelado: false, prazo: prazo("no_prazo", 3) }), { rotulo: "Pendente", tom: "pendente" });
    assert.deepEqual(seloDaReceita({ etapa: "enviada", cancelado: false, prazo: prazo("vencido", -2) }), { rotulo: "Em atraso", tom: "atrasada" });
    assert.deepEqual(seloDaReceita({ etapa: "recebida", cancelado: false, prazo: null }), { rotulo: "Recebida", tom: "concluida" });
    assert.deepEqual(seloDaReceita({ etapa: "conciliada", cancelado: false, prazo: null }), { rotulo: "Conciliada", tom: "concluida" });
  });

  it("o cancelamento vence qualquer outra situação, mesmo vencida", () => {
    assert.deepEqual(seloDaReceita({ etapa: "enviada", cancelado: true, prazo: prazo("vencido", -9) }), { rotulo: "Cancelada", tom: "cancelada" });
  });
});

describe("etapas da cobrança", () => {
  it("Nota, Boleto e Envio estão feitos quando a etapa atual passou deles", () => {
    assert.deepEqual(etapasFeitasDaReceita({ etapa: "gerada" }), { nota: false, boleto: false, envio: false });
    assert.deepEqual(etapasFeitasDaReceita({ etapa: "nf_emitida" }), { nota: true, boleto: false, envio: false });
    assert.deepEqual(etapasFeitasDaReceita({ etapa: "boleto_gerado" }), { nota: true, boleto: true, envio: false });
    assert.deepEqual(etapasFeitasDaReceita({ etapa: "enviada" }), { nota: true, boleto: true, envio: true });
    assert.deepEqual(etapasFeitasDaReceita({ etapa: "recebida" }), { nota: true, boleto: true, envio: true });
  });

  it("o botão principal é a próxima etapa, só quando a API permite a ação", () => {
    const todas = ["registrar_nf", "registrar_boleto", "registrar_envio", "registrar_recebimento", "cancelar"] as const;
    assert.deepEqual(proximaEtapaDaReceita({ etapa: "gerada", cancelado: false, acoesPermitidas: [...todas] }), { janela: "nota", acao: "registrar_nf", rotulo: "Registrar nota" });
    assert.equal(proximaEtapaDaReceita({ etapa: "nf_emitida", cancelado: false, acoesPermitidas: [...todas] })?.rotulo, "Anexar boleto");
    assert.equal(proximaEtapaDaReceita({ etapa: "boleto_gerado", cancelado: false, acoesPermitidas: [...todas] })?.rotulo, "Registrar envio");
    assert.equal(proximaEtapaDaReceita({ etapa: "enviada", cancelado: false, acoesPermitidas: [...todas] })?.rotulo, "Registrar recebimento");
    assert.equal(proximaEtapaDaReceita({ etapa: "gerada", cancelado: false, acoesPermitidas: ["cancelar"] }), null);
    assert.equal(proximaEtapaDaReceita({ etapa: "recebida", cancelado: false, acoesPermitidas: [...todas] }), null);
    assert.equal(proximaEtapaDaReceita({ etapa: "gerada", cancelado: true, acoesPermitidas: [...todas] }), null);
  });

  it("Editar some depois do envio e no cancelado", () => {
    assert.equal(podeEditarAReceita({ podeEditar: true, etapa: "boleto_gerado", cancelado: false }), true);
    assert.equal(podeEditarAReceita({ podeEditar: true, etapa: "enviada", cancelado: false }), false);
    assert.equal(podeEditarAReceita({ podeEditar: true, etapa: "gerada", cancelado: true }), false);
    assert.equal(podeEditarAReceita({ podeEditar: false, etapa: "gerada", cancelado: false }), false);
  });
});

describe("textos das janelas", () => {
  const base = { codigo: "CR-0016", empresa: "plugga", descricao: "Gestão dez/2026", competencia: "2026-12", favorecido: { tipo: "cliente", id: "c", nome: "Cliente Teste" }, tipo: "entrada" } as const;

  it("o subtítulo do desktop leva o código e a empresa; o do celular, só o apoio e a empresa", () => {
    assert.deepEqual(subtitulosDaReceita(base), { desktop: "CR-0016 · Receita da Plugga · Gestão dez/2026", celular: "Gestão dez/2026 · Plugga" });
    assert.equal(subtitulosDaReceita({ ...base, empresa: "waze", descricao: "" }).celular, "Gestão dez/2026 · Waze");
  });

  it("a faixa dos formulários diz o cliente e quando vence", () => {
    assert.deepEqual(textosDaFaixa({ ...base, vencimento: "2027-01-10" }), { cliente: "Cliente Teste", apoio: "Gestão dez/2026 · vence em 10 jan" });
  });

  it("o lado da faixa: vence em N dias, vencida, recebida e cancelada", () => {
    const comum = { tipo: "entrada", liquidadoEm: null, vencimento: "2027-01-10", cancelado: false, etapa: "gerada" } as const;
    assert.deepEqual(ladoDaFaixa({ ...comum, prazo: prazo("no_prazo", 20) }), { destaque: "Vence em 20 dias", data: "10 jan 2027" });
    assert.equal(ladoDaFaixa({ ...comum, prazo: prazo("no_prazo", 1) }).destaque, "Vence amanhã");
    assert.equal(ladoDaFaixa({ ...comum, prazo: prazo("vence_hoje", 0) }).destaque, "Vence hoje");
    assert.equal(ladoDaFaixa({ ...comum, prazo: prazo("vencido", -3) }).destaque, "Vencido há 3 dias");
    assert.deepEqual(ladoDaFaixa({ ...comum, etapa: "recebida", prazo: null, liquidadoEm: "2026-12-21" }), { destaque: "Recebida", data: "21 dez 2026" });
    assert.deepEqual(ladoDaFaixa({ ...comum, cancelado: true, prazo: null }), { destaque: "Cancelada", data: "Vencia em 10 jan 2027" });
  });

  it("o total do clipe soma o arquivo da nota, que fica no cadastro de Notas fiscais", () => {
    assert.equal(totalDeAnexosDaReceita({ anexos: 1, nf: null }), 1);
    assert.equal(totalDeAnexosDaReceita({ anexos: 1, nf: { numero: "1", serie: null, notaId: null, legado: false, registrada: { por: null, em: "" }, arquivo: { nome: "n.pdf", formato: "pdf", tamanho: 10 } } }), 2);
  });

  it("valor padrão do campo no formato do Brasil", () => {
    assert.equal(valorParaOCampo("4280.00"), "4.280,00");
    assert.equal(valorParaOCampo("12.5"), "12,50");
  });
});

describe("envio", () => {
  // 21/12/2026 às 14:42 UTC é 10:42 em Manaus (UTC−4); o teste vale para o fuso da operação.
  const instante = "2026-12-21T14:42:00.000Z";

  it("o 'quando' fala hoje, ontem ou o dia", () => {
    const horas = quandoDoEnvio(instante, "2026-12-21");
    assert.match(horas, /^hoje, \d{2}:\d{2}$/);
    assert.match(quandoDoEnvio(instante, "2026-12-22"), /^ontem, \d{2}:\d{2}$/);
    assert.match(quandoDoEnvio(instante, "2026-12-30"), /^21\/12\/2026, \d{2}:\d{2}$/);
    assert.match(textoDoEnvio({ canal: "E-mail", em: instante }, "2026-12-21"), /^E-mail · hoje, \d{2}:\d{2}$/);
  });

  it("o canal é um dos fixos ou, em Outro, o texto digitado (até 60 caracteres)", () => {
    assert.deepEqual(corpoDoEnvio({ canal: "E-mail", outro: "" }), { porCampo: {}, corpo: { acao: "registrar_envio", canal: "E-mail" } });
    assert.deepEqual(corpoDoEnvio({ canal: "Entregue em mãos", outro: "ignorado" }).corpo, { acao: "registrar_envio", canal: "Entregue em mãos" });
    assert.deepEqual(corpoDoEnvio({ canal: "Outro", outro: "  Portal do cliente " }).corpo, { acao: "registrar_envio", canal: "Portal do cliente" });
    assert.equal(corpoDoEnvio({ canal: "Outro", outro: "  " }).corpo, undefined);
    assert.ok(corpoDoEnvio({ canal: "Outro", outro: "  " }).porCampo.canal);
    assert.ok(corpoDoEnvio({ canal: "Outro", outro: "x".repeat(61) }).porCampo.canal);
  });

  it("o que vai para o cliente: a nota pelo arquivo (ou o número) e o boleto atual", () => {
    const boleto = { id: "b1", tipo: "boleto", nome: "boleto.pdf", nomePadronizado: null, tamanhoBytes: 178_176, mime: "application/pdf", url: "/x", enviado: { por: null, em: "" }, substituido: null } as const;
    const antigo = { ...boleto, id: "b0", nome: "velho.pdf", substituido: { por: null, em: "" } };
    const nf = { numero: "1042", serie: null, notaId: null, legado: false, registrada: { por: null, em: "" } };
    assert.deepEqual(itensDoEnvio({ nf: { ...nf, arquivo: { nome: "nota-1042.pdf", formato: "pdf", tamanho: 90_112 } }, arquivos: [antigo, boleto] }), [
      { chave: "nota", titulo: "nota-1042.pdf", apoio: "Nota fiscal · 88 KB" },
      { chave: "boleto", titulo: "boleto.pdf", apoio: "Boleto · 174 KB" },
    ]);
    assert.deepEqual(itensDoEnvio({ nf: { ...nf, arquivo: null }, arquivos: [] }), [{ chave: "nota", titulo: "Nota fiscal · Nº 1042", apoio: "Sem arquivo anexado" }]);
  });
});

describe("banco e recebimento", () => {
  it("o banco do boleto é o da conta da cobrança; sem conta, nenhum", () => {
    const contas = [{ id: "1", banco: "Itaú", nome: "Itaú PJ" }, { id: "2", banco: null, nome: "Caixa interno" }];
    assert.equal(bancoDoBoleto({ contaCorrente: { id: "1", nome: "Itaú PJ" } }, contas), "Itaú");
    assert.equal(bancoDoBoleto({ contaCorrente: { id: "2", nome: "Caixa interno" } }, contas), "Caixa interno");
    assert.equal(bancoDoBoleto({ contaCorrente: { id: "9", nome: "Conta antiga" } }, contas), "Conta antiga");
    assert.equal(bancoDoBoleto({ contaCorrente: { id: "9", nome: "Conta antiga" } }, undefined), "Conta antiga");
    assert.equal(bancoDoBoleto({ contaCorrente: null }, contas), null);
  });

  it("até quatro contas viram cartões; com mais, três e o resto atrás do Outro; a preselecionada vem primeiro", () => {
    const contas = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    assert.deepEqual(cartoesDeBanco(contas.slice(0, 4), null), { cartoes: contas.slice(0, 4), outras: [] });
    const dos5 = cartoesDeBanco(contas, null);
    assert.deepEqual(dos5.cartoes.map((c) => c.id), ["a", "b", "c"]);
    assert.deepEqual(dos5.outras.map((c) => c.id), ["d", "e"]);
    const comPadrao = cartoesDeBanco(contas, "e");
    assert.deepEqual(comPadrao.cartoes.map((c) => c.id), ["e", "a", "b"]);
    assert.deepEqual(comPadrao.outras.map((c) => c.id), ["c", "d"]);
  });

  it("o banco abre na conta da cobrança, se ela ainda é uma das contas; senão a pessoa escolhe", () => {
    assert.equal(contaPadraoDoRecebimento({ contaCorrente: { id: "2", nome: "x" } }, [{ id: "1" }, { id: "2" }]), "2");
    assert.equal(contaPadraoDoRecebimento({ contaCorrente: { id: "9", nome: "x" } }, [{ id: "1" }]), "");
    assert.equal(contaPadraoDoRecebimento({ contaCorrente: null }, [{ id: "1" }]), "");
  });

  it("limpa só o erro do campo mexido", () => {
    assert.deepEqual(semOCampo({ valor: "a", numero: "b" }, "valor"), { numero: "b" });
  });
  it("o cliente pode pagar antes do envio: na etapa Boleto há o recebimento antecipado, só se a API permitir", () => {
    const base = { etapa: "boleto_gerado", cancelado: false, acoesPermitidas: ["registrar_envio", "registrar_recebimento"] } as never;
    assert.equal(podeReceberAntesDoEnvio(base), true);
    assert.equal(podeReceberAntesDoEnvio({ ...(base as object), acoesPermitidas: ["registrar_envio"] } as never), false);
    assert.equal(podeReceberAntesDoEnvio({ ...(base as object), etapa: "enviada" } as never), false);
    assert.equal(podeReceberAntesDoEnvio({ ...(base as object), etapa: "nf_emitida" } as never), false);
    assert.equal(podeReceberAntesDoEnvio({ ...(base as object), cancelado: true } as never), false);
  });
});
